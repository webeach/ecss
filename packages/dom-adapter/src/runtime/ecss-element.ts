import type { BlockResult } from '@ecss/compiler/runtime';

import { clearChildren, getContentNode, type ContentType } from './content';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Replaces the `this` parameter of a callable type with `NewThis`,
 * preserving the rest-arg list and return type. Non-callable inputs are
 * returned unchanged.
 */
type RebindThis<Fn, NewThis> = Fn extends (
  this: never,
  ...args: infer Args
) => infer Return
  ? (this: NewThis, ...args: Args) => Return
  : Fn extends (...args: infer Args) => infer Return
    ? (this: NewThis, ...args: Args) => Return
    : Fn;

/** Union of every HTML tag name. */
export type AsTag = keyof HTMLElementTagNameMap;

/** Options accepted by {@link EcssElement}. */
export interface EcssElementOptions<TagName extends AsTag = 'div'> {
  /** HTML tag to create. @default `'div'` */
  as?: TagName;
  /** Initial children. Same shape as {@link EcssElement.setContent}'s arg. */
  content?: ContentType;
}

/**
 * Picks all `on*` event-handler properties from an element type and
 * makes them optional, rebinding the handler's `this` to `NewThis` (so
 * users get the chainable instance, not the raw DOM node, inside method-
 * shorthand handlers). `null` is allowed so users can explicitly clear
 * a previously-assigned handler.
 *
 * Used by {@link EcssElement.events} with `NewThis = this`, which means
 * subclasses (generated `EButton`, etc.) get THEIR own type bound to
 * `this` inside handlers — not the base `EcssElement`.
 */
export type EventHandlersOf<El, NewThis = El> = {
  [Key in keyof El as Key extends `on${string}` ? Key : never]?: RebindThis<
    NonNullable<El[Key]>,
    NewThis
  > | null;
};

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Thin OOP wrapper around a single DOM element. Provides chainable
 * helpers for content / placement / event-handler assignment, plus a
 * protected `_applyResult` used by {@link EcssBlock} and generated
 * `@element` subclasses to apply an ECSS {@link BlockResult}.
 *
 * Generated `EButtonIcon`-style classes extend this directly (no params,
 * static class); generated `EButton`-style classes extend
 * {@link EcssBlock} which adds `setParams`.
 */
export class EcssElement<TagName extends AsTag = 'div'> {
  protected readonly _element: HTMLElementTagNameMap[TagName];

  /**
   * Keys this instance has previously set via `_applyResult`. Tracked
   * so a subsequent `_applyResult` (e.g. after `setParams`) can wipe
   * stale entries before applying the new result — otherwise removed
   * data-attrs / CSS vars would leak across param changes.
   */
  private _appliedDataKeys: string[] = [];
  private _appliedVarKeys: string[] = [];

  constructor(options: EcssElementOptions<TagName> = {}) {
    const tagName = (options.as ?? 'div') as TagName;

    this._element = document.createElement(
      tagName as string,
    ) as HTMLElementTagNameMap[TagName];

    if (options.content !== undefined) {
      this.setContent(options.content);
    }
  }

  /**
   * Append children at the end. Collects nodes from each arg via
   * {@link getContentNode}, then passes them in one variadic call to
   * native `Element.append` — single DOM mutation.
   */
  public append(...children: ContentType[]): this {
    const nodes = children
      .map(getContentNode)
      .filter((node): node is Node => node !== null);

    if (nodes.length > 0) {
      this._element.append(...nodes);
    }

    return this;
  }

  /**
   * Append `this.element` to `parent`. `parent` can be a raw DOM Node
   * or another `EcssElement` (the latter is unwrapped automatically).
   */
  public appendTo(parent: Node | EcssElement): this {
    const target = parent instanceof EcssElement ? parent._element : parent;

    target.appendChild(this._element);
    return this;
  }

