import { buildAdapterInput, type EcssAdapter } from './adapter';
import { assertNever } from './assert';
import { walkBlockItems } from './block-walker';
import type { ParsedImport } from './codegen/imports';
import { mergeAdapterDts, renderDtsModule } from './codegen/render-dts';
import { mergeAdapterJs, renderJsModule } from './codegen/render-js';
import type { EcssConfig } from './config';
import { substituteConsts } from './const-substitution';
import { emitCss, type EmitCssOptions } from './css-emitter';
import { emitDts } from './dts-emitter';
import { computeHash, generateClassName } from './hash';
import { emitJs } from './js-emitter';
import { buildModuleGraph } from './module-graph';
import { nodeModuleHost, type ModuleHost } from './module-host';
import {
  kebabToCamel,
  paramToAttr,
  paramToCssVar,
  stripDashes,
} from './naming';
import { buildFileScope, buildModuleExports, type FileScope } from './scope';
import { registerSynthetic } from './selector';
import { analyze } from './semantic';
import type { EcssSymbolMap } from './symbols';
import type {
  BlockDecl,
  BlockItem,
  CompileConfig,
  CompileResult,
  ConditionExpression,
  DtsConfig,
  EcssStylesheet,
  EnumDecl,
  EnumDocs,
  EnumMap,
  ParamDecl,
  ResolvedBlock,
  ResolvedElement,
  ResolvedParam,
  Span,
} from './types';

import { dirname, relative } from 'node:path';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Cross-file linking context passed by `compileModule` when compiling a
 * file that has `@import` declarations.  Absent for single-file transforms.
 */
export interface LinkedContext {
  /** Optional CSS emit options (alias rewriting, global CSS imports). */
  cssEmitOptions?: EmitCssOptions;
  /**
   * Per-file `@import` side-effect specifiers to prepend to the generated JS.
   * These are the raw source specifiers (e.g. `'./tokens.ecss'`) as written in
   * the ECSS source, plus synthetic paths for globalImports.
   */
  ecssDepSpecifiers: string[];
  /** Cross-file name visibility built from `@import` declarations. */
  scope: FileScope;
}

/**
 * Transforms an ECSS AST into all three output artifacts: CSS, JS and `.d.ts`.
 *
 * Pipeline:
 *   1. **Semantic analysis** — collect enums, blocks, top-level consts; validate
 *      every invariant (PascalCase, uniqueness, type compatibility, scoping).
 *   2. **Const substitution** — inline every `@const` reference into a literal.
 *   3. **Block resolution** — compute class names, hashes, typed params, and
 *      register synthetic conditions for `param == param` comparisons.
 *   4. **Emission** — generate CSS, JS, and `.d.ts` independently.
 *
 * @param ast     The parsed ECSS stylesheet to compile.
 * @param config  Compiler settings: feature flags, adapter list, naming options,
 *                and the absolute config directory used to resolve relative paths.
 * @param linked  Optional cross-file linking context from `compileModule`.
 *                When absent the function operates in single-file mode.
 * @throws SemanticError when the AST violates any ECSS invariant.
 */
