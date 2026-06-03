import type { EcssAdapter, EcssStylesheet } from '@ecss/compiler';
import { loadConfig, writeConfigCache } from '@ecss/config';
import type {
  ErrorPayload,
  HmrContext,
  ModuleNode,
  Plugin,
  ViteDevServer,
} from 'vite';

import {
  computeAdapterFileDir,
  computeGhostDtsPath,
  cssCache,
  generateAmbientDts,
  generateSharedDts,
  processEcssModule,
  type EcssPluginConfig,
} from './core';
import { formatEcssError, makeErrorStubModule } from './error';

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export type { EcssConfig } from '@ecss/config';
export type { EcssPluginConfig } from './core';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Vite's `this.resolve()` function signature, available inside `resolveId`.
 */
export type ViteResolve = (
  id: string,
  importer: string,
  options?: { skipSelf?: boolean },
) => Promise<{ id: string } | null | undefined>;

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Query suffix that forces compilation of an `.ecss` file with no adapter
 * applied — the resulting module exports only the base `blocks` map (plus
 * any compile-time helpers), never any adapter-generated wrappers
 * (e.g. `EButton`).
 *
 * Used by *module-based* adapters (Svelte/Astro) from their generated
 * entry files: the generated `index.ts` re-exports `blocks` via
 * `from '../X.ecss?ecss-base'` to avoid the infinite recursion that would
 * happen if it tried to import `'../X.ecss'` (which, under a module-based
 * adapter, would itself redirect back to the generated `index.ts`).
 *
 * Inline adapters (React/Vue) never need this — they don't redirect bare
 * `.ecss` imports.
 */
const BASE_QUERY = '?ecss-base';

/** Query string (without `?`) that {@link BASE_QUERY} expands to. */
const BASE_QUERY_NAME = 'ecss-base';

/**
 * Query suffix appended to virtual CSS module IDs.
 * The `&lang.css` part makes Vite's `isCSSRequest()` treat the virtual module
 * as CSS so it gets injected into the page correctly.
 */
const CSS_QUERY = '?ecss&lang.css';

/**
 * Query suffix for the virtual debug module that exports per-block walker
 * functions. Because the module ID starts with `\0`, Vite's importAnalysis
 * plugin skips it entirely — no HMR injection, no import rewriting — so the
 * embedded `//# sourceMappingURL` comment is never replaced and DevTools
 * attributes every `console.log` call to the correct `.ecss` source line.
 */
const DEBUG_QUERY = '?ecss-debug';

/**
 * Path to this plugin file, used as the `importer` argument when resolving
 * `@ecss/compiler/runtime` so that Vite searches inside
 * `@ecss/vite-plugin`'s own `node_modules`.
 */
const PLUGIN_FILE = fileURLToPath(import.meta.url);

const RESOLVED_RUNTIME_ID = '\0virtual:ecss/runtime';

const RUNTIME_MODULE_ID = 'virtual:ecss/runtime';

/**
 * Query suffix for the virtual validate module that exports per-block
 * validation functions. Same `\0`-prefix strategy as the debug module —
 * Vite's importAnalysis skips it so the embedded source map is preserved.
 * Generated only when `enableDebug: true` so source-mapped warnings are
 * limited to development builds.
 */
const VALIDATE_QUERY = '?ecss-validate';

/**
 * Cached parser function — loaded on first use to avoid a heavy synchronous
 * `require('@ecss/parser')` at plugin startup.
 */
let parseEcss: ((source: string) => EcssStylesheet) | null = null;

async function getParser(): Promise<(source: string) => EcssStylesheet> {
  if (parseEcss) {
    return parseEcss;
  }

  const mod = await import('@ecss/parser');

  // The parser's NAPI-generated `EcssStylesheet` has slightly looser literal
  // types (`kind: string` instead of `kind: 'qualified-rule' | ...`) than the
  // compiler's hand-authored version. Structurally identical — same AST, same
  // fields — so a single cast at the boundary is safe.
  parseEcss = mod.parseEcss as (source: string) => EcssStylesheet;
  return parseEcss;
}

