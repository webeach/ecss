import {
  compile,
  compileModule,
  generateDts,
  type CompileModuleExtras,
  type EcssAdapter,
  type EcssConfig,
  type EcssStylesheet,
} from '@ecss/compiler';

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

export { generateSharedDts } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Return value of {@link processEcssFile}. */
interface ProcessResult {
  css: string;
  /** Debug module code to serve at the `debugModuleId` URL (may be null). */
  debugModuleCode: string | null;
  js: string;
  /** Validate module code to serve at the `validateModuleId` URL (may be null). */
  validateModuleCode: string | null;
}

/**
 * Vite-plugin-level resolved config. Same shape as the user-facing `EcssConfig`
 * (sourced entirely from `ecss.config.*`), but narrows `adapters` from the loose
 * `EcssConfigAdapter[]` to the full `EcssAdapter[]` the plugin actually runs.
 */
export interface EcssPluginConfig extends EcssConfig {
  /** Framework adapters that generate wrapper code for ECSS blocks. */
  adapters?: EcssAdapter[];
  /**
   * Default adapter `id` used when no `?<id>` query suffix is present.
   * `null` means only base `blocks` are exported.
   * @default null
   */
  defaultAdapter?: string | null;
}

/** Extra context the Vite plugin layer passes through `processEcssFile`. */
export interface ProcessExtras {
  /** Active adapter `id` from query suffix or `defaultAdapter`. */
  activeAdapter?: string | null;
  /**
   * Virtual module import specifier for the debug module.
   * When set, debug walkers are generated as named exports of this virtual
   * module instead of using `new Function`. The Vite plugin caches the
   * returned `debugModuleCode` and serves it at this specifier.
   */
  debugModuleId?: string;
  /**
   * Raw `.ecss` source text. Forwarded to the transformer but no longer
   * embedded in debug walker source maps — the browser fetches the file
   * directly via the URL in `sources[0]`.
   */
  source?: string;
  /**
   * Path written into the debug walker's `//# sourceURL` comment.
   * Should be project-relative so absolute developer paths
   * (`/Users/alice/...`) never leak into the production bundle.
   */
  sourceUrl?: string;
  /**
   * Virtual module import specifier for the validate module.
   * When set alongside `runtimeValidation: true`, per-block validation
   * functions with source maps are exported from a virtual module. The
   * Vite plugin caches `validateModuleCode` and serves it at this specifier.
   * Only passed by the Vite plugin when `enableDebug: true`.
   */
  validateModuleId?: string;
}

/** Return value of {@link processEcssModule}. */
export interface ProcessModuleResult {
  css: string;
  debugModuleCode: string | null;
  /** Absolute paths of every ECSS file this module transitively imports. */
  dependencies: string[];
  dts: string;
  /**
   * Adapter-contributed auxiliary files written to disk under
   * `<projectRoot>/.ecss/<adapter.id>/<rel>/<basename>.ecss/<relPath>`.
   * Empty / omitted for inline adapters.
   */
  files?: import('@ecss/compiler').AdapterFile[];
  js: string;
  validateModuleCode: string | null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** In-memory cache mapping each `.ecss` file path to its generated CSS string. */
export const cssCache = new Map<string, string>();

/**
 * Computes the directory under `.ecss/<adapterId>/` where the active
 * adapter's auxiliary files for `filePath` live.
 *
 * Layout:
 *   `<projectRoot>/.ecss/<adapterId>/<rel-src-dir>/<basename>.ecss/`
 *
 * For example, with adapter id `'svelte'` and source `src/Button.ecss`:
 *   `<projectRoot>/.ecss/svelte/src/Button.ecss/`
 *
 * The per-block directory (`<basename>.ecss/`) gives every block its own
 * namespace so multi-file generators (e.g. one `.svelte` per `@block` +
 * one per `@element` + an `index.ts`) don't clash with sibling blocks.
 *
 * Returns `null` when the path cannot be anchored (mirrors
 * {@link computeGhostDtsPath}).
 */
export function computeAdapterFileDir(
  filePath: string,
  projectRoot: string,
  adapterId: string,
): string | null {
  if (!isAbsolute(filePath) || filePath.includes('\0')) {
    return null;
  }

  const rel = relative(projectRoot, filePath);

  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return null;
  }