export function compile(
  ast: EcssStylesheet,
  config: CompileConfig,
  linked?: LinkedContext,
): CompileResult {
  const analysis = analyze(ast, linked?.scope);
  const substituted = substituteConsts(
    ast,
    analysis.blockInheritedParams,
    linked?.scope,
  );
  const resolvedBlocks = resolveBlocks(
    substituted,
    analysis.enumValues,
    config,
    analysis.blockOrder,
    linked?.scope,
  );

  // For @external CSS emission: also include imported blocks so their CSS
  // selectors can be referenced.
  const blocksByName = buildBlocksByName(resolvedBlocks, linked?.scope);

  const css = emitCss(
    substituted,
    resolvedBlocks,
    analysis.enumValues,
    blocksByName,
    linked?.cssEmitOptions,
  );
  const emitResult = emitJs(resolvedBlocks, {
    runtimeImport: config.runtimeImport,
    enableDebug: config.enableDebug,
    runtimeValidation: config.runtimeValidation,
    filePath: config.sourceUrl ?? config.filePath,
    source: config.source,
    debugModuleId: config.debugModuleId,
    validateModuleId: config.validateModuleId,
  });

  let parts = emitResult.parts;

  // ECSS dependency side-effect imports (so bundlers pull in the CSS).
  // Carried as structured ParsedImport entries so adapter merge and the
  // final render keep them in lock-step with the rest of the module.
  if (linked?.ecssDepSpecifiers && linked.ecssDepSpecifiers.length > 0) {
    const depImports: ParsedImport[] = linked.ecssDepSpecifiers.map((spec) => ({
      source: spec,
      sideEffectOnly: true,
      isTypeOnly: false,
      named: [],
    }));

    parts = {
      ...parts,
      sideEffectImports: [...parts.sideEffectImports, ...depImports],
    };
  }

  const debugModuleCode = emitResult.debugModuleCode;
  const validateModuleCode = emitResult.validateModuleCode;
  const enumSpans = buildEnumSpans(analysis.enums);
  const enumDocs = buildEnumDocs(analysis.enums);
  const dtsResult = emitDts({
    ecssFile: config.filePath,
    enumDocs,
    enums: analysis.enumValues,
    enumSpans,
    resolvedBlocks,
    sharedTypesPath: config.sharedTypesPath,
  });

  let dtsParts = dtsResult.parts;
  const symbols = dtsResult.symbols;

  // ── Adapter integration ─────────────────────────────────────────────
  const activeAdapterId = config.activeAdapter ?? config.defaultAdapter ?? null;
  const adapter = activeAdapterId
    ? findAdapter(activeAdapterId, config.adapters)
    : null;

  // Captured from `output.files` so the Vite plugin can write auxiliary
  // files (Svelte/Astro SFCs) to disk. The redirect target for bare
  // `import './X.ecss'` is declared statically on the adapter via
  // `adapter.entry` — the plugin uses that, not anything from the output.
  let adapterFiles: import('./adapter.js').AdapterFile[] | undefined;

  if (adapter) {
    const adapterInput = buildAdapterInput(
      resolvedBlocks,
      analysis.enumValues,
      config.filePath,
      config.projectRoot,
    );
    const output = adapter.generate(adapterInput);

    parts = mergeAdapterJs(parts, {
      imports: output.imports,
      body: output.body,
    });
    dtsParts = mergeAdapterDts(dtsParts, {
      imports: output.dts.imports ?? [],
      body: output.dts.body,
    });

    if (output.symbols) {
      for (const entry of output.symbols) {
        const key = entry.containerName
          ? `${entry.containerName}.${entry.name}`
          : entry.name;

        symbols.set(key, { ecssFile: config.filePath, span: entry.span });
      }
    }

    if (output.files && output.files.length > 0) {
      adapterFiles = output.files;
    }
  }

  const js = renderJsModule(parts).code;
  const dts = renderDtsModule(dtsParts);

  return {
    css,
    js,
    dts,
    debugModuleCode,
    validateModuleCode,
    symbols,
    ...(adapterFiles && { files: adapterFiles }),
  };
}

/**
 * Finds an adapter by `id` from the adapters list.
 * Throws if `id` is specified but not found.
 */
function findAdapter(
  id: string,
  adapters: EcssAdapter[] | undefined,
): EcssAdapter | null {
  if (!adapters || adapters.length === 0) {
    throw new Error(
      `[ecss] Unknown adapter '${id}'. No adapters are registered.`,
    );
  }

  const adapter = adapters.find((adapter) => adapter.id === id);

  if (!adapter) {
    const available = adapters.map((adapter) => `'${adapter.id}'`).join(', ');

    throw new Error(`[ecss] Unknown adapter '${id}'. Available: ${available}.`);
  }

  return adapter;
}

/**
 * Generates the `.d.ts` declaration string together with a symbol map for
 * IDE go-to-definition navigation.
 *
 * When `config.adapters` is provided, all registered adapters contribute
 * their DTS types and symbols to the output.
 *
 * @param ast    The parsed ECSS stylesheet to process.
 * @param config DTS generation settings: file path, adapters, shared types path.
 */