/**
 * Returns the currently active *module-based* adapter (one that declares
 * {@link EcssAdapter.entry}), or `null` when the active adapter is inline
 * (React/Vue) or no adapter is active. The plugin uses this to decide
 * whether bare `import './X.ecss'` should be redirected to a generated
 * entry file.
 */
function getActiveModuleAdapter(config: EcssPluginConfig): EcssAdapter | null {
  const id = config.defaultAdapter;

  if (!id) {
    return null;
  }

  const adapter = config.adapters?.find((entry) => entry.id === id);

  if (!adapter || !adapter.entry) {
    return null;
  }

  return adapter;
}

/**
 * Recursively scans `dir` for files matching `extensions` and writes ghost
 * `.d.ts` files under `<projectRoot>/.ecss/types/` for each one.
 * Used during `buildStart` when `generateDeclarations` is enabled, so IDEs
 * have up-to-date types before the first build transform.
 *
 * Skips `node_modules`, `dist`, and hidden directories automatically.
 */
function scanAndWriteDts(
  dir: string,
  projectRoot: string,
  configDir: string,
  extensions: string[],
  parseFn: (source: string) => EcssStylesheet,
  options: EcssPluginConfig,
): void {
  let entries: string[];

  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) {
      continue;
    }

    const full = join(dir, entry);
    let stat;

    try {
      stat = statSync(full);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      scanAndWriteDts(
        full,
        projectRoot,
        configDir,
        extensions,
        parseFn,
        options,
      );
    } else if (extensions.some((extension) => full.endsWith(extension))) {
      try {
        const source = readFileSync(full, 'utf-8');

        processEcssModule(full, source, options, configDir, projectRoot, {
          parseFn,
        });
      } catch {
        // Skip unreadable or unparseable files silently.
      }
    }
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Creates a Vite plugin for ECSS.
 *
 * All configuration is read from `ecss.config.{ts,js,mts,mjs,cts,cjs}` in
 * the Vite project root. The config file must use `defineConfig()` from
 * `@ecss/compiler` — plain object exports are rejected at startup.
 */
