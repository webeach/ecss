import type { EcssAdapter } from '@ecss/compiler';

import { generateVueModule } from './generator';

export type { EcssAdapter } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for the Vue adapter factory. */
export interface VueAdapterOptions {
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
 * Creates an ECSS adapter for Vue 3.
 *
 * Generates Vue functional components from ECSS blocks, with support for
 * sub-components (`@element`) and a configurable component prefix. The
 * rendered tag is controlled via the `as` prop and defaults to `'div'`.
 */
export function vueAdapter(opts: VueAdapterOptions = {}): EcssAdapter {
  const prefix = opts.componentNamePrefix ?? 'E';

  if (!PREFIX_RE.test(prefix)) {
    throw new Error(
      `@ecss/vue-adapter: invalid componentNamePrefix "${prefix}". ` +
        `Must match /^[A-Z][a-zA-Z0-9_]*$/.`,
    );
  }

  return {
    generate(input) {
      return generateVueModule(input, { prefix });
    },
    id: 'vue',
  };
}
