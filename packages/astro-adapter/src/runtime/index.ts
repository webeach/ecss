import type { BlockResult } from '@ecss/compiler/runtime';

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Merges an ECSS {@link BlockResult} with consumer-provided extra
 * `class` / `style` into a single spreadable attribute object for an
 * Astro `<Tag {...attrs}>`.
 *
 * Folds what used to be three separate frontmatter computations
 * (`classAttr`, `styleAttr`, `{...r.dataAttributes}`) into one object so
 * the generated component stays a one-liner. Astro is server-rendered,
 * so this runs once per render — no reactivity wrapper needed.
 *
 * Order / semantics mirror the React + Vue + Svelte adapters:
 *   - `class`: ECSS class first, then the consumer's `extraClass`
 *     appended (space-separated).
 *   - `style`: ECSS CSS custom properties first, then the consumer's
 *     `extraStyle` appended (`;`-separated) — consumer wins on the rare
 *     cascade collision.
 *   - data-attributes spread as-is (Astro drops `false` / `null`
 *     attribute values, so `@if`-driven booleans toggle correctly).
 *
 * The returned object is meant to be spread *before* the component's
 * `{...rest}` so any consumer-passed HTML attribute still wins over a
 * colliding data-attr.
 */
export function mergeEcssAttrs(
  result: BlockResult,
  extraClass?: string,
  extraStyle?: string,
): Record<string, string | boolean> {
  const className = extraClass ? `${result.class} ${extraClass}` : result.class;

  const style =
    Object.entries(result.cssVariables)
      .map(([key, value]) => `${key}:${value}`)
      .join(';') + (extraStyle ? `;${extraStyle}` : '');

  return { class: className, style, ...result.dataAttributes };
}