export default function ecss(): Plugin {
  // Resolved after `configResolved` fires (Vite guarantees this before any
  // `transform` calls). Initialised with sensible defaults so that the very
  // first `buildStart` call (which can come before `configResolved` in some
  // edge-case tooling setups) still works.
  let resolvedOptions: EcssPluginConfig = {};

  // Captured in `configureServer` so `transform` (which runs without a
  // `server` argument) can push errors to the client overlay via WebSocket.
  let devServer: ViteDevServer | null = null;

  /**
   * Stores the most-recent error payload for each `.ecss` file that failed to
   * compile. Cleared on successful compilation of the same file.
   *
   * On a full page reload, the `transform` hook runs before any WS client has
   * connected, so `ws.send({ type: 'error' })` is silently dropped. When a new
   * client connects via `ws.on('connection', …)`, we replay every pending error
   * so the overlay still appears even after a cold reload.
   */
  const pendingErrors = new Map<
    string,
    { err: ErrorPayload['err']; type: 'error' }
  >();

  /** Maps absolute `.ecss` file paths to their virtual debug module code. */
  const debugModuleCache = new Map<string, string>();

  /** Maps absolute `.ecss` file paths to their virtual validate module code. */
  const validateModuleCache = new Map<string, string>();

  // Captured in `configResolved` so per-file paths emitted into the
  // generated bundle (notably the `@debug` walker's `//# sourceURL`
  // comment) can be expressed relative to the project root. Without
  // this, an absolute path like `/Users/alice/work/app/src/Btn.ecss`
  // would end up baked into production JS, leaking the developer's
  // home-directory layout.
  let projectRoot: string = process.cwd();

  /**
   * The directory that contains `ecss.config.*` — used by the module resolver
   * to expand `aliases` and `globalImports` paths. Defaults to `projectRoot`.
   */
  let configDir: string = process.cwd();

  /**
   * Reverse importer index: maps each dependency absolute path to the set of
   * `.ecss` files that import it (directly or transitively, as reported by the
   * last successful compile of each file). Used in `handleHotUpdate` to
   * propagate HMR invalidation from a changed dependency to all its importers.
   */
  const reverseIndex = new Map<string, Set<string>>();

  /**
   * Forward dependency map: maps each importer to the dep list from its last
   * successful compile. Used to clean up stale reverse-index entries.
   */
  const depsMap = new Map<string, string[]>();

  /** Update the reverse-importer index for `importer` given its new `deps`. */
  function updateDepIndex(importer: string, deps: string[]): void {
    // Remove stale entries for this importer.
    const prevDeps = depsMap.get(importer) ?? [];

    for (const dep of prevDeps) {
      reverseIndex.get(dep)?.delete(importer);
    }

    // Register new deps.
    depsMap.set(importer, deps);

    for (const dep of deps) {
      let importers = reverseIndex.get(dep);

      if (!importers) {
        importers = new Set();
        reverseIndex.set(dep, importers);
      }

      importers.add(importer);
    }
  }

  /**
   * Compiles `code` to `{ js, deps, ok }` and updates the in-memory CSS cache.
   *
   * Uses `processEcssModule` (which in turn calls `transformModule`) so the
   * full module graph — including any `@import`-ed ECSS files — is resolved
   * and linked before emission.
   *
   * On failure, sends a structured error to the Vite client overlay, stores
   * an empty CSS string (so the sibling `?ecss&lang.css` request still
   * resolves with HTTP 200), and returns a JS stub that rethrows the error
   * at module-eval time. This keeps the Network panel free of 500s while
   * still surfacing the failure prominently in the browser console and the
   * Vite error overlay.
   */
  async function compileAsync(
    filePath: string,
    code: string,
    activeAdapter?: string | null,
  ): Promise<{
    dependencies: string[];
    js: string;
    map?: string;
    ok: boolean;
  }> {
    // Ensure the parser is loaded (lazy import the first time).
    // The loaded function is passed as `parseFn` into `processEcssModule` so
    // that `transformModule` / `ModuleLoader` never falls back to the
    // synchronous `require('@ecss/parser')` path, which does not work inside
    // Node.js ESM (i.e. when the Vite plugin is loaded as an ES module).
    const parseFn = await getParser();

    try {
      const displayPath = toDisplayPath(filePath, projectRoot);
      const debugModuleId = `${displayPath}${DEBUG_QUERY}`;
      // Validate module (with source maps) is only generated when enableDebug
      // is true — source-mapped warnings are a dev-only feature.
      const validateModuleId = resolvedOptions.enableDebug
        ? `${displayPath}${VALIDATE_QUERY}`
        : undefined;
      const result = processEcssModule(
        filePath,
        code,
        resolvedOptions,
        configDir,
        projectRoot,
        {
          activeAdapter,
          debugModuleId,
          parseFn,
          sourceUrl: displayPath,
          validateModuleId,
        },
      );

      if (result.debugModuleCode) {
        debugModuleCache.set(filePath, result.debugModuleCode);
      } else {
        debugModuleCache.delete(filePath);
      }

      if (result.validateModuleCode) {
        validateModuleCache.set(filePath, result.validateModuleCode);
      } else {
        validateModuleCache.delete(filePath);
      }

      pendingErrors.delete(filePath);

      return { dependencies: result.dependencies, js: result.js, ok: true };
    } catch (error) {
      const payload = formatEcssError(error, filePath, code);

      // Push to the client overlay if we are in dev mode.
      if (devServer) {
        devServer.ws.send({ err: payload, type: 'error' });
      }
      // Buffer the error so it can be replayed to new WS connections
      // (cold page reload: the client connects after `transform` runs).
      pendingErrors.set(filePath, { err: payload, type: 'error' });

      // Pretty server-console log mirroring the overlay output, with a
      // location string Vite (and many editors) can click on.
      const locTag = payload.loc
        ? ` ${payload.loc.file}:${payload.loc.line}:${payload.loc.column}`
        : '';
      const frame = payload.frame ? `\n${payload.frame}` : '';
      // eslint-disable-next-line no-console
      console.error(`\n[ecss]${locTag}\n${payload.message}${frame}\n`);

      // Empty CSS so the sibling `?ecss&lang.css` request still resolves
      // with HTTP 200 (otherwise it would 404 / 500 and block the page).
      cssCache.set(filePath, '/* ECSS error — see overlay */\n');

      // The stub ships with a source map that points every generated line
      // back at the offending location in the source `.ecss` file. With it,
      // the browser's console click takes the user straight to the source.
      // We pass the display path (project-root-relative) so the absolute
      // developer path never leaks into the headline or the source-map
      // `sources[0]` field (which the browser resolves as an origin-relative
      // URL: `http://localhost:5173/src/Btn.ecss`).
      const stub = makeErrorStubModule(
        payload,
        toDisplayPath(filePath, projectRoot),
        code,
      );

      return { dependencies: [], js: stub.code, map: stub.map, ok: false };
    }
  }

  return {
    name: 'ecss',
    enforce: 'pre',

    async configResolved(config) {
      projectRoot = config.root;
      configDir = config.root;

      const fileConfig = await loadConfig(projectRoot, {
        command: config.command,
        isSsrBuild: !!config.build?.ssr,
        mode: config.mode,
      });

      // adapters/defaultAdapter come from ecss.config.ts only — the plugin takes
      // no config arguments. EcssConfig types `adapters` with the minimal
      // structural contract (EcssConfigAdapter); the cast narrows it to the full
      // EcssAdapter[] the plugin runs — the runtime objects (from reactAdapter()
      // etc.) are full adapters, so this is sound.
      resolvedOptions = fileConfig as EcssPluginConfig;

      await writeConfigCache(projectRoot, fileConfig);
    },

    configureServer(server) {
      devServer = server;

      // Replay any pending errors to new WS clients — covers the case where
      // `transform` runs during a full page reload before the browser has
      // established its WebSocket connection. Vite buffers its own errors and
      // resends them; we do the same for our HTTP-200 stub path.
      server.ws.on('connection', (_socket) => {
        for (const payload of pendingErrors.values()) {
          server.ws.send(payload);
        }
      });

      // Remove the ghost `.d.ts` when a source `.ecss` file is deleted.
      const extensions = ['.ecss'];

      server.watcher.on('unlink', (file: string) => {
        if (!extensions.some((extension) => file.endsWith(extension))) {
          return;
        }

        const dtsPath = computeGhostDtsPath(file, projectRoot);

        if (dtsPath) {
          rmSync(dtsPath, { force: true });
        }

        // Remove the per-block adapter directory for *every* registered
        // module-based adapter (not just the active one). A user can switch
        // `defaultAdapter` between runs; the orphan dirs from inactive
        // adapters would otherwise linger across rebuilds.
        for (const adapter of resolvedOptions.adapters ?? []) {
          if (!adapter.entry) {
            continue;
          }

          const dir = computeAdapterFileDir(file, projectRoot, adapter.id);

          if (dir && isAbsolute(projectRoot) && dir.startsWith(projectRoot)) {
            rmSync(dir, { recursive: true, force: true });
          }
        }

        cssCache.delete(file);
        pendingErrors.delete(file);
        debugModuleCache.delete(file);
        validateModuleCache.delete(file);

        const prevDeps = depsMap.get(file) ?? [];

        for (const dep of prevDeps) {
          reverseIndex.get(dep)?.delete(file);
        }

        depsMap.delete(file);
        reverseIndex.delete(file);
      });
    },

    async buildStart() {
      if (resolvedOptions.generateDeclarations === false) {
        return;
      }

      const ghostRoot = join(projectRoot, '.ecss', 'types');

      // Safety guard: only rm if the path resolves within the project root.
      if (isAbsolute(projectRoot) && ghostRoot.startsWith(projectRoot)) {
        rmSync(ghostRoot, { recursive: true, force: true });
      }

      // Nuke per-adapter generated-file directories too — stale entries from
      // a previous build (or from a different active adapter) must not leak
      // into this build. Each module-based adapter owns its own namespace.
      for (const adapter of resolvedOptions.adapters ?? []) {
        if (!adapter.entry) {
          continue;
        }

        const adapterRoot = join(projectRoot, '.ecss', adapter.id);

        if (isAbsolute(projectRoot) && adapterRoot.startsWith(projectRoot)) {
          rmSync(adapterRoot, { recursive: true, force: true });
        }
      }

      const extensions = ['.ecss'];
      const parse = await getParser();

      // Write shared helpers + ambient module declarations into the ghost root.
      mkdirSync(ghostRoot, { recursive: true });
      writeFileSync(
        join(ghostRoot, '_shared.d.ts'),
        generateSharedDts(),
        'utf-8',
      );
      writeFileSync(
        join(ghostRoot, '_ambient.d.ts'),
        generateAmbientDts(resolvedOptions.adapters),
        'utf-8',
      );

      scanAndWriteDts(
        projectRoot,
        projectRoot,
        configDir,
        extensions,
        parse,
        resolvedOptions,
      );
    },

    async resolveId(id, importer) {
      // Bare `import './X.ecss'` redirect for module-based adapters
      // (Svelte/Astro). When the active adapter declares `entry`, the user's
      // import lands on the per-block generated entry (e.g. `index.ts`)
      // inside `.ecss/<adapter.id>/<rel>/<basename>.ecss/`. The generated
      // entry then re-exports `blocks` via `?ecss-base` to read the runtime
      // without bouncing back through this redirect.
      const moduleAdapter = getActiveModuleAdapter(resolvedOptions);

      // Importer-based opt-out for the redirect. The generated `?ecss-base`
      // JS module re-imports peer ECSS files for their runtime side-effects
      // (cross-file `@import` chains) — those imports must NOT be
      // redirected to a per-block `.astro`/`.svelte` entry, otherwise the
      // runtime graph gets tangled with the component graph. Same logic
      // for `?ecss&lang.css` (style-only deps) and our other internal
      // virtual modules.
      const importerIsInternal =
        !!importer &&
        (importer.includes(BASE_QUERY) ||
          importer.includes(CSS_QUERY) ||
          importer.includes(DEBUG_QUERY) ||
          importer.includes(VALIDATE_QUERY));

      if (
        moduleAdapter &&
        !importerIsInternal &&
        id.endsWith('.ecss') &&
        id.indexOf('?') === -1
      ) {
        const resolved = await this.resolve(id, importer, { skipSelf: true });

        if (resolved?.id) {
          const dir = computeAdapterFileDir(
            resolved.id,
            projectRoot,
            moduleAdapter.id,
          );

          if (dir) {
            const target = join(dir, moduleAdapter.entry!);

            // Existence check guards against `.ecss` files that have no
            // blocks (and thus no generated entry): we leave those alone
            // so Vite resolves them as regular ECSS modules (CSS-only
            // side effects still work).
            if (existsSync(target)) {
              return target;
            }
          }
        }
      }

      return resolveIdImpl(id, importer, this.resolve.bind(this), ['.ecss']);
    },

    load(id) {
      if (id.startsWith('\0') && id.endsWith(CSS_QUERY)) {
        const filePath = id.slice(1, -CSS_QUERY.length);
        return cssCache.get(filePath);
      }

      if (id.startsWith('\0') && id.endsWith(DEBUG_QUERY)) {
        const filePath = id.slice(1, -DEBUG_QUERY.length);
        return debugModuleCache.get(filePath) ?? null;
      }

      if (id.startsWith('\0') && id.endsWith(VALIDATE_QUERY)) {
        const filePath = id.slice(1, -VALIDATE_QUERY.length);
        return validateModuleCache.get(filePath) ?? null;
      }

      if (id === RESOLVED_RUNTIME_ID) {
        return `export { createBlock, createBlockWithValidation, ecssLog, ecssWarn, checkParams } from '@ecss/compiler/runtime';`;
      }
    },

    async transform(code, id) {
      const extensions = ['.ecss'];

      // Skip virtual modules (null-byte prefix): they are either our own CSS
      // virtual modules or other plugins' virtual modules and must not be
      // re-processed as ECSS source.
      if (id.startsWith('\0')) {
        return;
      }

      // Split off query suffix: `button.ecss?react` → `button.ecss` + `react`
      const [pathPart, queryPart] = id.split('?', 2);

      if (!extensions.some((extension) => pathPart.endsWith(extension))) {
        return;
      }

      // `?ecss-base` always compiles with no adapter, regardless of the
      // configured `defaultAdapter`. This produces a "raw" ECSS module
      // (only `blocks` + types) used by module-based adapters' generated
      // entry files to import the runtime without triggering the
      // resolveId redirect back onto themselves.
      //
      // Vite injects extra query params during dev (e.g. `?import&t=…`),
      // so we check for `ecss-base` as one of the `&`-separated params
      // rather than expecting it to be the entire `queryPart`.
      const queryParams = queryPart ? queryPart.split('&') : [];
      const isBaseQuery = queryParams.includes(BASE_QUERY_NAME);

      // Determine the active adapter from query or default.
      const adapters = resolvedOptions.adapters;
      const queryAdapter =
        queryPart && !isBaseQuery
          ? adapters?.find((adapter) => queryParams.includes(adapter.id))?.id
          : undefined;
      const activeAdapter = isBaseQuery
        ? null
        : (queryAdapter ?? resolvedOptions.defaultAdapter ?? null);

      const { dependencies, js, map, ok } = await compileAsync(
        pathPart,
        code,
        activeAdapter,
      );

      // Register file-system watches for all ECSS dependencies.
      for (const dep of dependencies) {
        this.addWatchFile(dep);
      }

      updateDepIndex(pathPart, dependencies);

      if (!ok) {
        return { code: js, map };
      }

      // `?ecss-base` consumers (generated SFC entry files) emit the CSS
      // side-effect import themselves once at the entry level. Suppressing
      // it here avoids a duplicate CSS injection per consumer.
      if (isBaseQuery) {
        return { code: js };
      }

      const cssImport = `import '${pathPart}${CSS_QUERY}';\n`;
      return { code: cssImport + js };
    },

    async handleHotUpdate({
      file,
      modules,
      read,
      server,
    }: HmrContext): Promise<ModuleNode[] | void> {
      const extensions = ['.ecss'];

      if (!extensions.some((extension) => file.endsWith(extension))) {
        return;
      }

      const source = await read();
      const affected = [...modules];

      /**
       * Invalidate all Vite virtual modules associated with an ECSS file:
       * the CSS virtual module, the debug module, the validate module, and
       * all adapter-query variants.
       */
      const invalidateEcssModules = (ecssFile: string): void => {
        const cssModuleId = `\0${ecssFile}${CSS_QUERY}`;
        const cssModule = server.moduleGraph.getModuleById(cssModuleId);

        if (cssModule) {
          server.moduleGraph.invalidateModule(cssModule);
          affected.push(cssModule);
        }

        const debugModId = `\0${ecssFile}${DEBUG_QUERY}`;
        const debugModule = server.moduleGraph.getModuleById(debugModId);

        if (debugModule) {
          server.moduleGraph.invalidateModule(debugModule);
          affected.push(debugModule);
        }

        const validateModId = `\0${ecssFile}${VALIDATE_QUERY}`;
        const validateModule = server.moduleGraph.getModuleById(validateModId);

        if (validateModule) {
          server.moduleGraph.invalidateModule(validateModule);
          affected.push(validateModule);
        }

        const adapters = resolvedOptions.adapters;

        if (adapters) {
          for (const adapter of adapters) {
            const variantId = `${ecssFile}?${adapter.id}`;
            const variantModule = server.moduleGraph.getModuleById(variantId);

            if (variantModule) {
              server.moduleGraph.invalidateModule(variantModule);
              affected.push(variantModule);
            }
          }
        }
      };

      // Re-compile the directly-changed file.
      const { ok } = await compileAsync(file, source);
      invalidateEcssModules(file);

      if (!ok) {
        // ws.send already broadcast the error overlay. Invalidate the main
        // module nodes so the next successful save refreshes properly, but
        // return [] — Vite must NOT send { type: 'update' }, which would
        // immediately dismiss the overlay before the user sees it.
        for (const moduleNode of modules) {
          server.moduleGraph.invalidateModule(moduleNode);
        }
        return [];
      }

      // Also re-compile all importers of the changed file (transitively).
      // We do a BFS/DFS via the reverse index so deeply nested dependencies
      // are handled correctly.
      let anyImporterFailed = false;
      const toRecompile = new Set<string>(reverseIndex.get(file) ?? []);

      for (const importer of toRecompile) {
        // Get latest source for the importer from disk and re-compile it.
        // We use readFileSync because at this point Vite hasn't yet re-fetched
        // the file — the reverse-index stores only ECSS files so fs is fine.
        try {
          const { readFileSync } = await import('node:fs');
          const importerSource = readFileSync(importer, 'utf-8');
          const { ok: importerOk } = await compileAsync(
            importer,
            importerSource,
          );

          invalidateEcssModules(importer);

          // Also push the main JS module for the importer so Vite sends an
          // HMR update to the browser (only when compilation succeeded).
          const importerModule = server.moduleGraph.getModuleById(importer);

          if (importerModule) {
            server.moduleGraph.invalidateModule(importerModule);

            if (importerOk) {
              affected.push(importerModule);
            } else {
              anyImporterFailed = true;
            }
          }
        } catch {
          // Swallow read errors; the file may have been deleted.
        }

        // Propagate further up the importer chain.
        const transitiveImporters = reverseIndex.get(importer);

        if (transitiveImporters) {
          for (const transitiveImporter of transitiveImporters) {
            toRecompile.add(transitiveImporter);
          }
        }
      }

      // If any importer failed, suppress HMR updates entirely so the error
      // overlay (sent via ws) is not dismissed by { type: 'update' }.
      if (anyImporterFailed) {
        return [];
      }

      return affected;
    },
  };
}

