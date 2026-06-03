/**
 * Minimal type shim for the Svelte 4 `svelte/internal` primitives the
 * event forwarder ({@link file://./svelte4.ts}) uses.
 *
 * The package dev-installs Svelte 5, whose `svelte/internal` throws at
 * import and exports nothing — so without this shim the package
 * typecheck can't resolve `get_current_component` / `bubble`. At runtime
 * the consumer's Svelte 4 supplies the real implementations (and the
 * Svelte 4 codegen branch is the only thing that imports them, so Svelte
 * 5 projects never touch this module).
 */
declare module 'svelte/internal' {
  interface Svelte4Component {
    /** Internal component state — only the event-callback map is needed. */
    $$: { callbacks: Record<string, Array<(event: Event) => void>> };
  }

  /** Re-dispatches `event` through `component`'s `on:<type>` subscribers. */
  export function bubble(component: Svelte4Component, event: Event): void;

  /** Returns the component instance currently being initialised. */
  export function get_current_component(): Svelte4Component;
}
