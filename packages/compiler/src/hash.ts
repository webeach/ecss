import { createHash } from 'node:crypto';

/**
 * Computes a deterministic SHA-256 hash for a given file + state-def pair.
 *
 * The hash is used in the generated CSS class name (via {@link generateClassName})
 * and in the `data-e-<hash>-*` attribute names so that they stay in sync.
 *
 * @param filePath     Absolute or project-relative path to the `.ecss` source file.
 * @param blockName Identifier of the state-def (e.g. `"Button"` or `"Button.Icon"`).
 * @returns Full hex SHA-256 digest string (64 chars).
 */
export function computeHash(filePath: string, blockName: string): string {
  return createHash('sha256').update(`${filePath}:${blockName}`).digest('hex');
}

/**
 * Generates a CSS class name from a state-def name and its SHA-256 hash.
 *
 * @param name    State-def identifier (e.g. `"Button"` or `"Icon"`).
 * @param hash    Full SHA-256 hex digest produced by {@link computeHash}.
 * @param minify  When `true`, emits `_<hash:6>` (no human-readable name).
 *                When `false` (default), emits `<name>-<hash:6>`.
 * @returns Generated CSS class name.
 */
export function generateClassName(
  name: string,
  hash: string,
  minify?: boolean,
): string {
  const shortHash = hash.slice(0, 6);

  if (minify) {
    return `_${shortHash}`;
  }

  return `${name}-${shortHash}`;
}
