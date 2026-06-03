import type { CodeBuilder } from './builder';
import type { ParsedImport } from './imports';

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Structured view of a generated `.d.ts` module before final serialisation.
 *
 * Mirrors {@link JsModuleParts} but without source-map mappings — DTS files
 * are consumed by tsserver, not the browser, so per-line mapping is not
 * needed.
 */
export interface DtsModuleParts {
  /**
   * Top-level type declarations (auxiliary types, enums, interfaces, the
   * trailing `declare const blocks` block, etc.). The renderer appends this
   * verbatim — callers are responsible for any internal blank-line layout.
   */
  declarations: CodeBuilder;
  /**
   * Named/default/namespace imports (including `import type`). The renderer
   * runs `mergeImports` on them before emission, so callers may push
   * duplicate sources freely.
   */
  imports: ParsedImport[];
  /**
   * Adapter-contributed declarations appended *after* the base declarations
   * (i.e. after `declare const blocks; export { blocks };`).
   */
  postamble: CodeBuilder | null;
}
