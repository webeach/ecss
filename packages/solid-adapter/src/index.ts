import type { EcssAdapter } from '@ecss/compiler';

import { generateSolidModule } from './generator';

export type { EcssAdapter } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for the Solid adapter factory. */
export interface SolidAdapterOptions {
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
 * Creates an ECSS adapter for SolidJS.
 *
 * Generates Solid components (`.jsx` files) from ECSS blocks. Like the
 * Svelte / Astro adapters (and unlike React / Vue inline adapters), this
 * adapter is *module-based*: it emits physical `.jsx` files into
 * `<projectRoot>/.ecss/solid/<rel>/<basename>.ecss/`, and the vite-plugin
 * redirects bare `import './X.ecss'` imports to the generated `index.js`.
 *
 * The user-facing API matches every other adapter:
 *
 * ```tsx
 * import { EButton } from './Button.ecss';
 *
 * <EButton as="button" params={{ variant: 'primary' }}>
 *   Click
 *   <EButton.Icon />
 * </EButton>
 * ```
 *
 * Why module-based for Solid?  Solid components are JS functions returning
 * JSX, but JSX compilation runs through `vite-plugin-solid` which only
 * processes `.tsx`/`.jsx` files. Inlining JSX into our `.ecss`-compiled JS
 * output (the React-adapter pattern) would never get transformed.
 * Emitting real `.jsx` files lets Solid's normal toolchain handle them.
 *
 * The generated files carry no TypeScript — components are `.jsx` and the
 * barrel is `index.js`. All consumer-facing types live in the ghost
 * `.ecss.d.ts`, so the runtime output stays plain JS and works the same
 * whether the consuming project is JS or TS.
 *
 * Requires Solid `>=1.8.0` (uses `splitProps`, `createMemo`, `Dynamic`).
 */
export function solidAdapter(opts: SolidAdapterOptions = {}): EcssAdapter {
  const prefix = opts.componentNamePrefix ?? 'E';

  if (!PREFIX_RE.test(prefix)) {
    throw new Error(
      `@ecss/solid-adapter: invalid componentNamePrefix "${prefix}". ` +
        `Must match /^[A-Z][a-zA-Z0-9_]*$/.`,
    );
  }

  return {
    // Static marker telling the vite-plugin: "redirect bare `.ecss` imports
    // to the absolute path of './index.js' inside the per-block adapter
    // directory". See `EcssAdapter.entry` for the full convention.
    entry: './index.js',
    generate(input) {
      return generateSolidModule(input, { prefix });
    },
    id: 'solid',
  };
}
