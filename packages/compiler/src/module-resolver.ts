/**
 * Module specifier resolution for ECSS imports and native CSS `@import`.
 *
 * Applies path aliases from `EcssConfig.aliases` and resolves relative paths
 * against the importing file's directory (or against the config directory for
 * `globalImports`).
 */

import type { EcssConfig } from './config';

import {
  dirname,
  isAbsolute,
  join,
  normalize,
  posix,
  resolve,
} from 'node:path';

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Try to match `specifier` against each alias pattern. Returns the resolved
 * absolute path when a match is found, or `null` otherwise.
 *
 * Patterns are matched in iteration order of the `aliases` object.
 * Supported forms:
 *   - Exact match: `'#utils'` → `'./src/utils'`
 *   - Wildcard suffix: `'#/*'` → `'./src/*'`
 */
function applyAliases(
  specifier: string,
  aliases: Record<string, string> | undefined,
  configDir: string,
): string | null {
  if (!aliases) {
    return null;
  }

  for (const [pattern, target] of Object.entries(aliases)) {
    const resolved = matchAlias(pattern, target, specifier, configDir);

    if (resolved !== null) {
      return resolved;
    }
  }

  return null;
}

/**
 * Produce a relative path from directory `fromDir` to absolute path `to`.
 * Always uses forward slashes and starts with `./` or `../`.
 */
function makeRelative(fromDir: string, to: string): string {
  const result = posix.relative(
    fromDir.replace(/\\/g, '/'),
    to.replace(/\\/g, '/'),
  );

  return result.startsWith('.') ? result : './' + result;
}

/**
 * Match a single alias entry against `specifier`. Returns the resolved path on
 * match, or `null` when the pattern does not apply.
 *
 * Wildcard patterns (`prefix/*`) require `specifier` to start with
 * `prefix/`; the rest is appended to the target (with its own trailing
 * `/*` stripped, if any). Non-wildcard patterns must match exactly.
 */
function matchAlias(
  pattern: string,
  target: string,
  specifier: string,
  configDir: string,
): string | null {
  if (pattern.endsWith('/*')) {
    const prefix = pattern.slice(0, -2);

    if (!specifier.startsWith(prefix + '/')) {
      return null;
    }

    const rest = specifier.slice(prefix.length + 1);
    const targetBase = target.endsWith('/*') ? target.slice(0, -2) : target;

    return isAbsolute(targetBase)
      ? join(targetBase, rest)
      : resolve(configDir, targetBase, rest);
  }

  if (pattern !== specifier) {
    return null;
  }

  return isAbsolute(target) ? normalize(target) : resolve(configDir, target);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Apply aliases to a native CSS `@import` url.
 *
 * Returns the rewritten url string (still relative or absolute as
 * appropriate), or the original `url` if no alias matched.
 *
 * Used by the CSS emitter to rewrite native `@import` paths in the generated
 * output.
 */
export function applyCssAliases(
  url: string,
  fromFile: string,
  config: EcssConfig,
  configDir: string,
): string {
  if (!config.aliases) {
    return url;
  }

  const aliased = applyAliases(url, config.aliases, configDir);

  if (aliased === null) {
    return url;
  }

  // Return a path relative to the importing file's directory, since CSS
  // @import expects relative or absolute URLs, not absolute file paths.
  const fromDirectory = dirname(fromFile);

  return makeRelative(fromDirectory, aliased);
}

/**
 * Resolve an ECSS module specifier with **JS-style module resolution**:
 *
 *   1. Apply aliases + relative/absolute resolution (same as
 *      {@link resolveSpecifier}).
 *   2. If the result already ends with `.ecss` or `.css`, return it as-is.
 *   3. Otherwise probe the file system (via `fileExists`):
 *      a. `<base>.ecss`           — exact file wins over directory.
 *      b. `<base>/index.ecss`     — directory index fallback.
 *   4. Return the first candidate that exists, or `<base>.ecss` when neither
 *      is found (so the caller gets a deterministic "file not found" error
 *      rather than a confusing path without an extension).
 *
 * @param specifier   The raw specifier as written in the ECSS source.
 * @param fromFile    Absolute path of the importing file.
 * @param config      Current project config.
 * @param configDir   Absolute path of the config file directory.
 * @param fileExists  Predicate that returns `true` when a path refers to an
 *                    existing, readable file. Provided by the caller's
 *                    `ModuleHost.exists`.
 */
export function resolveEcssSpecifier(
  specifier: string,
  fromFile: string,
  config: EcssConfig,
  configDir: string,
  fileExists: (absPath: string) => boolean,
): string {
  const basePath = resolveSpecifier(specifier, fromFile, config, configDir);

  // Already has a recognised extension — no probing needed.
  if (basePath.endsWith('.ecss') || basePath.endsWith('.css')) {
    return basePath;
  }

  // 1. <base>.ecss — file beats directory.
  const withExt = basePath + '.ecss';

  if (fileExists(withExt)) {
    return withExt;
  }

  // 2. <base>/index.ecss — directory index.
  const withIndex = basePath + '/index.ecss';

  if (fileExists(withIndex)) {
    return withIndex;
  }

  // Nothing found; fall back to <base>.ecss so the caller gets an error
  // that points at a concrete, deterministic path.
  return withExt;
}

/**
 * Resolve a specifier that originates from `globalImports` config.
 * These are resolved relative to `configDir` (not relative to any source file).
 */
export function resolveGlobalImport(
  specifier: string,
  configDir: string,
): string {
  if (isAbsolute(specifier)) {
    return normalize(specifier);
  }

  return resolve(configDir, specifier);
}

/**
 * Resolve an ECSS or CSS module specifier to an absolute file path.
 *
 * Resolution order:
 *   1. Alias match in `config.aliases` — wildcard (`prefix/*`) and exact patterns.
 *      Matched paths are resolved relative to `configDir`.
 *   2. Relative specifier (`./` or `../`) — resolved from `dirname(fromFile)`.
 *   3. Absolute specifier — returned as-is after `normalize`.
 *
 * This function performs **no** file-system probing.  Use
 * {@link resolveEcssSpecifier} when you need JS-style extension / index
 * inference (i.e. bare specifiers without an explicit `.ecss` extension).
 *
 * @param specifier   The raw specifier as written in the ECSS/CSS source.
 * @param fromFile    Absolute path of the importing file.
 * @param config      Current project config (provides `aliases`).
 * @param configDir   Absolute path of the directory that contains the config
 *                    file. Used to resolve aliased and absolute specifiers.
 */
export function resolveSpecifier(
  specifier: string,
  fromFile: string,
  config: EcssConfig,
  configDir: string,
): string {
  const aliased = applyAliases(specifier, config.aliases, configDir);
  const effectivePath = aliased !== null ? aliased : specifier;

  if (isAbsolute(effectivePath)) {
    return normalize(effectivePath);
  }

  // Relative to the importing file's directory.
  return resolve(dirname(fromFile), effectivePath);
}