  const posixRel = sep === '/' ? rel : rel.split(sep).join('/');
  return join(projectRoot, '.ecss', adapterId, posixRel);
}

/**
 * Computes the ghost `.d.ts` path for the given `.ecss` file.
 *
 * Ghost files live at `<projectRoot>/.ecss/types/<rel>.d.ts`, where `<rel>` is
 * the project-root-relative path with the `.ecss` extension preserved
 * (e.g. `src/Button.ecss` → `.ecss/types/src/Button.ecss.d.ts`).
 * TypeScript resolves the import `'./Button.ecss'` against this file when
 * `rootDirs: ["./", "./.ecss/types"]` is configured in `tsconfig.json`.
 *
 * Returns `null` when the path cannot be anchored (non-absolute input, file
 * outside `projectRoot`, or virtual/null-byte id).
 */
export function computeGhostDtsPath(
  filePath: string,
  projectRoot: string,
): string | null {
  if (!isAbsolute(filePath) || filePath.includes('\0')) {
    return null;
  }

  const rel = relative(projectRoot, filePath);

  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return null;
  }

  // Normalise to forward slashes so path.join still works on Windows.
  const posixRel = sep === '/' ? rel : rel.split(sep).join('/');
  return join(projectRoot, '.ecss', 'types', posixRel) + '.d.ts';
}

/**
 * Computes the relative import path from a ghost `.d.ts` file to the project's
 * shared `_ecss_shared.d.ts`.
 *
 * The shared file always lives at `<projectRoot>/.ecss/types/_ecss_shared.d.ts`.
 * The returned path uses a `.js` extension so TypeScript's module resolver
 * maps it back to the `.d.ts` file via its standard `.js` → `.d.ts` look-up.
 *
 * Examples (given projectRoot `/proj`):
 *   - ghost at `.ecss/types/src/Button.ecss.d.ts`  → `../_ecss_shared.js`
 *   - ghost at `.ecss/types/Button.ecss.d.ts`       → `./_ecss_shared.js`
 *   - ghost at `.ecss/types/a/b/Foo.ecss.d.ts`      → `../../_ecss_shared.js`
 */
export function computeSharedRelPath(
  ghostDtsPath: string,
  projectRoot: string,
): string {
  const ghostRoot = join(projectRoot, '.ecss', 'types');
  const ghostDir = dirname(ghostDtsPath);
  const rel = relative(ghostDir, ghostRoot);
  const posixRel = sep === '/' ? rel : rel.split(sep).join('/');
  const prefix = posixRel || '.';
  return `${prefix}/_shared`;
}

/**
 * Generates the ambient module declaration file content for `.ecss?<adapter>`
 * query-suffix imports.
 *
 * TypeScript does not strip query strings from import specifiers so
 * `rootDirs`-based resolution cannot cover `import './X.ecss?react'`.
 * This function emits a wildcard `declare module '*.ecss?<id>'` block for each
 * registered adapter so those imports at least resolve to a typed (if loosely
 * typed) module rather than an error.
 *
 * TS prefers per-file `.d.ts` over wildcard ambient declarations, so the base
 * `declare module '*.ecss'` fallback here never overrides the precise ghost files.
 */
export function generateAmbientDts(adapters?: EcssAdapter[]): string {
  // NOTE: this file must remain a non-module ambient declaration file (no
  // top-level import/export) so that wildcard `declare module '*.ecss'`
  // patterns are picked up globally by TypeScript.
  const moduleBody = [
    `  type _R = import('./_shared')._EcssResult;`,
    `  type _H = ((params?: Record<string, unknown>) => _R) & { [elementName: string]: () => _R };`,
    `  export const blocks: Record<string, _H>;`,
  ].join('\n');

  const lines: string[] = [
    `declare module '*.ecss' {`,
    moduleBody,
    `}`,
    ``,
    // `?ecss-base` is the suffix module-based adapters (Svelte/Astro) use
    // from their generated entry files to import the runtime `blocks` map
    // without re-triggering the resolveId redirect onto themselves. Same
    // exported shape as the bare `*.ecss` module.
    `declare module '*.ecss?ecss-base' {`,
    moduleBody,
    `}`,
  ];

  for (const adapter of adapters ?? []) {
    lines.push(``, `declare module '*.ecss?${adapter.id}' {`, moduleBody, `}`);
  }

  return lines.join('\n') + '\n';
}