/**
 * Pure implementation of the `resolveId` hook logic, extracted so it can be
 * unit-tested without constructing a full Vite plugin context.
 *
 * @param id         The module specifier being resolved.
 * @param importer   The file importing this module; needed to resolve relative paths.
 * @param resolve    Vite's `this.resolve()`; may be `undefined` in tests.
 * @param extensions File extensions treated as ECSS sources (defaults to `['.ecss']`).
 */
export async function resolveIdImpl(
  id: string,
  importer: string | undefined,
  resolve: ViteResolve | undefined,
  extensions?: string[],
): Promise<string | undefined> {
  if (id === RUNTIME_MODULE_ID) {
    const result = await resolve?.('@ecss/compiler/runtime', PLUGIN_FILE, {
      skipSelf: true,
    });

    if (result?.id) {
      return result.id;
    }

    try {
      return fileURLToPath(import.meta.resolve('@ecss/compiler/runtime'));
    } catch {
      return RESOLVED_RUNTIME_ID;
    }
  }

  if (id.endsWith(CSS_QUERY)) {
    // Generated `.ecss/<id>/.../` entries emit CSS imports as RELATIVE
    // specifiers (e.g. `'../../../../src/Button.ecss?ecss&lang.css'`).
    // Without resolving them to absolute first, the `\0`-prefixed id we
    // hand back to Vite still contains `..` segments and `load()` fails
    // with "path must be a string ... without null bytes".
    const pathPart = id.slice(0, -CSS_QUERY.length);

    if (resolve && importer) {
      const resolved = await resolve(pathPart, importer, { skipSelf: true });

      if (resolved?.id) {
        return '\0' + resolved.id + CSS_QUERY;
      }
    }

    return '\0' + id;
  }

  // Resolve the virtual debug module import (e.g. `/src/Btn.ecss?ecss-debug`)
  // to an absolute `\0`-prefixed ID so Vite treats it as a virtual module.
  if (id.endsWith(DEBUG_QUERY)) {
    const pathPart = id.slice(0, id.length - DEBUG_QUERY.length);

    if (resolve && importer) {
      const resolved = await resolve(pathPart, importer, { skipSelf: true });

      if (resolved?.id) {
        return '\0' + resolved.id + DEBUG_QUERY;
      }
    }

    return '\0' + id;
  }

  // Resolve the virtual validate module import (e.g. `/src/Btn.ecss?ecss-validate`)
  // to an absolute `\0`-prefixed ID so Vite treats it as a virtual module.
  if (id.endsWith(VALIDATE_QUERY)) {
    const pathPart = id.slice(0, id.length - VALIDATE_QUERY.length);

    if (resolve && importer) {
      const resolved = await resolve(pathPart, importer, { skipSelf: true });

      if (resolved?.id) {
        return '\0' + resolved.id + VALIDATE_QUERY;
      }
    }

    return '\0' + id;
  }

  // Resolve `*.ecss?<adapterId>` imports to an absolute path + query.
  // Vite needs an absolute resolved id; a relative path would fail to load.
  const exts = extensions ?? ['.ecss'];
  const queryIndex = id.indexOf('?');

  if (queryIndex > 0) {
    const pathPart = id.slice(0, queryIndex);
    const queryPart = id.slice(queryIndex);

    if (exts.some((extension) => pathPart.endsWith(extension))) {
      if (resolve && importer) {
        const resolved = await resolve(pathPart, importer, {
          skipSelf: true,
        });

        if (resolved?.id) {
          return resolved.id + queryPart;
        }
      }

      return id;
    }
  }
}

