import { CodeBuilder, type LineMapping } from './codegen/builder';
import type { ParsedImport } from './codegen/imports';
import type { JsModuleParts } from './codegen/js-parts';
import { literalToCss } from './const-substitution';
import {
  buildDebugTree,
  buildElementDebugTree,
  type DebugIf,
  type DebugLeaf,
  type DebugNode,
} from './debug-tree';
import {
  buildLineSourceMap,
  toBase64DataUrl,
  type SourceMapping,
} from './sourcemap';
import type {
  BlockItem,
  ConditionExpression,
  DebugArg,
  LiteralValue,
  Operand,
  ResolvedBlock,
  ResolvedParam,
  Span,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for {@link emitJs}. */
export interface EmitJsOptions {
  /**
   * Virtual module import specifier for the debug module.
   *
   * When set, debug walkers are exported from a virtual ES module (served
   * at this URL by the Vite plugin) and imported into the main module —
   * no `new Function` / eval required. The generated `debugModuleCode` in
   * {@link EmitJsResult} must be cached and served at this URL.
   *
   * When omitted, the legacy `new Function` approach is used (suitable
   * for non-Vite / standalone usage).
   */
  debugModuleId?: string;
  /**
   * When `true`, generate a per-block debug walker function (`d` field on
   * the descriptor) that produces `console.log(...)` calls for every
   * reachable `@debug` statement. When `false`, all `@debug` nodes are
   * stripped — no runtime cost, no bundle bloat.
   * @default false
   */
  enableDebug?: boolean;
  /**
   * Absolute or project-relative path to the source `.ecss` file. Used
   * as the `sourceURL` and `sources[0]` of the per-block debug walker so
   * `console.log` origins point back to the original ECSS file in
   * DevTools.
   *
   * Required when {@link EmitJsOptions.enableDebug} is `true`.
   */
  filePath?: string;
  /** Module specifier for the runtime import. */
  runtimeImport?: string;
  /**
   * When `true`, the generated JS imports `createBlockWithValidation as createBlock`
   * instead of `createBlock`. Each block descriptor also carries a `name` field
   * and an `enumDefs` field so that `createBlockWithValidation` can emit detailed warnings.
   * @default false
   */
  runtimeValidation?: boolean;
  /**
   * Original `.ecss` source text. Reserved for potential future use.
   * The per-block debug walker no longer embeds `sourcesContent`; instead
   * the browser fetches the `.ecss` file directly via `sources[0]`
   * (which Vite serves as an origin-relative URL). This avoids embedding
   * the full file content once per block in the bundle.
   */
  source?: string;
  /**
   * Virtual module import specifier for the validate module.
   *
   * When set alongside `runtimeValidation: true`, per-block validation
   * functions are generated and exported from a virtual ES module at this
   * URL. The `validateModuleCode` field in {@link EmitJsResult} must be
   * cached and served at this URL.
   *
   * When omitted (or `runtimeValidation` is `false`), falls back to the
   * runtime `validateParams` approach (no source maps, no virtual module).
   */
  validateModuleId?: string;
}

/** Return value of {@link emitJs}. */
export interface EmitJsResult {
  /**
   * Source code for the virtual debug module. Non-null only when
   * {@link EmitJsOptions.debugModuleId} is set, `enableDebug` is `true`,
   * and at least one block has reachable `@debug` statements.
   */
  debugModuleCode: string | null;
  /**
   * Structured representation of the main ES module. Pass through
   * {@link renderJsModule} (after any adapter merge) to obtain the final
   * source string.
   */
  parts: JsModuleParts;
  /**
   * Source code for the virtual validate module. Non-null only when
   * {@link EmitJsOptions.validateModuleId} is set, `runtimeValidation`
   * is `true`, and at least one block has params.
   */
  validateModuleCode: string | null;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/** Module specifier used when no explicit `runtimeImport` is provided. */
const DEFAULT_RUNTIME_IMPORT = 'virtual:ecss/runtime';

/**
 * Number of preamble lines V8 (and every spec-compliant engine) prepends
 * when wrapping the body passed to `new Function(p1, …, pN, body)`.
 *
 * Per the ECMAScript `CreateDynamicFunction` spec, the resulting source
 * is composed as:
 *
 * ```
 * function anonymous(p1, …, pN
 * ) {
 * <body>
 * }
 * ```
 *
 * So the first line of the user-supplied `body` ends up at evaluated
 * line index `2` (0-based). We need to account for those two preamble
 * lines in the source map, otherwise DevTools attributes the
 * `console.log` invocation to the wrong line of the original `.ecss`
 * source (or, worse, to the closest mapping it can find — typically
 * the *next* `@debug` statement).
 */
const NEW_FUNCTION_PREFIX_LINES = 2;

// Split to prevent Vite from treating these string literals as real source map directives.
const SOURCE_MAP_DIRECTIVE = '//# source' + 'MappingURL=';
const SOURCE_URL_DIRECTIVE = '//# source' + 'URL=';

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the JS module source for all resolved `@block` entries.
 *
 * Imports `createBlock` from the runtime, calls `createBlock` once per block
 * with a descriptor object, and exports:
 *   - `export const blocks = { Block1, Block2, … }` — all block helpers.
 *
 * When `enableDebug` is set and `debugModuleId` is provided, debug walkers
 * are exported from a virtual module (no `new Function`/eval). Without
 * `debugModuleId`, falls back to the `new Function` approach for standalone
 * (non-Vite) usage.
 *
 * @param resolvedBlocks Resolved block descriptors produced by the compile phase.
 * @param options        Optional emission options (runtime import specifier, debug
 *                       and validate module IDs, source file path, etc.).
 */
export function emitJs(
  resolvedBlocks: ResolvedBlock[],
  options?: EmitJsOptions,
): EmitJsResult {
  const opts: EmitJsOptions = options ?? {};

  const importPath = opts.runtimeImport ?? DEFAULT_RUNTIME_IMPORT;
  const enableDebug = opts.enableDebug ?? false;
  const runtimeValidation = opts.runtimeValidation ?? false;
  const filePath = opts.filePath;
  const source = opts.source ?? '';
  const debugModuleId = opts.debugModuleId;
  const validateModuleId = opts.validateModuleId;

  // When debugModuleId is provided, generate a virtual debug module (no eval).
  // When not provided, fall back to new Function for standalone usage.
  const useVirtualDebug = enableDebug && !!filePath && debugModuleId != null;

  const debugModule = useVirtualDebug
    ? buildDebugModule(resolvedBlocks, filePath!, debugModuleId!, importPath)
    : null;

  // Map blockName → export fn name from the virtual debug module
  const debugExports: Map<string, string> =
    debugModule?.exportNames ?? new Map();
  // Map blockName → elementName → export fn name
  const elementDebugExports: Map<
    string,
    Map<string, string>
  > = debugModule?.elementExportNames ?? new Map();

  // When validateModuleId is provided alongside runtimeValidation, generate
  // a virtual validate module with source-mapped warnings.
  const useVirtualValidate =
    runtimeValidation && !!filePath && validateModuleId != null;

  const validateModule = useVirtualValidate
    ? buildValidateModule(resolvedBlocks, filePath!, importPath)
    : null;

  // Map blockName → export fn name from the virtual validate module
  const validateExports: Map<string, string> =
    validateModule?.exportNames ?? new Map();

  const imports: ParsedImport[] = [];

  // Import debug functions first (before runtime) when using virtual module.
  // Collect all export names: per-block and per-element.
  const allDebugExportNames: string[] = [...debugExports.values()];

  for (const elMap of elementDebugExports.values()) {
    allDebugExportNames.push(...elMap.values());
  }

  if (debugModule && allDebugExportNames.length > 0) {
    imports.push(namedImport(debugModuleId!, allDebugExportNames));
  }

  // Import validate functions when using virtual validate module
  if (validateModule && validateExports.size > 0) {
    imports.push(namedImport(validateModuleId!, [...validateExports.values()]));
  }

  if (resolvedBlocks.length > 0) {
    if (runtimeValidation) {
      imports.push({
        source: importPath,
        sideEffectOnly: false,
        isTypeOnly: false,
        named: [
          { imported: 'createBlockWithValidation', local: 'createBlock' },
        ],
      });
    } else {
      imports.push(namedImport(importPath, ['createBlock']));
    }
  }

  const blockDescriptors = new CodeBuilder();

  for (const block of resolvedBlocks) {
    let debugExpr: string | null = null;

    if (enableDebug && filePath) {
      if (useVirtualDebug) {
        const exportName = debugExports.get(block.name);
        debugExpr = exportName ?? null;
      } else {
        debugExpr = buildDebugWalkerSource(block, filePath, source);
      }
    }

    // For blocks with inheritance the class string includes ancestor classes
    // (ordered from root to direct parent) followed by the block's own class.
    const classString = [...block.inheritedClassNames, block.className].join(
      ' ',
    );

    blockDescriptors.line(`const ${block.name} = createBlock({`);

    blockDescriptors.indent((codeBuilder) => {
      codeBuilder.line(`className: '${classString}',`);
      codeBuilder.line(`params: [`);
      codeBuilder.indent((inner) => {
        for (const param of block.params) {
          inner.line(`${paramTuple(param)},`);
        }
      });
      codeBuilder.line(`],`);
      codeBuilder.line(`synths: [`);
      codeBuilder.indent((inner) => {
        for (const syn of block.synthetics) {
          inner.line(
            `['${syn.attrName}', '${syn.leftCamel}', '${syn.op}', '${syn.rightCamel}'],`,
          );
        }
      });
      codeBuilder.line(`],`);

      if (debugExpr) {
        codeBuilder.line(`debug: ${debugExpr},`);
      }

      if (runtimeValidation) {
        const validateExportName = validateExports.get(block.name);

        if (validateExportName) {
          // Virtual validate module path: use the generated function as validateFn.
          // No name/enumDefs needed — the generated function handles all checks.
          codeBuilder.line(`validateFn: ${validateExportName},`);
        } else {
          // Fallback path (no virtual module): emit name/enumDefs for runtime checks.
          codeBuilder.line(`name: '${block.name}',`);

          const enumDefsLiteral = buildEnumDefsLiteral(block);

          if (enumDefsLiteral) {
            codeBuilder.line(`enumDefs: ${enumDefsLiteral},`);
          }
        }
      }
    });

    blockDescriptors.line(`});`);

    // Attach element helpers as properties on the block function.
    // Each element is a parameter-less helper returning only the class name(s).
    for (const element of block.elements) {
      const elDebugExpr = useVirtualDebug
        ? (elementDebugExports.get(block.name)?.get(element.name) ?? null)
        : null;
      const debugPart = elDebugExpr ? `, debug: ${elDebugExpr}` : '';

      blockDescriptors.line(
        `${block.name}.${element.name} = createBlock({ className: '${element.className}', params: [], synths: []${debugPart} });`,
      );
    }
  }

  const parts: JsModuleParts = {
    sideEffectImports: [],
    imports,
    blockDescriptors,
    blocksExport: resolvedBlocks.map((resolvedBlock) => resolvedBlock.name),
    postamble: null,
  };

  return {
    parts,
    debugModuleCode:
      debugModule && allDebugExportNames.length > 0 ? debugModule.code : null,
    validateModuleCode:
      validateModule && validateExports.size > 0 ? validateModule.code : null,
  };
}

/** Convenience for building a named-only ParsedImport. */
function namedImport(source: string, names: string[]): ParsedImport {
  return {
    source,
    sideEffectOnly: false,
    isTypeOnly: false,
    named: names.map((name) => ({ imported: name, local: name })),
  };
}

// Param tuple helpers.

/**
 * Builds the `enumDefs` object literal for `_hValidate` descriptors.
 * Returns `null` when the block has no enum-typed params.
 *
 * The result looks like: `{ 1: ['light', 'dark'], 3: ['sm', 'md', 'lg'] }`
 * where each key is the zero-based index of the param in the `params` array.
 */
function buildEnumDefsLiteral(block: ResolvedBlock): string | null {
  const entries: string[] = [];

  for (let idx = 0; idx < block.params.length; idx++) {
    const param = block.params[idx];

    if (
      param.type === 'enum' &&
      param.enumValues &&
      param.enumValues.length > 0
    ) {
      const values = param.enumValues.map((val) => `'${val}'`).join(', ');

      entries.push(`${idx}: [${values}]`);
    }
  }

  if (entries.length === 0) {
    return null;
  }

  return `{ ${entries.join(', ')} }`;
}

function paramTuple(param: ResolvedParam): string {
  const camel = param.camelName;
  // The runtime writes the value to `style[cssVarName]`, so we ship the
  // block-scoped form (`--e-<hash>-name`) — never the unprefixed alias.
  const cssVarName = param.cssVarName;
  // `null` literal type is treated as string at the runtime level.
  const type = param.type === 'null' ? 'string' : param.type;
  const optional = param.optional ? 'true' : 'false';
  const def = defaultLiteral(param.defaultValue);
  const attr = param.attrName ? `'${param.attrName}'` : 'null';

  return `[${attr}, '${camel}', '${cssVarName}', ${def}, ${optional}, '${type}']`;
}

function defaultLiteral(value: LiteralValue | null): string {
  if (!value || value.kind === 'null') {
    return 'null';
  }

  switch (value.kind) {
    case 'boolean':
      return value.boolean ? 'true' : 'false';
    case 'number':
      return String(value.number);
    case 'unit':
      // Pass as a string to match `${number}${Unit}` user-facing API.
      return `'${literalToCss(value)}'`;
    case 'string':
      return `'${escapeString(value.string!)}'`;
    case 'color':
      // Color literals reach the runtime as plain strings (already
      // canonicalised by the parser).
      return `'${escapeString(value.color!)}'`;
  }
}

function escapeString(str: string): string {
  return str.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

// Debug walker emission.

/**
 * Builds the JS expression that, when evaluated, produces the debug
 * walker function for `block`. Returns `null` when the block has no
 * reachable `@debug` statements.
 *
 * The returned expression is a `new Function('values', source)` call
 * embedded directly in the descriptor. We use `new Function` (instead
 * of an inline arrow function) so the body can carry its own
 * `//# sourceURL` and `//# sourceMappingURL` comments, which DevTools
 * uses to attribute the resulting `console.log` calls to the original
 * `.ecss` file at the position of each `@debug`.
 *
 * Trade-off: `new Function` is a form of `eval` and is blocked by
 * strict CSPs that forbid `unsafe-eval`. Debug output is therefore an
 * opt-in build option (`enableDebug: true`), and consumers running
 * with such a CSP are expected to keep it disabled.
 */
function buildDebugWalkerSource(
  block: ResolvedBlock,
  filePath: string,
  _source: string,
): string | null {
  const tree = buildDebugTree(block);

  if (!tree || tree.length === 0) {
    return null;
  }

  const paramByOriginal = new Map<string, ResolvedParam>();

  for (const param of block.params) {
    paramByOriginal.set(param.originalName, param);
  }

  const builder = new BodyBuilder(paramByOriginal);

  builder.emitNodes(tree);

  // The body we emit will become the *body* of a Function — but
  // `new Function('values', body)` wraps it with two preamble lines:
  //
  //   function anonymous(values
  //   ) {
  //   <body line 0>
  //   …
  //   }
  //
  // The source map applies to the *evaluated* source, so generated
  // line 0 of the map corresponds to V8's `function anonymous(values`
  // — not to our first body line. We compensate by prepending two
  // null mappings (= "no source for this line") so DevTools attributes
  // each `console.log` call to the originating `@debug` instead of to
  // the next mapping it can find (which used to look like every debug
  // line was offset by one or pointed at `<anonymous>`).
  const prefix: Array<SourceMapping | null> = new Array(
    NEW_FUNCTION_PREFIX_LINES,
  ).fill(null);
  const mappingsForMap: Array<SourceMapping | null> = [
    ...prefix,
    ...builder.mappings,
  ];
  const generatedLineCount = NEW_FUNCTION_PREFIX_LINES + builder.lineCount;

  // Pass `null` for sourcesContent — the browser fetches the `.ecss` file
  // directly via `sources[0]` (which Vite serves as an origin-relative URL).
  // Omitting the full source text here avoids embedding potentially large
  // .ecss content once per block, keeping dev-mode bundle sizes in check.
  const mapJson = buildLineSourceMap(
    filePath,
    null,
    mappingsForMap,
    generatedLineCount,
  );
  const sourceMappingUrl = toBase64DataUrl(mapJson);

  const body =
    builder.toSource() +
    `\n${SOURCE_URL_DIRECTIVE}${filePath}` +
    `\n${SOURCE_MAP_DIRECTIVE}${sourceMappingUrl}`;

  return `new Function('values', ${jsString(body)})`;
}

/** Internal result shape for {@link buildDebugModule}. */
interface DebugModuleResult {
  /** Full source code of the virtual debug ES module. */
  code: string;
  /** Maps each block name to the export function name in the module. */
  exportNames: Map<string, string>;
  /**
   * Maps block name → element name → export function name.
   * Only populated for elements that contain at least one `@debug` statement.
   */
  elementExportNames: Map<string, Map<string, string>>;
}

/**
 * Builds the virtual debug module that exports one named function per block
 * that has reachable `@debug` statements.
 *
 * The generated module is a plain ES module:
 * ```
 * export function __dbg_Button(values) {
 *   console.log("hi");
 * }
 * // sourceMappingURL=data:...
 * ```
 *
 * Because this module uses a `\0`-prefixed virtual ID, Vite's
 * `importAnalysis` plugin skips it entirely (no HMR injection, no import
 * rewriting), so the embedded `//# sourceMappingURL` is never replaced.
 * This guarantees that source map line numbers are always correct without
 * any offset compensation — unlike the `new Function` approach which
 * needed `NEW_FUNCTION_PREFIX_LINES` padding.
 */
function buildDebugModule(
  blocks: ResolvedBlock[],
  filePath: string,
  _moduleId: string,
  runtimeImport: string,
): DebugModuleResult {
  const exportNames = new Map<string, string>();
  const elementExportNames = new Map<string, Map<string, string>>();
  const moduleCb = new CodeBuilder();

  // Collect blocks that have debug statements first (to avoid emitting the
  // module at all when there's nothing to debug).
  const debugBlocks: Array<{
    block: ResolvedBlock;
    tree: ReturnType<typeof buildDebugTree>;
  }> = [];
  for (const block of blocks) {
    const tree = buildDebugTree(block);
    if (tree && tree.length > 0) {
      debugBlocks.push({ block, tree });
    }
  }

  // Also collect blocks whose elements have debug statements (even if the
  // block itself has none), so element-only @debug files are handled too.
  const blocksWithElementDebug = new Set<ResolvedBlock>();
  for (const block of blocks) {
    for (const item of block.body) {
      if (item.kind === 'element' && item.element) {
        const elTree = buildElementDebugTree(item.element.body);
        if (elTree && elTree.length > 0) {
          blocksWithElementDebug.add(block);
          break;
        }
      }
    }
  }

  const hasAnyDebug = debugBlocks.length > 0 || blocksWithElementDebug.size > 0;

  if (!hasAnyDebug) {
    return { code: '', exportNames, elementExportNames };
  }

  // Import the shared ecssLog helper from the runtime — one import for the
  // whole file, shared across all blocks (no per-block duplication).
  moduleCb.line(`import { ecssLog } from '${runtimeImport}';`);

  // Helper to emit a single debug function (block or element).
  const emitDebugFn = (
    exportName: string,
    paramByOriginal: Map<string, ResolvedParam>,
    blockName: string,
    elementName: string | null,
    tree: DebugNode[],
  ): void => {
    const builder = new BodyBuilder(paramByOriginal, {
      blockName,
      elementName,
    });

    builder.emitNodes(tree);

    moduleCb.line(`export function ${exportName}(values) {`);

    moduleCb.indent((codeBuilder) => {
      // Re-emit each body line through codeBuilder.line so it picks up the function-
      // body indent level. CodeBuilder guarantees lines.length === mappings.length
      // on `builder`, so we can index in parallel without risk of drift.
      for (let i = 0; i < builder.lines.length; i++) {
        codeBuilder.line(builder.lines[i], builder.mappings[i]);
      }
    });

    moduleCb.line('}');
  };

  // Track which blocks we've already built paramByOriginal for.
  const paramMaps = new Map<string, Map<string, ResolvedParam>>();
  const getParamMap = (block: ResolvedBlock): Map<string, ResolvedParam> => {
    let pm = paramMaps.get(block.name);

    if (!pm) {
      pm = new Map<string, ResolvedParam>();

      for (const param of block.params) {
        pm.set(param.originalName, param);
      }

      paramMaps.set(block.name, pm);
    }

    return pm;
  };

  for (const { block, tree } of debugBlocks) {
    const exportName = `__dbg_${block.name}`;

    exportNames.set(block.name, exportName);
    emitDebugFn(exportName, getParamMap(block), block.name, null, tree!);
  }

  // Emit per-element debug functions.
  // Multiple @element declarations with the same name are merged (their bodies
  // concatenated) so all @debug statements from every declaration are captured.
  for (const block of blocks) {
    // Group element bodies by name.
    const elBodies = new Map<string, BlockItem[]>();

    for (const item of block.body) {
      if (item.kind === 'element' && item.element) {
        const existing = elBodies.get(item.element.name) ?? [];
        existing.push(...item.element.body);
        elBodies.set(item.element.name, existing);
      }
    }

    for (const element of block.elements) {
      const body = elBodies.get(element.name);

      if (!body) {
        continue;
      }

      const elTree = buildElementDebugTree(body);

      if (!elTree || elTree.length === 0) {
        continue;
      }

      const elExportName = `__dbg_${block.name}__${element.name}`;
      let elMap = elementExportNames.get(block.name);

      if (!elMap) {
        elMap = new Map<string, string>();
        elementExportNames.set(block.name, elMap);
      }

      elMap.set(element.name, elExportName);

      emitDebugFn(
        elExportName,
        getParamMap(block),
        block.name,
        element.name,
        elTree,
      );
    }
  }

  // Module-level source map.  No sourcesContent — browser fetches the raw
  // .ecss file via sources[0] (Vite serves it from the dev server).
  const mapJson = buildLineSourceMap(
    filePath,
    null,
    moduleCb.mappings,
    moduleCb.lineCount,
  );
  const sourceMappingUrl = toBase64DataUrl(mapJson);

  const code =
    moduleCb.toSource() + `\n${SOURCE_MAP_DIRECTIVE}${sourceMappingUrl}`;

  return { code, exportNames, elementExportNames };
}

// Validate module emission.

/** Internal result shape for {@link buildValidateModule}. */
interface ValidateModuleResult {
  /** Full source code of the virtual validate ES module. */
  code: string;
  /** Maps each block name to the export function name in the module. */
  exportNames: Map<string, string>;
}

/**
 * Builds the virtual validate module that exports one named function per block
 * that has at least one `@param` declaration.
 *
 * Each generated function delegates all validation logic to the runtime
 * `checkParams` helper (which returns violation strings), then calls
 * `console.log(...ecssWarn(...))` for each violation.
 *
 * The key property of this architecture: the `console.log` line in the
 * **generated module** carries a source map entry pointing to the `@block`
 * declaration in the `.ecss` file. Because the module uses a `\0`-prefixed
 * virtual ID, Vite's importAnalysis plugin skips it entirely — the embedded
 * `//# sourceMappingURL` is never rewritten — so DevTools attributes every
 * warning to the originating block declaration.
 *
 * Generated code shape (per block):
 * ```js
 * const __p_Button = [['variant','--e-abc-variant','string',false,null,null],...];
 * const __e_Button = {0:['sm','md','lg']};           // omitted if no enum params
 * export function __validate_Button(args) {
 *   for (const msg of checkParams(__p_Button, __e_Button, args))
 *     console.log(...ecssWarn('Button', null, msg));  // ← mapped to @block line
 * }
 * ```
 */
function buildValidateModule(
  blocks: ResolvedBlock[],
  filePath: string,
  runtimeImport: string,
): ValidateModuleResult {
  const exportNames = new Map<string, string>();

  // Only emit functions for blocks that have at least one param.
  const blocksWithParams = blocks.filter((blk) => blk.params.length > 0);

  if (blocksWithParams.length === 0) {
    return { code: '', exportNames };
  }

  const moduleCb = new CodeBuilder();

  // Single shared import for both the checker and the warning helper.
  moduleCb.line(`import { checkParams, ecssWarn } from '${runtimeImport}';`);

  for (const block of blocksWithParams) {
    const exportName = `__validate_${block.name}`;

    exportNames.set(block.name, exportName);

    // The console.log call in the generated function maps to the @block
    // declaration line so DevTools click-through jumps to the right place.
    const blockSpan: LineMapping = spanToMapping(block.span);

    // Encode param tuples — same format as the main module descriptor but
    // inlined here since this is a separate virtual module.
    const paramTuplesLit = block.params
      .map((par) => paramTuple(par))
      .join(', ');

    moduleCb.line(`const __p_${block.name} = [${paramTuplesLit}];`);

    // Encode enumDefs (only when the block has at least one enum param).
    const enumDefsLit = buildEnumDefsLiteral(block);
    let enumDefsArg: string;

    if (enumDefsLit) {
      moduleCb.line(`const __e_${block.name} = ${enumDefsLit};`);
      enumDefsArg = `__e_${block.name}`;
    } else {
      enumDefsArg = 'undefined';
    }

    // Function body: delegate to checkParams, then log each violation.
    // The `console.log` line is the one that maps to the @block declaration.
    const blockNameLit = jsString(block.name);

    moduleCb.line(`export function ${exportName}(args) {`);
    moduleCb.indent((codeBuilder) => {
      codeBuilder.line(
        `for (const msg of checkParams(__p_${block.name}, ${enumDefsArg}, args))`,
      );
      codeBuilder.indent((inner) =>
        inner.line(
          `console.log(...ecssWarn(${blockNameLit}, null, msg));`,
          blockSpan, // ← click-through to @block declaration
        ),
      );
    });
    moduleCb.line(`}`);
  }

  // Module-level source map. No sourcesContent — browser fetches the raw
  // .ecss file via sources[0] (Vite serves it from the dev server).
  const mapJson = buildLineSourceMap(
    filePath,
    null,
    moduleCb.mappings,
    moduleCb.lineCount,
  );
  const sourceMappingUrl = toBase64DataUrl(mapJson);
  const code =
    moduleCb.toSource() + `\n${SOURCE_MAP_DIRECTIVE}${sourceMappingUrl}`;

  return { code, exportNames };
}

/** Options that control log formatting in the generated walker body. */
interface BodyBuilderOptions {
  /**
   * When set, `console.log` calls are replaced with styled
   * `console.log(...__ecss_log(blockName, elementName, ...args))` calls
   * that render coloured ECSS / Block / Element badges in DevTools.
   */
  blockName?: string;
  /**
   * Element name for element-level `@debug` statements, or `null` for
   * block-level ones. Only used when {@link blockName} is set.
   */
  elementName?: string | null;
}

/**
 * Translates a {@link DebugNode} tree into a function body string and
 * tracks per-line source mappings.
 *
 * Internally backed by a {@link CodeBuilder} which owns the
 * `lines.length === mappings.length` invariant — there is no public API
 * on `BodyBuilder` that can desynchronise the two.
 */
class BodyBuilder {
  private readonly codeBuilder = new CodeBuilder();

  constructor(
    private readonly params: Map<string, ResolvedParam>,
    private readonly opts: BodyBuilderOptions = {},
  ) {}

  get lineCount(): number {
    return this.codeBuilder.lineCount;
  }

  get lines(): readonly string[] {
    return this.codeBuilder.lines;
  }

  /**
   * Per-line source mappings. May contain `null` slots for lines without
   * source attribution (none today — every emitted line carries a span —
   * but the type permits it for forward-compatibility with module-level
   * builders that interleave unmapped boilerplate).
   */
  get mappings(): readonly LineMapping[] {
    return this.codeBuilder.mappings;
  }

  toSource(): string {
    return this.codeBuilder.toSource();
  }

  emitNodes(nodes: DebugNode[]): void {
    for (const node of nodes) {
      if (node.kind === 'debug') {
        this.emitLeaf(node);
      } else {
        this.emitIf(node);
      }
    }
  }

  private emitLeaf(leaf: DebugLeaf): void {
    const mapping = spanToMapping(leaf.statement.span);

    if (this.opts.blockName) {
      // Pretty format: styled ECSS / Block / Element badges via __ecss_log
      const args = leaf.statement.args
        .map((argument) => this.argToDisplay(argument))
        .join(', ');
      const elemArg =
        this.opts.elementName != null
          ? `'${escapeString(this.opts.elementName)}'`
          : 'null';

      this.codeBuilder.line(
        `console.log(...ecssLog('${escapeString(this.opts.blockName)}', ${elemArg}${args.length ? ', ' + args : ''}));`,
        mapping,
      );
    } else {
      // Legacy format (new Function fallback, non-Vite usage)
      const args = leaf.statement.args
        .map((argument) => this.argToJs(argument))
        .join(', ');

      this.codeBuilder.line(`console.log(${args});`, mapping);
    }
  }

  private emitIf(node: DebugIf): void {
    const branches = node.branches;
    const elseBody = node.elseBody;

    if (branches.length === 0 && elseBody) {
      // Pure unconditional fallback (the chain folded to nothing but an
      // effective `else`). Inline the body without a guard.
      this.emitNodes(elseBody);
      return;
    }

    branches.forEach((branch, index) => {
      const keyword = index === 0 ? 'if' : 'else if';
      const expression = this.conditionToJs(branch.condition);
      const guardMapping = spanToMapping(
        leafSpan(branch.body) ?? syntheticSpan(),
      );

      this.codeBuilder.line(`${keyword} (${expression}) {`, guardMapping);
      this.codeBuilder.indent(() => this.emitNodes(branch.body));
      this.codeBuilder.line(`}`, guardMapping);
    });

    if (elseBody && elseBody.length > 0) {
      const guardMapping = spanToMapping(leafSpan(elseBody) ?? syntheticSpan());

      this.codeBuilder.line(`else {`, guardMapping);
      this.codeBuilder.indent(() => this.emitNodes(elseBody));
      this.codeBuilder.line(`}`, guardMapping);
    }
  }

  // ─── Argument / condition translation ──────────────────────────────────

  private argToJs(argument: DebugArg): string {
    if (argument.kind === 'literal' && argument.literal) {
      return literalToJs(argument.literal);
    }

    // var: look up the resolved param's camelName.
    const camel = this.lookupCamel(argument.varName ?? '');

    return `values.${camel}`;
  }

  /**
   * Like {@link argToJs} but wraps string literals in double-quote
   * characters so they appear as `"value"` in the DevTools console
   * (instead of `value` without any surrounding quotes).
   *
   * Used by the styled `__ecss_log` path; the legacy `new Function`
   * path keeps using the original {@link argToJs}.
   */
  private argToDisplay(argument: DebugArg): string {
    if (argument.kind === 'literal' && argument.literal) {
      if (argument.literal.kind === 'string') {
        // Generate a single-quoted JS string whose value is: "original"
        return `'"${escapeString(argument.literal.string!)}"'`;
      }

      return literalToJs(argument.literal);
    }

    const camel = this.lookupCamel(argument.varName ?? '');

    return `values.${camel}`;
  }

  private conditionToJs(expression: ConditionExpression): string {
    switch (expression.kind) {
      case 'static':
        return expression.value ? 'true' : 'false';
      case 'literal':
        // Bare literals are folded to `static` by const-substitution and
        // should never reach this point at runtime, but fall back to
        // strict JS-style truthiness anyway.
        return literalToJs(expression.value);
      case 'var': {
        const camel = this.lookupCamel(expression.var);
        // Mirror the runtime's data-attribute presence rules: the
        // attribute is set iff the value is non-null/undefined for
        // non-boolean params, or strictly `true` for boolean params.
        // This keeps the debug walker in lockstep with the CSS branch
        // selection so we never log from a branch that didn't actually
        // apply (or vice versa).
        const param = this.params.get(expression.var);

        if (param?.type === 'boolean') {
          return `values.${camel} === true`;
        }

        return `values.${camel} !== null && values.${camel} !== undefined`;
      }
      case 'not':
        return `!(${this.conditionToJs(expression.expr)})`;
      case 'and':
        return `(${this.conditionToJs(expression.left)}) && (${this.conditionToJs(expression.right)})`;
      case 'or':
        return `(${this.conditionToJs(expression.left)}) || (${this.conditionToJs(expression.right)})`;
      case 'comparison': {
        const left = this.operandToJs(expression.left);
        const right = this.operandToJs(expression.right);
        const op = expression.op === '==' ? '===' : '!==';

        return `${left} ${op} ${right}`;
      }
    }
  }

  private operandToJs(operand: Operand): string {
    if (operand.kind === 'literal') {
      return literalToJs(operand.value);
    }

    const camel = this.lookupCamel(operand.var);

    return `values.${camel}`;
  }

  private lookupCamel(originalName: string): string {
    const param = this.params.get(originalName);

    // Semantic analysis guarantees the param exists; fall back to the
    // raw name with `--` stripped to keep the generated source readable
    // even in the unexpected case of a stale lookup.
    return param ? param.camelName : originalName.replace(/^--/, '');
  }
}

function literalToJs(value: LiteralValue): string {
  switch (value.kind) {
    case 'string':
      return jsString(value.string!);
    case 'number':
      return String(value.number);
    case 'unit':
      // Unit values arrive at runtime as strings (e.g. `"100px"`); keep
      // the textual form so equality checks against param values work.
      return jsString(`${value.number}${value.unitSuffix!}`);
    case 'boolean':
      return value.boolean ? 'true' : 'false';
    case 'null':
      return 'null';
    case 'color':
      // Color literals are plain strings on the JS side.
      return jsString(value.color!);
  }
}

/**
 * Returns a JS string literal for an arbitrary string. Uses JSON
 * encoding because the result must round-trip safely through
 * `new Function('values', '<...>')` — JSON's escape rules cover every
 * character that would otherwise need special handling.
 */
function jsString(str: string): string {
  return JSON.stringify(str);
}

/** Convert a parser {@link Span} to a {@link LineMapping} target. */
function spanToMapping(span: Span): LineMapping {
  return {
    sourceLine: Math.max(0, span.line - 1),
    sourceColumn: Math.max(0, span.column),
  };
}

/**
 * Picks a representative source span for an `@if`-related synthetic
 * line (guard / closing brace) by taking the first `@debug`'s span
 * inside the body. This produces sensible click-throughs in DevTools
 * — clicking the guard line jumps to the first thing it gates.
 */
function leafSpan(nodes: DebugNode[]): Span | null {
  for (const node of nodes) {
    if (node.kind === 'debug') {
      return node.statement.span;
    }

    const inner = leafSpan(node.branches.flatMap((br) => br.body));

    if (inner) {
      return inner;
    }

    if (node.elseBody) {
      const elseInner = leafSpan(node.elseBody);

      if (elseInner) {
        return elseInner;
      }
    }
  }

  return null;
}

function syntheticSpan(): Span {
  return { line: 1, column: 0, endLine: 1, endColumn: 0 };
}