/**
 * Transforms an ECSS AST into CSS + JS and updates the in-memory CSS cache.
 *
 * If `options.generateDeclarations` is `true` and `projectRoot` is provided,
 * also writes a ghost `.d.ts` file via {@link writeDtsFile}.
 *
 * @param filePath    Absolute path to the `.ecss` source file.
 * @param ast         Parsed ECSS AST.
 * @param options     Plugin options forwarded to the transformer.
 * @param extras      Source text + display URL forwarded to the debug walker.
 * @param projectRoot Absolute project root; omit to skip ghost-file generation.
 */
export function processEcssFile(
  filePath: string,
  ast: EcssStylesheet,
  options: EcssPluginConfig,
  extras: ProcessExtras = {},
  projectRoot?: string,
): ProcessResult {
  const result = compile(ast, {
    activeAdapter: extras.activeAdapter,
    adapters: options.adapters,
    debugModuleId: extras.debugModuleId,
    defaultAdapter: options.defaultAdapter,
    enableDebug: options.enableDebug,
    filePath,
    minifyNames: options.minifyNames,
    runtimeImport: 'virtual:ecss/runtime',
    runtimeValidation: options.runtimeValidation,
    source: extras.source,
    sourceUrl: extras.sourceUrl,
    validateModuleId: extras.validateModuleId,
  });

  cssCache.set(filePath, result.css);

  if (options.generateDeclarations !== false && projectRoot) {
    writeDtsFile(filePath, ast, options, projectRoot);
  }

  return {
    css: result.css,
    debugModuleCode: result.debugModuleCode,
    js: result.js,
    validateModuleCode: result.validateModuleCode,
  };
}

/**
 * Transforms an ECSS file with full cross-file module linking into CSS + JS + DTS,
 * then updates the in-memory CSS cache.
 *
 * Internally calls {@link compileModule} which builds the dependency graph
 * and processes every imported ECSS module in topological order.
 *
 * If `options.generateDeclarations` is `true`, also writes a ghost `.d.ts` file
 * under `<projectRoot>/.ecss/types/`.
 *
 * @param filePath    Absolute path to the `.ecss` entry file.
 * @param code        Source content of `filePath` as seen by Vite.
 * @param options     Plugin options (forwarded to the transformer).
 * @param configDir   Absolute directory that contains `ecss.config.*`.
 * @param projectRoot Absolute project root (Vite's `config.root`).
 * @param extras      Source URL, debug/validate module IDs, active adapter, parseFn.
 *
 * `extras.parseFn` **must** be provided when running inside a Node.js ESM
 * context (e.g. the Vite plugin).  The `compileModule` pipeline calls the
 * parser synchronously via `require()` which is unavailable in ESM; passing
 * the already-loaded parser function sidesteps this entirely.
 */