/**
 * Returns a project-root-relative URL for `filePath`, suitable for use
 * in the per-block `@debug` walker's `//# sourceURL` and source-map
 * `sources[0]` fields.
 *
 * The path is prefixed with a leading `/` so the browser resolves it
 * as origin-relative (e.g. `http://localhost:5173/src/Btn.ecss`)
 * rather than relative to the script URL itself. Without the leading
 * slash, DevTools resolves the source-map's `sources[0]` against the
 * script URL — both of which would be `src/Btn.ecss` — and the result
 * gets doubled to `src/src/Btn.ecss` in the Sources panel.
 *
 * Goals:
 *   - never leak absolute developer paths into the published bundle;
 *   - produce a URL DevTools can both *display* and *resolve to a real
 *     file* via Vite's middleware (origin-relative paths are how Vite
 *     itself addresses source files in dev);
 *   - stay stable across host OSes (POSIX-only separators in the URL).
 *
 * Falls back to the original path when:
 *   - it is not absolute (we cannot reliably re-anchor it — leave it
 *     alone);
 *   - it sits *outside* the project root (`relative()` would emit a
 *     `..`-heavy path that still leaks directory layout — better to
 *     keep the absolute path so at least the position is unambiguous).
 */
export function toDisplayPath(filePath: string, root: string): string {
  if (!isAbsolute(filePath)) {
    return filePath;
  }

  const rel = relative(root, filePath);

  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return filePath;
  }

  // Normalise to POSIX separators so the URL looks the same regardless
  // of the host OS (matters because the value ends up in published JS).
  const posix = sep === '/' ? rel : rel.split(sep).join('/');
  return `/${posix}`;
}
