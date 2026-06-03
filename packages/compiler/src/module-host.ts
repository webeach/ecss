/**
 * Abstraction over the file system used by the module loader and graph builder.
 *
 * Providing a custom `ModuleHost` makes the multi-file pipeline testable
 * without touching real disk files and lets build tools (e.g. Vite) supply
 * in-memory transformed content.
 */

import { existsSync, readFileSync } from 'node:fs';

// ─── Types ───────────────────────────────────────────────────────────────────

/** File-system abstraction used by the module loader. */
export interface ModuleHost {
  /**
   * Synchronously read the contents of a file at the given absolute path.
   * Throws if the file does not exist or cannot be read.
   */
  readFile(absPath: string): string;
  /**
   * Returns `true` when the path refers to an existing, readable file.
   * Used by the module resolver to apply JS-style extension inference
   * (`./foo` → `./foo.ecss` → `./foo/index.ecss`).
   */
  exists(absPath: string): boolean;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Default `ModuleHost` that reads directly from the Node.js file system. */
export const nodeModuleHost: ModuleHost = {
  readFile(absPath: string): string {
    return readFileSync(absPath, 'utf-8');
  },
  exists(absPath: string): boolean {
    return existsSync(absPath);
  },
};