export function processEcssModule(
  filePath: string,
  code: string,
  options: EcssPluginConfig,
  configDir: string,
  projectRoot: string,
  extras: CompileModuleExtras = {},
): ProcessModuleResult {
  const config: EcssConfig & { configDir: string } = {
    aliases: options.aliases,
    configDir,
    enableDebug: options.enableDebug,
    globalImports: options.globalImports,
    minifyNames: options.minifyNames,
    runtimeValidation: options.runtimeValidation,
  };

  // Custom host: use the Vite-provided code for the entry file (in case Vite
  // has any pre-transforms), fall back to disk for dependencies.
  const host = {
    exists(absPath: string): boolean {
      // The entry file is always "present" (its content comes from Vite).
      if (absPath === filePath) {
        return true;
      }
      return existsSync(absPath);
    },
    readFile(absPath: string): string {
      if (absPath === filePath) {
        return code;
      }
      return readFileSync(absPath, 'utf-8');
    },
  };

  // Compute the shared types import path so the DTS uses `_EcssResult` etc.
  // from `_ecss_shared.d.ts` instead of inlining them in every file.
  const ghostDtsPath =
    options.generateDeclarations !== false
      ? computeGhostDtsPath(filePath, projectRoot)
      : null;
  const sharedTypesPath = ghostDtsPath
    ? computeSharedRelPath(ghostDtsPath, projectRoot)
    : undefined;

  const result = compileModule(filePath, config, host, {
    ...extras,
    adapters: options.adapters,
    defaultAdapter: options.defaultAdapter,
    projectRoot,
    sharedTypesPath,
  });

  cssCache.set(filePath, result.css);

  if (options.generateDeclarations !== false && ghostDtsPath) {
    mkdirSync(dirname(ghostDtsPath), { recursive: true });
    writeFileSync(ghostDtsPath, result.dts, 'utf-8');
  }

  // Adapter-contributed files (e.g. generated `.svelte` SFCs). Written into
  // `.ecss/<adapter.id>/<rel-src-dir>/<basename>.ecss/` so each adapter has
  // its own namespace and per-block subdirectory keeps sibling blocks
  // isolated. The adapter id comes from the *active* adapter for this compile.
  const activeAdapterId =
    extras.activeAdapter ?? options.defaultAdapter ?? null;
  const activeAdapter = activeAdapterId
    ? options.adapters?.find((adapter) => adapter.id === activeAdapterId)
    : undefined;

  if (result.files && result.files.length > 0 && activeAdapterId) {
    const targetDir = computeAdapterFileDir(
      filePath,
      projectRoot,
      activeAdapterId,
    );

    if (targetDir) {
      for (const file of result.files) {
        const fullPath = join(targetDir, file.relPath);

        mkdirSync(dirname(fullPath), { recursive: true });
        writeFileSync(fullPath, file.content, 'utf-8');
      }

      // For *module-based* adapters (those declaring `entry`), also write
      // the compiled CSS to disk as a real `.css` file. This is a
      // workaround for Astro's dev-mode CSS collector: it traverses
      // `.astro` imports but only injects stylesheets whose resolved id
      // ends in a literal `.css` extension — our `?ecss&lang.css` virtual
      // modules satisfy Vite's `isCSSRequest()` but get silently dropped
      // by Astro's stricter check. By emitting a real on-disk
      // `styles.css` next to the generated entry, the adapter can
      // `import './styles.css'` and Astro picks it up reliably.
      //
      // Svelte adapter doesn't use this file (it still imports via
      // `?ecss&lang.css` virtual modules which Svelte's plugin handles
      // correctly), but having the file written costs nothing — Vite
      // dedupes by resolved CSS source, and unused on-disk files are
      // harmless.
      if (activeAdapter?.entry) {
        const cssPath = join(targetDir, 'styles.css');

        mkdirSync(dirname(cssPath), { recursive: true });
        writeFileSync(cssPath, result.css, 'utf-8');
      }
    }
  }

  return {
    css: result.css,
    debugModuleCode: result.debugModuleCode,
    dependencies: result.dependencies,
    dts: result.dts,
    ...(result.files && { files: result.files }),
    js: result.js,
    validateModuleCode: result.validateModuleCode,
  };
}

/**
 * Writes the ghost `.d.ts` declaration for `filePath` into
 * `<projectRoot>/.ecss/types/`.
 *
 * The ghost path mirrors the source tree: `src/Button.ecss` becomes
 * `.ecss/types/src/Button.ecss.d.ts`. TypeScript resolves the import via
 * `rootDirs: ["./", "./.ecss/types"]` in `tsconfig.json`.
 *
 * @param filePath    Absolute path to the `.ecss` source file.
 * @param ast         Parsed ECSS AST.
 * @param options     Plugin options forwarded to {@link generateDts}.
 * @param projectRoot Absolute project root (Vite's `config.root`).
 */
export function writeDtsFile(
  filePath: string,
  ast: EcssStylesheet,
  options: EcssPluginConfig,
  projectRoot: string,
): void {
  const dtsPath = computeGhostDtsPath(filePath, projectRoot);

  if (!dtsPath) {
    return;
  }

  const dts = generateDts(ast, {
    adapters: options.adapters,
    defaultAdapter: options.defaultAdapter,
    filePath,
    minifyNames: options.minifyNames,
  });

  mkdirSync(dirname(dtsPath), { recursive: true });
  writeFileSync(dtsPath, dts, 'utf-8');
}
