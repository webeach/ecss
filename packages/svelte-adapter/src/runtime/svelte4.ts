import { bubble, get_current_component } from 'svelte/internal';

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Creates a Svelte 4 action that forwards every `on:*` event declared on
 * the component to the underlying DOM node.
 *
 * Why this exists: Svelte 4 routes component-level event listeners
 * (`<EButton on:click={…}>`) into `component.$$.callbacks`, **not** into
 * `$$restProps` — so the generated component's `{...rest}` spread can't
 * carry them to the rendered element (unlike Svelte 5, where `onclick`
 * is a plain attribute that flows through `{...rest}`). This action
 * re-dispatches them so consumer event handlers fire.
 *
 * MUST be called from the component's `<script>` init (not lazily inside
 * the action) so `get_current_component()` captures the right instance.
 * The returned action then, at mount, attaches one DOM listener per
 * subscribed event type that `bubble`s the event back through the
 * component's own subscribers — exactly what the Svelte 4 compiler emits
 * for `<button on:click>` forwarding.
 *
 * Svelte-4-only: `get_current_component` / `bubble` are Svelte 4
 * `svelte/internal` primitives that don't exist in Svelte 5, which is why
 * this lives in a `/runtime/svelte4` subpath imported solely by the
 * Svelte 4 codegen branch.
 */
export function createEventForwarder() {
  const component = get_current_component();

  return (node: Element) => {
    // `$$.callbacks` keys = the event types the consumer subscribed to via
    // `on:<type>`. We only listen for those (not every possible event).
    const cleanups = Object.keys(component.$$.callbacks).map((type) => {
      const listener = (event: Event) => bubble(component, event);

      node.addEventListener(type, listener);
      return () => node.removeEventListener(type, listener);
    });

    return {
      destroy() {
        for (const cleanup of cleanups) {
          cleanup();
        }
      },
    };
  };
}
