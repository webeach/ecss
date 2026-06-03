import type { EcssAdapter } from '@ecss/compiler';

import { generateAstroModule } from './generator';

export type { EcssAdapter } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for the Astro adapter factory. */
export interface AstroAdapterOptions {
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
 * Creates an ECSS adapter for Astro.
 *
 * Generates Astro components (`.astro` SFCs) from ECSS blocks. Like the
 * Svelte adapter (and unlike React/Vue), this adapter is *module-based* —
 * it emits physical `.astro` files into
 * `<projectRoot>/.ecss/astro/<rel>/<basename>.ecss/`, and the vite-plugin
 * redirects bare `import './X.ecss'` imports to the generated `index.ts`.
 *
 * The user-facing API matches every other adapter:
 *
 * ```astro
 * ---
 * import { EButton } from './Button.ecss';
 * ---
 * <EButton as="button" params={{ variant: 'primary' }}>
 *   Click
 *   <EButton.Icon />
 * </EButton>
 * ```
 *
 * Astro components are server-rendered (zero client JS by default) so the
 * computed `r.class` / `r.cssVariables` / `r.dataAttributes` are inlined
 * into the HTML at build time — perfect for static pages and SSR.
 */
export function astroAdapter(opts: AstroAdapterOptions = {}): EcssAdapter {
  const prefix = opts.componentNamePrefix ?? 'E';

  if (!PREFIX_RE.test(prefix)) {
    throw new Error(
      `@ecss/astro-adapter: invalid componentNamePrefix "${prefix}". ` +
        `Must match /^[A-Z][a-zA-Z0-9_]*$/.`,
    );
  }

  return {
    // Static marker telling the vite-plugin: "redirect bare `.ecss` imports
    // to the absolute path of './index.astro' inside the per-block adapter
    // directory".
    //
    // It's an `.astro` file (not a plain `.ts`) because Astro's CSS
    // collector only walks `.astro` modules when discovering which
    // stylesheets to inject into a server-rendered page; transitive CSS
    // imports through a `.ts` barrel are silently dropped in dev mode.
    // Making the redirect target itself a `.astro` file ensures
    // `<EButton>` usages from the user's page chain through the CSS-aware
    // pipeline. See `EcssAdapter.entry` for the full convention.
    entry: './index.astro',
    generate(input) {
      return generateAstroModule(input, { prefix });
    },
    id: 'astro',
  };
}