export function generateDtsWithSymbols(
  ast: EcssStylesheet,
  config: DtsConfig,
): { dts: string; symbols: EcssSymbolMap } {
  const analysis = analyze(ast);
  const substituted = substituteConsts(ast, analysis.blockInheritedParams);
  const resolvedBlocks = resolveBlocks(
    substituted,
    analysis.enumValues,
    config,
    analysis.blockOrder,
  );

  const enumSpans = buildEnumSpans(analysis.enums);
  const enumDocs = buildEnumDocs(analysis.enums);
  const dtsResult = emitDts({
    ecssFile: config.filePath,
    enumDocs,
    enums: analysis.enumValues,
    enumSpans,
    resolvedBlocks,
    sharedTypesPath: config.sharedTypesPath,
  });

  let dtsParts = dtsResult.parts;
  const symbols = dtsResult.symbols;

  // ── Adapter DTS integration ────────────────────────────────────────
  if (config.adapters && config.adapters.length > 0) {
    const adapterInput = buildAdapterInput(
      resolvedBlocks,
      analysis.enumValues,
      config.filePath,
      config.projectRoot,
    );

    for (const adapter of config.adapters) {
      const output = adapter.generate(adapterInput);

      dtsParts = mergeAdapterDts(dtsParts, {
        imports: output.dts.imports ?? [],
        body: output.dts.body,
      });

      if (output.symbols) {
        for (const entry of output.symbols) {
          const key = entry.containerName
            ? `${entry.containerName}.${entry.name}`
            : entry.name;

          symbols.set(key, { ecssFile: config.filePath, span: entry.span });
        }
      }
    }
  }

  const dts = renderDtsModule(dtsParts);

  return { dts, symbols };
}

/**
 * Generates only the `.d.ts` declaration string for an ECSS AST.
 *
 * When `config.adapters` is provided, all registered adapters contribute
 * their DTS types to the output so that IDE completions cover every
 * import variant (`./file.ecss`, `./file.ecss?react`, etc.).
 *
 * @param ast    The parsed ECSS stylesheet to process.
 * @param config DTS generation settings: file path, adapters, shared types path.
 */
export function generateDts(ast: EcssStylesheet, config: DtsConfig): string {
  return generateDtsWithSymbols(ast, config).dts;
}

// compileModule.

/**
 * Extra per-compilation options forwarded to the entry module's `CompileConfig`
 * by the Vite plugin.  These are not part of the stored `EcssConfig` but are
 * needed for source maps, debug modules, and adapter query suffixes.
 */
export interface CompileModuleExtras {
  /**
   * Active adapter `id` (e.g. `'react'`). Overrides the `defaultAdapter`
   * from config when resolving query-suffix imports.
   */
  activeAdapter?: string | null;
  /**
   * Framework adapters that generate wrapper code for ECSS blocks.
   * Provided by the build plugin (vite-plugin, rspack-plugin, …) rather than
   * read from the user config file.
   */
  adapters?: import('./adapter.js').EcssAdapter[];
  /** Virtual module specifier for the debug walker module (dev-only). */
  debugModuleId?: string;
  /**
   * Default adapter `id` used when no `?<id>` query suffix is present.
   * `null` means only base `blocks` are exported.
   * @default null
   */
  defaultAdapter?: string | null;
  /**
   * Absolute project root passed through to module-based adapters via
   * {@link AdapterInput.projectRoot}. Vite plugin populates this from
   * `config.root`; standalone callers may omit it.
   */
  projectRoot?: string;
  /**
   * Pre-loaded ECSS parser function.
   *
   * When provided, `compileModule` passes it down to `buildModuleGraph` /
   * `ModuleLoader` so that files are parsed using this function instead of
   * the synchronous `require('@ecss/parser')` path. This is **required** in
   * Node.js ESM contexts (e.g. inside the Vite plugin) where `require()` is
   * not available, causing the tsup `__require` shim to throw.
   *
   * Callers that already have the parser loaded (e.g. via a preceding
   * `await import('@ecss/parser')`) should pass it here.
   */
  parseFn?: (src: string) => import('./types.js').EcssStylesheet;
  /**
   * Runtime import specifier.
   * @default 'virtual:ecss/runtime'
   */
  runtimeImport?: string;
  /**
   * Relative path (from the ghost `.d.ts` file) to the shared
   * `_ecss_shared.d.ts` file, e.g. `'../_ecss_shared.js'`.
   *
   * When provided, shared types are imported instead of inlined in the DTS.
   */
  sharedTypesPath?: string;
  /**
   * URL written into the `@debug` walker's `//# sourceURL` comment.
   * Should be project-root-relative so absolute developer paths never leak.
   */
  sourceUrl?: string;
  /** Virtual module specifier for the validate module (dev-only). */
  validateModuleId?: string;
}

