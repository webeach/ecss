import type { CodeBuilder } from './builder';
import type { ParsedImport } from './imports';

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Structured view of a generated JS module before final string serialisation.
 *
 * `renderJsModule` consumes this shape and produces the final `(code, mappings)`
 * pair, while `mergeAdapterJs` consumes it to attach adapter contributions
 * (imports unioned semantically, body appended to `postamble`) without falling
 * back to string-search heuristics on a partially-assembled module.
 *
 * Every textual section is a {@link CodeBuilder} — the `lines.length === mappings.length`
 * invariant is preserved by construction when `renderJsModule` appends sections
 * to its root builder.
 */
export interface JsModuleParts {
  /**
   * `const Foo = createBlock({...}); Foo.Icon = …` per resolved block, in the
   * order returned by the compile phase. Lines may carry source spans where
   * available (currently `null` — descriptors are static boilerplate, no
   * source attribution).
   */
  blockDescriptors: CodeBuilder;
  /**
   * Identifiers to expose via `export const blocks = { ... }`. The renderer
   * joins them with `, ` and wraps in braces, including the standard padding
   * spaces when the list is non-empty.
   */
  blocksExport: string[];
  /**
   * Regular named/default/namespace imports. The renderer runs `mergeImports`
   * over them before emission so callers may push duplicate sources here
   * freely — semantic dedupe takes care of unioning specifiers.
   */
  imports: ParsedImport[];
  /**
   * Adapter-contributed code appended *after* `export const blocks = ...`.
   * `null` when no adapter is active (the common case).
   */
  postamble: CodeBuilder | null;
  /**
   * Side-effect-only imports (`import 'x';`) emitted *before* any regular
   * import. Used by `compileModule` to inject ECSS-dependency triggers and
   * by adapters that need a bare module load.
   */
  sideEffectImports: ParsedImport[];
}
