import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// ─── Internal ─────────────────────────────────────────────────────────────────

let cachedMajor: number | null = null;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Reads the major version of React installed in the project.
 *
 * Uses `require.resolve` from `projectRoot` to find
 * `react/package.json`, then parses the `version` field.
 *
 * Results are cached after the first call. Falls back to 19
 * with a console warning if React cannot be resolved.
 */
export function readReactMajor(projectRoot: string): number {
  if (cachedMajor !== null) {
    return cachedMajor;
  }

  try {
    const require = createRequire(projectRoot + '/package.json');
    const pkgPath = require.resolve('react/package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    const major = parseInt(pkg.version, 10);

    if (Number.isNaN(major)) {
      throw new Error(`Cannot parse React version: ${pkg.version}`);
    }

    cachedMajor = major;
    return major;
  } catch {
    console.warn(
      '[@ecss/react-adapter] Could not resolve React version. Defaulting to 19.',
    );
    cachedMajor = 19;
    return 19;
  }
}

/** Reset cache — used in tests. */
export function resetReactMajorCache(): void {
  cachedMajor = null;
}