/**
 * High-level entry point for multi-file ECSS compilation.
 *
 * Builds the complete module dependency graph starting from `entryFilePath`,
 * processes each dependency module in topological order (so imported symbols
 * are resolved before their importers), then transforms the entry module with
 * full cross-file linking context.
 *
 * Returns the entry module's `CompileResult` augmented with a `dependencies`
 * list — the absolute paths of every file the entry transitively imports.
 * The caller (Vite plugin, TS plugin) should watch these for changes.
 *
 * @param entryFilePath  Absolute path to the `.ecss` entry file.
 * @param config         Project ECSS config, must include a `configDir` field
 *                       (the directory that contains the `ecss.config.*` file,
 *                       used for resolving `aliases` and `globalImports`).
 * @param host           Optional file-system host (defaults to Node.js FS).
 * @param extras         Optional per-call extras forwarded to `CompileConfig`
 *                       (source URL, debug/validate module IDs, active adapter).
 */
export function compileModule(
  entryFilePath: string,
  config: EcssConfig & { configDir: string },
  host: ModuleHost = nodeModuleHost,
  extras: CompileModuleExtras = {},
): CompileResult & { dependencies: string[] } {
  const { configDir } = config;
  const graph = buildModuleGraph(
    entryFilePath,
    config,
    configDir,
    host,
    extras.parseFn,
  );

  // exportsByPath accumulates the `ModuleExports` of each processed module in
  // topological order.  Dependencies are always processed before their
  // importers, so when we process a node its deps are already in the map.
  const exportsByPath = new Map<string, import('./scope.js').ModuleExports>();

  let entryResult: CompileResult | null = null;

  for (const node of graph.order) {
    const isEntry = node.absPath === entryFilePath;

    // Build the cross-file visibility scope for this module.
    const scope = buildFileScope(node.ast, node.imports, exportsByPath);

    if (isEntry) {
      // For the entry module we do a full emit (CSS + JS + DTS).
      const cssEmitOptions: EmitCssOptions = {
        config,
        filePath: node.absPath,
        configDir,
        globalCssImports: node.cssImports.map((absCSS) =>
          relativizePath(node.absPath, absCSS),
        ),
      };

      const ecssDepSpecifiers = node.imports.map((imported) => {
        // For synthetic globalImports the stored jsSpecifier is an abs path;
        // convert to a relative-from-entry specifier.
        if (imported.decl.source === imported.absPath) {
          return relativizePath(node.absPath, imported.absPath);
        }
        // If the user wrote a bare specifier without a recognised extension
        // (e.g. `@import * from "./Shadow"`), the resolved path has `.ecss`
        // appended by `resolveEcssSpecifier`.  Emit the relative resolved path
        // so that the generated `import` statement can be re-resolved by Vite
        // / bundlers without knowing the ECSS extension.
        const src = imported.decl.source;
        if (!src.endsWith('.ecss') && !src.endsWith('.css')) {
          return relativizePath(node.absPath, imported.absPath);
        }
        return src;
      });

      const linked: LinkedContext = {
        scope,
        ecssDepSpecifiers,
        cssEmitOptions,
      };

      const compileConfig: CompileConfig = {
        filePath: node.absPath,
        runtimeImport: extras.runtimeImport ?? 'virtual:ecss/runtime',
        minifyNames: config.minifyNames,
        enableDebug: config.enableDebug,
        runtimeValidation: config.runtimeValidation,
        adapters: extras.adapters,
        defaultAdapter: extras.defaultAdapter ?? null,
        activeAdapter: extras.activeAdapter,
        projectRoot: extras.projectRoot,
        source: node.source,
        sourceUrl: extras.sourceUrl,
        debugModuleId: extras.debugModuleId,
        validateModuleId: extras.validateModuleId,
        sharedTypesPath: extras.sharedTypesPath,
      };

      entryResult = compile(node.ast, compileConfig, linked);
    } else {
      // For dependency modules we only need the resolved artifacts so that
      // subsequent modules can look up cross-file symbols.  No CSS/JS/DTS
      // emission is needed here (each dep is compiled separately when its
      // own entry point is processed).
      const analysis = analyze(node.ast, scope);
      const substituted = substituteConsts(
        node.ast,
        analysis.blockInheritedParams,
        scope,
      );
      const depConfig: DtsConfig = {
        filePath: node.absPath,
        minifyNames: config.minifyNames,
      };
      const resolvedBlocks = resolveBlocks(
        substituted,
        analysis.enumValues,
        depConfig,
        analysis.blockOrder,
        scope,
      );

      const modExports = buildModuleExports(
        node.absPath,
        resolvedBlocks,
        analysis.enumValues,
        analysis.enums,
        analysis.topLevelConsts,
        analysis.blocks,
        analysis.blockInheritedParams,
      );

      exportsByPath.set(node.absPath, modExports);
    }
  }

  if (!entryResult) {
    // This can only happen if the entry file was not in the graph (bug).
    throw new Error(
      `[ecss] compileModule: entry '${entryFilePath}' was not found in the module graph.`,
    );
  }

  // All nodes except the entry are dependencies.
  const dependencies = graph.order
    .filter((n) => n.absPath !== entryFilePath)
    .map((n) => n.absPath);

  return { ...entryResult, dependencies };
}