  /**
   * Bulk-assign DOM event handlers. Keys must start with `on` — they
   * map to the corresponding `Element` property (`onclick`, etc.), NOT
   * `addEventListener`, so a second `events()` call with the same key
   * replaces the previous handler. That's the typical builder-API
   * behaviour; multi-listener scenarios should stay on raw DOM.
   *
   * Inside each handler, `this` is rebound to the **EcssElement
   * instance** (not the raw DOM node) — so method-shorthand usage works
   * the way callers expect:
   *
   * ```ts
   * button.events({
   *   onclick() {
   *     this.setParams({ active: true }); // `this` is the EButton instance
   *   },
   * });
   * ```
   *
   * The DOM node is still reachable via `event.currentTarget`.
   *
   * `null` clears a previously-assigned handler; non-function / non-null
   * values are silently skipped (runtime guard for `as any` callers).
   *
   * Type-narrows via {@link EventHandlersOf} on the tag-specific
   * `HTMLElement` so `as: 'button'` gives full `HTMLButtonElement`
   * event-prop autocompletion with the instance type bound to `this`.
   */
  public events(
    handlers: EventHandlersOf<HTMLElementTagNameMap[TagName], this>,
  ): this {
    const instance = this;

    for (const [key, value] of Object.entries(handlers)) {
      if (!key.startsWith('on')) {
        continue;
      }

      if (value === null) {
        (this._element as unknown as Record<string, unknown>)[key] = null;
      } else if (typeof value === 'function') {
        // Wrap with a regular function so the DOM still has somewhere
        // to put its native `this` — but the user-visible `this` is the
        // EcssElement instance via `.apply(instance, args)`.
        (this._element as unknown as Record<string, unknown>)[key] = function (
          this: HTMLElement,
          ...args: unknown[]
        ) {
          return (value as (...callArgs: unknown[]) => unknown).apply(
            instance,
            args,
          );
        };
      }
    }

    return this;
  }

  /** Symmetric to {@link append} — inserts at the start. */
  public prepend(...children: ContentType[]): this {
    const nodes = children
      .map(getContentNode)
      .filter((node): node is Node => node !== null);

    if (nodes.length > 0) {
      this._element.prepend(...nodes);
    }

    return this;
  }

  /** Symmetric to {@link appendTo} — inserts as parent's first child. */
  public prependTo(parent: Node | EcssElement): this {
    const target = parent instanceof EcssElement ? parent._element : parent;

    if (target instanceof Element) {
      target.prepend(this._element);
    } else {
      // DocumentFragment / Document fall back to manual insertion.
      target.insertBefore(this._element, target.firstChild);
    }

    return this;
  }

  /** Remove from current parent (no-op if not attached). */
  public remove(): this {
    this._element.remove();
    return this;
  }

  /**
   * Replace ALL children with `value`. `null` clears the element. Use
   * {@link append} / {@link prepend} for additive updates.
   */
  public setContent(value: ContentType): this {
    clearChildren(this._element);

    const node = getContentNode(value);

    if (node) {
      this._element.appendChild(node);
    }

    return this;
  }

  /** The underlying DOM node, typed precisely against `TagName`. */
  public get element(): HTMLElementTagNameMap[TagName] {
    return this._element;
  }

  /**
   * Apply an ECSS {@link BlockResult}: replace the className entirely,
   * refresh CSS custom properties + data-attrs, cleaning up keys this
   * instance set on a previous call so stale state never lingers across
   * `setParams`.
   */
  protected _applyResult(result: BlockResult): void {
    this._element.className = result.class;

    // CSS vars: remove old, set new.
    for (const key of this._appliedVarKeys) {
      this._element.style.removeProperty(key);
    }

    this._appliedVarKeys = Object.keys(result.cssVariables);

    for (const [key, value] of Object.entries(result.cssVariables)) {
      this._element.style.setProperty(key, value);
    }

    // data-attrs: same pattern. `false` is interpreted as "absent" —
    // matches how ECSS compiles boolean conditions (the attr is only
    // present when the value evaluates truthy).
    for (const key of this._appliedDataKeys) {
      this._element.removeAttribute(key);
    }

    this._appliedDataKeys = [];

    for (const [key, value] of Object.entries(result.dataAttributes)) {
      if (value === false) {
        continue;
      }

      this._element.setAttribute(key, String(value));
      this._appliedDataKeys.push(key);
    }
  }
}
