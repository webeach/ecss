import type { EcssAdapter } from '@ecss/compiler';

import { generateDomModule } from './generator';

export type { EcssAdapter } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for the DOM adapter factory. */
export interface DomAdapterOptions {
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
 * Creates an ECSS adapter for the vanilla DOM API.
 *
 * Generates JS class definitions wrapping ECSS blocks via {@link EcssBlock}
 * / {@link EcssElement} (from `@ecss/dom-adapter/runtime`). The user gets
 * a chainable, framework-free API:
 *
 * ```ts
 * import { EButton } from './Button.ecss';
 *
 * const btn = new EButton({
 *   as: 'button',
 *   params: { variant: 'primary' },
 *   content: 'Click',
 * });
 * btn.events({ onclick: () => console.log('clicked') });
 * btn.appendTo(document.body);
 * ```
 *
 * **Inline adapter** (like React / Vue): emits classes directly into the
 * compiled `.ecss` module's body — no on-disk SFC files. Standard Vite
 * virtual `?ecss&lang.css` pipeline handles CSS injection.
 */
export function domAdapter(opts: DomAdapterOptions = {}): EcssAdapter {
  const prefix = opts.componentNamePrefix ?? 'E';

  if (!PREFIX_RE.test(prefix)) {
    throw new Error(
      `@ecss/dom-adapter: invalid componentNamePrefix "${prefix}". ` +
        `Must match /^[A-Z][a-zA-Z0-9_]*$/.`,
    );
  }

  return {
    generate(input) {
      return generateDomModule(input, { prefix });
    },
    id: 'dom',
  };
}