/**
 * Builds a `./`-prefixed relative path from `fromFile` to `toAbs`, suitable
 * for use as a CSS/JS import specifier.
 */
function relativizePath(fromFile: string, toAbs: string): string {
  const rel = relative(dirname(fromFile), toAbs);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

// Helpers.

/**
 * Builds a `name → Span` map from the enum declarations returned by `analyze()`.
 * Used to register enum symbols in the DTS emitter for go-to-definition support.
 */
function buildEnumSpans(enums: Map<string, EnumDecl>): Map<string, Span> {
  const spans = new Map<string, Span>();

  for (const [name, decl] of enums) {
    spans.set(name, decl.span);
  }

  return spans;
}

function buildEnumDocs(enums: Map<string, EnumDecl>): EnumDocs {
  const out: EnumDocs = {};

  for (const [name, decl] of enums) {
    if (decl.docComment) {
      out[name] = decl.docComment;
    }
  }

  return out;
}

// Resolve phase.

function resolveBlocks(
  ast: EcssStylesheet,
  enums: EnumMap,
  config: DtsConfig,
  blockOrder: BlockDecl[],
  scope?: FileScope,
): ResolvedBlock[] {
  // Map of already-resolved blocks (built in topological order so parents are
  // always present when we resolve a child).
  const resolvedByName = new Map<string, ResolvedBlock>();

  // Seed with imported blocks so cross-file extends works.
  if (scope) {
    for (const [localName, imported] of scope.importedBlocks) {
      resolvedByName.set(localName, imported.resolvedBlock);
    }
  }

  // Build a lookup of SUBSTITUTED block decls (body/params after @const
  // inlining) keyed by name. `blockOrder` gives us the processing order but
  // carries pre-substitution data; we need the substituted versions for body
  // traversal (registerSynthetics, collectNewElements) and for `block.body`.
  const substitutedByName = new Map<string, BlockDecl>();

  for (const rule of ast.rules) {
    if (rule.kind === 'block') {
      substitutedByName.set(rule.block.name, rule.block);
    }
  }

  // Process in topological order (parents before children).
  for (const orderDecl of blockOrder) {
    // Use the substituted decl for body content; fall back to the original
    // (should never be needed) if somehow missing.
    const decl = substitutedByName.get(orderDecl.name) ?? orderDecl;
    const parentResolved = decl.extends
      ? resolvedByName.get(decl.extends)
      : undefined;

    const hash = computeHash(config.filePath, decl.name);
    const shortHash = hash.slice(0, 6);
    const className = generateClassName(decl.name, hash, config.minifyNames);

    // Collect which param names appear in conditions of this block's own body
    // (own body only — parent conditions were handled when the parent was resolved).
    const usedInConditions = collectParamsUsedInConditions(decl);

    // Resolve this block's own params (uses child's hash for cssVarName / attrName).
    const ownParams: ResolvedParam[] = decl.params.map((param) =>
      resolveParam(
        param,
        shortHash,
        usedInConditions,
        enums,
        config.minifyNames,
      ),
    );
    const ownParamNames = new Set(ownParams.map((param) => param.originalName));

    // Copy inherited params from the parent (already transitively complete).
    // For each inherited param that appears in THIS block's conditions but
    // had no attrName (the parent didn't need a data attribute), compute one
    // using the original owner's hash (preserved in `ownerHash`) so CSS
    // selectors and runtime attribute names stay consistent.
    const inheritedParams: ResolvedParam[] = parentResolved
      ? parentResolved.params.map((param) => {
          if (
            usedInConditions.has(param.originalName) &&
            param.attrName === null
          ) {
            return {
              ...param,
              attrName: paramToAttr(
                param.ownerHash,
                param.originalName,
                config.minifyNames,
              ),
            };
          }
          return param;
        })
      : [];

    const params: ResolvedParam[] = [...inheritedParams, ...ownParams];

    // Inherited class name chain: root → ... → direct parent.
    const inheritedClassNames: string[] = parentResolved
      ? [...parentResolved.inheritedClassNames, parentResolved.className]
      : [];

    // Inherited elements (copy 1:1 from the parent's resolved elements).
    const inheritedElements: ResolvedElement[] = parentResolved
      ? [...parentResolved.elements]
      : [];
    const inheritedElementNames = new Set(
      inheritedElements.map((element) => element.name),
    );

    const block: ResolvedBlock = {
      name: decl.name,
      className,
      hash: shortHash,
      span: decl.span,
      params,
      synthetics: [],
      body: decl.body,
      elements: [...inheritedElements],
      extends: decl.extends,
      inheritedClassNames,
      ownParamNames,
      inheritedElementNames,
      docComment: decl.docComment,
    };

    // Walk @if chains in the child's body to register synthetic param==param
    // conditions (deduped). These use the child's hash via `block.hash`.
    registerSynthetics(block);

    // Collect elements declared in THIS block's body. Elements whose name
    // matches an inherited one are skipped (they reuse the parent's class);
    // new elements get their own class/hash.
    const childBodyElements = collectNewElements(
      decl.body,
      decl.name,
      config,
      inheritedElementNames,
    );

    block.elements = [...inheritedElements, ...childBodyElements];

    resolvedByName.set(decl.name, block);
  }

  // Return blocks in source order (preserving original stylesheet order for
  // predictable CSS output).
  const result: ResolvedBlock[] = [];

  for (const rule of ast.rules) {
    if (rule.kind === 'block') {
      const resolved = resolvedByName.get(rule.block.name);
      if (resolved) {
        result.push(resolved);
      }
    }
  }

  return result;
}

function buildBlocksByName(
  resolvedBlocks: ResolvedBlock[],
  scope: FileScope | undefined,
): Map<string, ResolvedBlock> {
  const map = new Map(resolvedBlocks.map((blk) => [blk.name, blk]));

  if (scope) {
    for (const [localName, imported] of scope.importedBlocks) {
      if (!map.has(localName)) {
        map.set(localName, imported.resolvedBlock);
      }
    }
  }

  return map;
}

function resolveParam(
  decl: ParamDecl,
  hash: string,
  usedInConditions: Set<string>,
  enums: EnumMap,
  minify?: boolean,
): ResolvedParam {
  const camelName = kebabToCamel(stripDashes(decl.name));
  const attrName = usedInConditions.has(decl.name)
    ? paramToAttr(hash, decl.name, minify)
    : null;

  return {
    originalName: decl.name,
    span: decl.span,
    cssVarName: paramToCssVar(hash, decl.name, minify),
    camelName,
    type: decl.paramType,
    enumName: decl.enumName,
    enumValues: decl.enumName ? enums[decl.enumName] : undefined,
    optional: decl.optional,
    defaultValue: decl.defaultValue ?? null,
    attrName,
    ownerHash: hash,
    docComment: decl.docComment,
  };
}

// Walk helpers: collect condition refs / register synthetics.

function collectParamsUsedInConditions(decl: BlockDecl): Set<string> {
  const used = new Set<string>();

  walkBlockItems(decl.body, {
    ifChain(chain) {
      walkCondition(chain.ifClause.condition, used);
      for (const clause of chain.elseIfClauses) {
        walkCondition(clause.condition, used);
      }
    },
  });

  return used;
}

/**
 * Collects elements newly declared in a block's own body (at any depth:
 * inside qualified rules and @if branches), skipping elements whose name
 * appears in `inheritedElementNames` (those reuse the parent's class).
 *
 * Returns only the *new* `ResolvedElement`s to be appended after the
 * inherited ones.
 */
function collectNewElements(
  body: BlockItem[],
  blockName: string,
  config: DtsConfig,
  inheritedElementNames: Set<string>,
): ResolvedElement[] {
  const seen = new Map<string, ResolvedElement>();

  walkBlockItems(body, {
    element(element) {
      // If this element name is inherited, the child is just adding more
      // styles to the parent's class — skip creating a new entry.
      if (!seen.has(element.name) && !inheritedElementNames.has(element.name)) {
        const hash = computeHash(
          config.filePath,
          `${blockName}.${element.name}`,
        );

        seen.set(element.name, {
          name: element.name,
          className: generateClassName(element.name, hash, config.minifyNames),
          hash: hash.slice(0, 6),
          span: element.span,
        });
      }
      // Don't recurse into element bodies — nested @element is forbidden.
      return { recurse: false };
    },
  });

  return [...seen.values()];
}

function walkCondition(
  expression: ConditionExpression,
  used: Set<string>,
): void {
  switch (expression.kind) {
    case 'var':
      used.add(expression.var);
      break;
    case 'not':
      walkCondition(expression.expr, used);
      break;
    case 'comparison': {
      // Only mark a param as needing a data attribute if it's being compared
      // against a literal. param-vs-param uses a synthetic attribute, and
      // literal-vs-literal is folded statically before reaching this point.
      if (
        expression.left.kind === 'var' &&
        expression.right.kind === 'literal'
      ) {
        used.add(expression.left.var);
      } else if (
        expression.right.kind === 'var' &&
        expression.left.kind === 'literal'
      ) {
        used.add(expression.right.var);
      }
      break;
    }
    case 'and':
    case 'or':
      walkCondition(expression.left, used);
      walkCondition(expression.right, used);
      break;
    case 'static':
    case 'literal':
      // Statically resolved / bare-literal conditions never reference any param.
      break;
  }
}

function registerSynthetics(block: ResolvedBlock): void {
  walkBlockItems(block.body, {
    ifChain(chain) {
      primeSynthetics(chain.ifClause.condition, block);
      for (const clause of chain.elseIfClauses) {
        primeSynthetics(clause.condition, block);
      }
    },
  });
}

/** Recursively registers any `param == param` synthetic conditions found in `expression`. */
function primeSynthetics(
  expression: ConditionExpression,
  block: ResolvedBlock,
): void {
  switch (expression.kind) {
    case 'comparison':
      // Only param-vs-param needs a synthetic data attribute at runtime.
      if (expression.left.kind === 'var' && expression.right.kind === 'var') {
        registerSynthetic(
          block,
          expression.left.var,
          expression.op,
          expression.right.var,
        );
      }
      break;
    case 'not':
      primeSynthetics(expression.expr, block);
      break;
    case 'and':
    case 'or':
      primeSynthetics(expression.left, block);
      primeSynthetics(expression.right, block);
      break;
    case 'var':
    case 'literal':
    case 'static':
      break;
    default:
      assertNever(expression, 'Unexpected condition kind');
  }
}
