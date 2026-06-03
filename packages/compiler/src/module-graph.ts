/**
 * Module dependency graph builder for ECSS imports.
 *
 * Starting from an entry file, the graph builder:
 *   1. Loads and parses the file.
 *   2. Collects all `@import` declarations (from the AST).
 *   3. Applies path aliases and resolves specifiers to absolute paths.
 *   4. Injects `globalImports` as synthetic namespace imports into every file
 *      (except into the global files themselves, to prevent cycles).
 *   5. Recursively processes each dependency.
 *   6. Detects cycles via a grey/black DFS colouring scheme.
 *   7. Returns nodes in **topological order** (dependencies first).
 *
 * `.css` files appearing in import sources are recorded in
 * `ModuleNode.cssImports` but are not loaded — they are emitted verbatim in
 * the generated CSS.
 */

import type { EcssConfig } from './config';
import type { ModuleHost } from './module-host';
import { ModuleLoader } from './module-loader';
import { resolveEcssSpecifier, resolveGlobalImport } from './module-resolver';
import type { ImportDecl, EcssStylesheet } from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ModuleGraph {
  /** Fast lookup by absolute path. */
  byPath: Map<string, ModuleNode>;
  /** Topologically ordered list — dependencies appear before their dependants. */
  order: ModuleNode[];
}

export interface ModuleNode {
  /** Absolute path of this module. */
  absPath: string;
  /** Parsed AST (import declarations are already extracted by the parser). */
  ast: EcssStylesheet;
  /**
   * Absolute paths of `.css` files referenced from this module (either via
   * ECSS `@import * from './x.css'` or injected through `globalImports`).
   * These are not in the module graph but must be emitted as CSS `@import`.
   */
  cssImports: string[];
  /**
   * All `@import` declarations, including synthetically-injected
   * `globalImports`.  Each entry has a resolved `absPath` attached.
   */
  imports: ResolvedImport[];
  /** Raw source text of the file. */
  source: string;
}

/** An import declaration together with the resolved absolute path of the target. */
export interface ResolvedImport {
  /** Absolute path of the imported file (always `.ecss`). */
  absPath: string;
  decl: ImportDecl;
  /**
   * Specifier as it should appear in the generated JS `import '...'` side-effect
   * statement.  For explicit ECSS imports this equals the raw source string; for
   * injected globalImports it is the relative-from-entry form.
   */
  jsSpecifier: string;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Build the complete module dependency graph starting from `entryPath`.
 *
 * @param entryPath   Absolute path to the entry `.ecss` file.
 * @param config      Project-level ECSS config (provides `aliases`, `globalImports`).
 * @param configDir   Absolute path to the directory that contains the config file.
 * @param host        File-system host used for reading source files.
 * @param parseFn     Optional pre-loaded parser. When provided it is used instead
 *                    of the synchronous `require('@ecss/parser')` call, which is
 *                    necessary in Node.js ESM contexts (e.g. the Vite plugin).
 */
export function buildModuleGraph(
  entryPath: string,
  config: EcssConfig,
  configDir: string,
  host: ModuleHost,
  parseFn?: (src: string) => EcssStylesheet,
): ModuleGraph {
  const loader = new ModuleLoader(host, parseFn);

  // Resolve globalImports to absolute paths once.
  const globalEcssImports: string[] = [];
  const globalCssImports: string[] = [];

  for (const specifier of config.globalImports ?? []) {
    const absolutePath = resolveGlobalImport(specifier, configDir);

    if (absolutePath.endsWith('.css')) {
      globalCssImports.push(absolutePath);
    } else {
      globalEcssImports.push(absolutePath);
    }
  }

  // DFS state: 'grey' = currently on the stack, 'black' = fully processed.
  const colour = new Map<string, 'grey' | 'black'>();
  const order: ModuleNode[] = [];
  const byPath = new Map<string, ModuleNode>();

  function visit(absPath: string, stack: string[]): void {
    if (colour.get(absPath) === 'black') {
      return;
    }

    if (colour.get(absPath) === 'grey') {
      const cycle = [...stack, absPath].join(' → ');
      throw new Error(`Cyclic ECSS module import: ${cycle}`);
    }

    colour.set(absPath, 'grey');
    stack.push(absPath);

    const { source, ast } = loader.load(absPath);
    const imports: ResolvedImport[] = [];
    const cssImports: string[] = [...globalCssImports];

    // Collect explicit @import declarations from the AST.
    for (const rule of ast.rules) {
      if (rule.kind !== 'import') {
        continue;
      }

      const decl = rule.importDecl;
      const resolved = resolveEcssSpecifier(
        decl.source,
        absPath,
        config,
        configDir,
        (path) => host.exists(path),
      );

      if (resolved.endsWith('.css')) {
        cssImports.push(resolved);
      } else {
        imports.push({
          decl,
          absPath: resolved,
          jsSpecifier: decl.source,
        });
      }
    }

    // Inject globalImports as synthetic namespace imports for every file
    // that is NOT itself a global import (to avoid a file importing itself).
    for (const globalAbsolutePath of globalEcssImports) {
      if (globalAbsolutePath === absPath) {
        continue;
      } // skip self-injection

      const syntheticDecl: ImportDecl = {
        kind: 'namespace',
        specifiers: [],
        source: globalAbsolutePath, // store abs path; js-emitter will relativize
        span: { line: 0, column: 0, endLine: 0, endColumn: 0 },
      };

      imports.push({
        decl: syntheticDecl,
        absPath: globalAbsolutePath,
        jsSpecifier: globalAbsolutePath, // js-emitter converts to relative
      });
    }

    // Recurse into all ECSS dependencies.
    for (const imported of imports) {
      visit(imported.absPath, stack);
    }

    stack.pop();
    colour.set(absPath, 'black');

    const node: ModuleNode = { absPath, source, ast, imports, cssImports };

    order.push(node);
    byPath.set(absPath, node);
  }

  visit(entryPath, []);

  return { order, byPath };
}
