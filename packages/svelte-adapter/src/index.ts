import type { EcssAdapter } from '@ecss/compiler';

import { generateSvelteModule } from './generator';
import { readSvelteMajor } from './version';

export type { EcssAdapter } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for the Svelte adapter factory. */
export interface SvelteAdapterOptions {
  /**
   * Component name prefix. First char must be `[A-Z]`, rest `[a-zA-Z0-9_]`.
   * @default 'E'
   */
  componentNamePrefix?: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

const PREFIX_RE = /^[A-Z][a-zA-Z0-9_]*$/;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Creates an ECSS adapter for Svelte (4 and 5).
 *
 * Generates Svelte functional components from ECSS blocks. Unlike the React
 * and Vue adapters (which inline JS component functions into the `.ecss`
 * module), this adapter is *module-based* — it emits physical `.svelte`
 * SFC files into `<projectRoot>/.ecss/svelte/<rel>/<basename>.ecss/`, and
 * the vite-plugin redirects bare `import './X.ecss'` imports to the
 * generated `index.ts`. The user-facing API is identical to React/Vue:
 *
 * ```svelte
 * <script>
 *   import { EButton } from './Button.ecss';
 * </script>
 * <EButton params={{ variant: 'primary' }}>Click</EButton>
 * <EButton.Icon />
 * ```
 *
 * Detects the installed Svelte major version (5 vs 4) via
 * `readSvelteMajor` and branches the generator accordingly: Svelte 5
 * uses runes (`$props`, `$derived`) + the `generics="..."` script
 * attribute; Svelte 4 uses `export let` + `$:` reactive declarations
 * + `$$Generic` for the polymorphic `as` typing.
 */
export function svelteAdapter(opts: SvelteAdapterOptions = {}): EcssAdapter {
  const prefix = opts.componentNamePrefix ?? 'E';

  if (!PREFIX_RE.test(prefix)) {
    throw new Error(
      `@ecss/svelte-adapter: invalid componentNamePrefix "${prefix}". ` +
        `Must match /^[A-Z][a-zA-Z0-9_]*$/.`,
    );
  }

  const svelteMajor = readSvelteMajor(process.cwd());

  return {
    // Static marker telling the vite-plugin: "redirect bare `.ecss` imports
    // to the absolute path of './index.ts' inside the per-block adapter
    // directory". See `EcssAdapter.entry` for the full convention.
    entry: './index.ts',
    generate(input) {
      return generateSvelteModule(input, { prefix, svelteMajor });
    },
    id: 'svelte',
  };
}
