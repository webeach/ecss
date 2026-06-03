// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Anything `setContent` / `append` / `prepend` will accept. Top-level
 * `null` is treated as "clear all" by `setContent`; nested `null` inside
 * arrays is silently skipped (mirrors React's `{cond && jsx}` pattern).
 *
 * `{ element: Node }` duck-types `EcssElement` so we don't create a
 * circular import between `content.ts` and `ecss-element.ts` — the base
 * class has a public `element: Node` getter that satisfies this shape.
 */
export type ContentType =
  | { element: Node }
  | Node
  | NodeList
  | string
  | number
  | null
  | ContentType[];

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Reset a parent node to have no children. Uses the classic
 * `firstChild`-loop because it works on any `Node` (including
 * `DocumentFragment`); `Element.replaceChildren()` would be slightly
 * shorter but is `Element`-only.
 */
export function clearChildren(node: Node): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

/**
 * Converts a {@link ContentType} value to a single `Node` ready to be
 * inserted into the DOM, or `null` when there's nothing to insert.
 *
 * Arrays become `DocumentFragment` so they can be inserted in one DOM
 * mutation. Strings / finite numbers become text nodes. Non-finite
 * numbers (`NaN`, `Infinity`) are dropped — they're almost always a bug
 * upstream, not intentional content.
 */
export function getContentNode(value: ContentType): Node | null {
  if (value === null) {
    return null;
  }

  if (typeof value === 'string') {
    return document.createTextNode(value);
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return document.createTextNode(String(value));
  }

  if (value instanceof Node) {
    return value;
  }

  // EcssElement (or anything with the same shape) — unwrap to its DOM node.
  if (
    typeof value === 'object' &&
    'element' in value &&
    value.element instanceof Node
  ) {
    return value.element;
  }

  // Array / NodeList / other iterable → flatten into a fragment.
  if (typeof value === 'object' && Symbol.iterator in Object(value)) {
    const fragment = document.createDocumentFragment();

    for (const item of value as Iterable<ContentType>) {
      const node = getContentNode(item);

      if (node) {
        fragment.appendChild(node);
      }
    }

    return fragment;
  }

  return null;
}
