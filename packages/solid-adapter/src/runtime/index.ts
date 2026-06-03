import type { BlockResult } from '@ecss/compiler/runtime';
import { createMemo, mergeProps, splitProps } from 'solid-js';

// ─── Types ───────────────────────────────────────────────────────────────────

/** A compiled ECSS block / element factory (`blocks.X` or `blocks.X.Y`). */
type EcssBlockFn = (params?: Record<string, unknown>) => BlockResult;

/** Shape of the props an ECSS Solid component receives. */
interface EcssComponentProps {
  /** HTML tag to render as. */
  as?: string;
  /** Default slot. */
  children?: unknown;
  /** Consumer-provided extra class. */
  class?: string;
  /** ECSS block params (forwarded to the block factory). */
  params?: Record<string, unknown>;
  /**
   * Consumer-provided extra style. Solid allows both a `JSX.CSSProperties`
   * object and a raw CSS string — both are merged on top of the ECSS CSS
   * variables (object → object spread, string → serialized concatenation).
   */
  style?: string | Record<string, string>;
  /** Any other pass-through DOM attribute. */
  [key: string]: unknown;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Resolves a Solid component's `props` + its ECSS block/element factory
 * into a single reactive props object ready to spread onto
 * `<Dynamic {...attrs} />`.
 *
 * Folds the whole reactive pipeline — `splitProps` (to preserve
 * reactivity), `createMemo` (so the block runs once per param change),
 * and `mergeProps` (to merge ECSS output with pass-through props while
 * keeping getters reactive) — into one call, so the generated `.jsx`
 * component is a one-liner.
 *
 * The returned object carries, all reactive:
 *   - `component` — `props.as` (defaults to `'div'`),
 *   - `class` — ECSS class first, then the consumer's extra class,
 *   - `style` — ECSS CSS custom properties merged with the consumer's
 *     style, whether it's a `JSX.CSSProperties` object or a raw CSS
 *     string (consumer wins on cascade),
 *   - the block's `data-*` attributes,
 *   - every remaining pass-through prop (`rest`), which wins on collision
 *     since it's the last `mergeProps` source,
 *   - `children`.
 *
 * `blockFn` is invoked with `local.params`; element factories ignore the
 * argument, so the same call shape works for both root and element
 * components.
 */
export function ecssProps(props: EcssComponentProps, blockFn: EcssBlockFn) {
  const [local, rest] = splitProps(props, [
    'as',
    'children',
    'class',
    'params',
    'style',
  ]);

  const result = createMemo(() => blockFn(local.params));

  return mergeProps(
    {
      get children() {
        return local.children;
      },
      get class() {
        return local.class
          ? `${result().class} ${local.class}`
          : result().class;
      },
      get component() {
        return local.as ?? 'div';
      },
      get style() {
        const cssVariables = result().cssVariables;
        const extra = local.style;

        // String style: Solid accepts a raw CSS string, so serialize the
        // ECSS variables and concatenate the consumer's string after them
        // (consumer wins on cascade).
        if (typeof extra === 'string') {
          const base = Object.entries(cssVariables)
            .map(([key, value]) => `${key}:${value}`)
            .join(';');
          return [base, extra].filter(Boolean).join(';');
        }

        // Object style (or none): spread the consumer's object on top of
        // the ECSS variables.
        return { ...cssVariables, ...(extra ?? {}) };
      },
    },
    () => result().dataAttributes,
    rest,
  );
}
