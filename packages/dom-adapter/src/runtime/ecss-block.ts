import type { BlockResult } from '@ecss/compiler/runtime';

import {
  EcssElement,
  type AsTag,
  type EcssElementOptions,
} from './ecss-element';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options accepted by {@link EcssBlock}. */
export interface EcssBlockOptions<
  TagName extends AsTag = 'div',
  Params = Record<string, unknown>,
> extends EcssElementOptions<TagName> {
  /** ECSS block parameters — passed through to the block factory. */
  params?: Params;
}

/** Functional updater accepted by {@link EcssBlock.setParams}. */
export type EcssParamsUpdater<Params> = (current: Params) => Params;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * DOM wrapper for an ECSS `@block`. Extends {@link EcssElement} with
 * parameter state (`params`) and `setParams` for in-place updates.
 *
 * **Param mutation has three flavours**, all of which re-render the
 * element's `class` / CSS variables / data-attrs:
 *
 * 1. `setParams(object)` — replace the params wholesale.
 * 2. `setParams(current => ...)` — functional updater (read-modify-write
 *    helper, especially handy with the spread syntax).
 * 3. `block.params.X = value` — direct mutation through the public
 *    `params` proxy. The proxy is backed by the same `_params` object
 *    across the instance's lifetime, so any reference users hold onto
 *    stays valid across subsequent `setParams` calls.
 *
 * Generated `EButton`-style classes extend this and forward their
 * runtime block function to `super`:
 *
 * ```ts
 * class _EButton extends EcssBlock<'div', ButtonParams> {
 *   constructor(options = {}) {
 *     super(blocks.Button, options);
 *   }
 * }
 * ```
 */
export class EcssBlock<
  TagName extends AsTag = 'div',
  Params = Record<string, unknown>,
> extends EcssElement<TagName> {
  /** Block factory from `@ecss/compiler` runtime (`blocks.X`). */
  private readonly _blockFn: (params?: Params) => BlockResult;

  /**
   * Backing object for the params proxy. Always the same reference for
   * the lifetime of the instance — `setParams` mutates this object
   * in-place (clears then `Object.assign`s) so the proxy + any external
   * references keep working.
   */
  protected _params: Params;

  /** The Proxy returned by the `params` getter. Cached once. */
  private readonly _paramsProxy: Params;

  constructor(
    blockFn: (params?: Params) => BlockResult,
    options: EcssBlockOptions<TagName, Params> = {},
  ) {
    super(options);
    this._blockFn = blockFn;
    this._params = (options.params ?? ({} as Params)) as Params;
    this._paramsProxy = this._createParamsProxy();
    this._applyResult(blockFn(this._params));
  }

  /**
   * Update params and re-apply the block result. Accepts either:
   *
   * - a full `Params` object (replaces wholesale), OR
   * - an updater `(current) => Params` (read-modify-write helper).
   *
   * Mutates the internal `_params` object in-place rather than
   * replacing it, so the `params` proxy + any external references stay
   * valid.
   */
  setParams(updater: Params | EcssParamsUpdater<Params>): this {
    const next =
      typeof updater === 'function'
        ? (updater as EcssParamsUpdater<Params>)(this._params)
        : updater;

    // In-place mutation: clear all existing keys, then Object.assign
    // the new ones. Preserves the object identity of `this._params` so
    // the proxy never goes stale.
    for (const key of Object.keys(this._params as object)) {
      delete (this._params as Record<string, unknown>)[key];
    }

    Object.assign(this._params as object, next as object);

    this._applyResult(this._blockFn(this._params));
    return this;
  }

  /**
   * Live proxy over the current params. Reads return the underlying
   * value; sets / deletes mutate the backing object AND immediately
   * re-apply the block result. Useful for fine-grained updates:
   *
   * ```ts
   * button.params.isActive = true; // triggers re-apply
   * delete button.params.theme;    // also re-applies
   * ```
   *
   * Nested mutations (`button.params.nested.x = 1`) bypass the proxy
   * trap and won't trigger re-apply — for ECSS this is fine because
   * params are always scalar, but callers extending the type with
   * non-scalar fields should use `setParams` instead.
   */
  get params(): Params {
    return this._paramsProxy;
  }

  private _createParamsProxy(): Params {
    return new Proxy(this._params as object, {
      set: (target, key, value) => {
        (target as Record<string | symbol, unknown>)[key] = value;
        this._applyResult(this._blockFn(this._params));
        return true;
      },
      deleteProperty: (target, key) => {
        delete (target as Record<string | symbol, unknown>)[key];
        this._applyResult(this._blockFn(this._params));
        return true;
      },
    }) as Params;
  }
}
