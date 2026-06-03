import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// ─── Internal ─────────────────────────────────────────────────────────────────

let cachedMajor: number | null = null;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Reads the major version of Svelte installed in the project.
 *
 * Uses `require.resolve` from `projectRoot` to find
 * `svelte/package.json`, then parses the `version` field.
 *
 * Results are cached after the first call. Falls back to 5
 * with a console warning if Svelte cannot be resolved.
 */
export function readSvelteMajor(projectRoot: string): number {
  if (cachedMajor !== null) {
    return cachedMajor;
  }

  try {
    const require = createRequire(projectRoot + '/package.json');
    const pkgPath = require.resolve('svelte/package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    const major = parseInt(pkg.version, 10);

    if (Number.isNaN(major)) {
      throw new Error(`Cannot parse Svelte version: ${pkg.version}`);
    }

    cachedMajor = major;
    return major;
  } catch {
    console.warn(
      '[@ecss/svelte-adapter] Could not resolve Svelte version. Defaulting to 5.',
    );
    cachedMajor = 5;
    return 5;
  }
}

/** Reset cache — used in tests. */
export function resetSvelteMajorCache(): void {
  cachedMajor = null;
}
