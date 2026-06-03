import type { EcssConfig } from './config';

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const CACHE_FILE = join('.ecss', 'config.json');

/** Subset of EcssConfig persisted for tools that cannot execute TypeScript. */
export interface EcssConfigCache {
  aliases?: Record<string, string>;
  globalImports?: string[];
}

/**
 * Writes the config fields relevant for non-build tools (VS Code extension,
 * future LSPs) into `<projectRoot>/.ecss/config.json`.
 *
 * Called by build plugins (vite-plugin, rspack-plugin, …) after resolving
 * the full config so that the extension always has an up-to-date snapshot.
 */
export function writeConfigCache(
  projectRoot: string,
  config: EcssConfig,
): void {
  const cache: EcssConfigCache = {};
  if (config.aliases) {
    cache.aliases = config.aliases;
  }
  if (config.globalImports) {
    cache.globalImports = config.globalImports;
  }

  const filePath = join(projectRoot, CACHE_FILE);
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(filePath, JSON.stringify(cache, null, 2), 'utf-8');
}

/**
 * Reads the cached config snapshot from `<projectRoot>/.ecss/config.json`.
 * Returns `null` when the file does not exist (build hasn't run yet).
 */
export function readConfigCache(projectRoot: string): EcssConfigCache | null {
  const filePath = join(projectRoot, CACHE_FILE);
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    const raw = readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as EcssConfigCache;
  } catch {
    return null;
  }
}
