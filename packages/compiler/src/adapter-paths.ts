import { basename, posix, relative, sep } from 'node:path';

/**
 * Computes the relative ES-module specifier from a file inside the
 * adapter's per-block output directory back to the source `.ecss` file.
 *
 * Module-based adapters (Svelte / Astro / Solid) emit files into
 * `<projectRoot>/.ecss/<adapter>/<relSrcDir>/<base>.ecss/`. From there, a
 * generated `.svelte` / `.astro` / `.tsx` needs to `import … from
 * '<rel>/<base>.ecss?ecss-base'` (and similar) without triggering the
 * vite-plugin's `resolveId` redirect back onto itself.
 *
 * The result is always POSIX-formatted (forward slashes) and always
 * prefixed with `./` or `../` — Node's `path.relative` strips the leading
 * `./` for sibling paths, but a bare specifier in an ES import gets
 * parsed as a package id, not a relative path.
 *
 * In standalone mode (no `projectRoot` — unit tests, non-Vite tooling)
 * returns a syntactic placeholder `./<basename>` that won't actually be
 * loaded.
 */
export function computeSourceSpecifier(
  ecssFilePath: string,
  projectRoot: string | undefined,
  adapterDirName: string,
): string {
  if (!projectRoot) {
    // Standalone mode: the consuming tool won't actually load this path —
    // it's just there so the emitted import statement parses.
    return `./${basename(ecssFilePath)}`;
  }

  // Single host-OS call to normalize across platforms — `relative` here
  // returns native separators on Windows, so we POSIX-ify once and then
  // do all subsequent math through `path.posix.*`.
  const sourceRel = relative(projectRoot, ecssFilePath).split(sep).join('/');
  const generatedDir = posix.join('.ecss', adapterDirName, sourceRel);
  const rel = posix.relative(generatedDir, sourceRel);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

/**
 * Computes the relative specifier from a ghost `.d.ts` file (under
 * `<projectRoot>/.ecss/types/<srcRel>.d.ts`) back to an adapter-generated
 * file (under `<projectRoot>/.ecss/<adapter>/<srcRel>/<fileName>`).
 *
 * Module-based adapters (Svelte primarily) use this so the DTS can
 * re-export a component value via `typeof import('<rel>/EButton.svelte').default`
 * — that's the only way to make svelte-check pick up the `.svelte`
 * file's own `<script generics="…">`-based typing through the
 * `?.ecss` barrel. A plain `Component<P>` in the DTS loses the generic
 * during svelte-check's template prop-check step.
 *
 * Returns a POSIX-formatted path with a `./` or `../` prefix so the
 * `import('…')` argument parses as a relative module specifier.
 */
export function computeDtsAdapterRef(
  ecssFilePath: string,
  projectRoot: string | undefined,
  adapterDirName: string,
  fileName: string,
): string {
  if (!projectRoot) {
    // Standalone mode: same placeholder convention as
    // `computeSourceSpecifier` — the consuming tool won't actually load
    // the path.
    return `./${fileName}`;
  }

  const sourceRel = relative(projectRoot, ecssFilePath).split(sep).join('/');
  // DTS folder is `.ecss/types/<dirname(srcRel)>/` — note the
  // `dirname`: the .d.ts itself lives next to its sibling files, not
  // inside a per-block subfolder (unlike the adapter output).
  const dtsDir = posix.join('.ecss/types', posix.dirname(sourceRel));
  // Adapter output is `.ecss/<adapter>/<srcRel>/<fileName>` —
  // `srcRel` here IS used as a folder name (Button.ecss/EButton.svelte).
  const adapterFile = posix.join('.ecss', adapterDirName, sourceRel, fileName);
  const rel = posix.relative(dtsDir, adapterFile);
  return rel.startsWith('.') ? rel : `./${rel}`;
}
