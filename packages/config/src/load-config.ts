import { ecssConfigBrand } from './config';
import type { EcssConfig } from './config';

import { existsSync } from 'node:fs';
import { join } from 'node:path';

const CONFIG_CANDIDATES = [
  'ecss.config.ts',
  'ecss.config.js',
  'ecss.config.mts',
  'ecss.config.mjs',
  'ecss.config.cts',
  'ecss.config.cjs',
] as const;

function findConfigFile(projectRoot: string): string | null {
  for (const candidate of CONFIG_CANDIDATES) {
    const filePath = join(projectRoot, candidate);
    if (existsSync(filePath)) {
      return filePath;
    }
  }
  return null;
}

type EsmModule = { default?: unknown };

function resolveExport<TEnv>(raw: unknown, env: TEnv | undefined): EcssConfig {
  if (raw == null || !(ecssConfigBrand in Object(raw))) {
    throw new Error(
      "ecss.config.* must use defineConfig() from '@ecss/config'",
    );
  }
  if (typeof raw === 'function') {
    return (raw as (env: TEnv | undefined) => EcssConfig)(env);
  }
  return raw as EcssConfig;
}

/**
 * Reads and parses an `ecss.config.{ts,js,...}` file from the given project
 * root. Returns an empty object when no config file is found.
 *
 * The exported value must be produced by `defineConfig()`; otherwise an error
 * is thrown. Supports both object and functional forms.
 *
 * The generic `TEnv` is intentionally unconstrained — callers pass whatever
 * env object their build tool provides (e.g. Vite's `ConfigEnv`).
 *
 * @param projectRoot Absolute path to the directory containing the config file.
 * @param env         Build environment forwarded to functional configs.
 */
export async function loadConfig<TEnv = unknown>(
  projectRoot: string,
  env?: TEnv,
): Promise<EcssConfig> {
  const filePath = findConfigFile(projectRoot);
  if (!filePath) {
    return {};
  }

  const { createJiti } = await import('jiti');
  const jiti = createJiti(filePath, { moduleCache: false });
  const mod = await jiti.import(filePath);
  const raw = (mod as EsmModule).default ?? mod;
  return resolveExport(raw, env);
}
