import { CodeBuilder } from './builder';
import type { DtsModuleParts } from './dts-parts';
import { mergeImports, parseImport, renderImport } from './imports';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Adapter contribution as accepted by {@link mergeAdapterDts}. */
export interface AdapterDtsContribution {
  /** Multi-line DTS code appended after the base declarations. */
  body: string;
  /** Single-line import statements (parsed and unioned semantically). */
  imports: string[];
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Merge an adapter's DTS contribution into the structured {@link DtsModuleParts}.
 *
 * Imports are parsed and unioned (with `import type` and value imports staying
 * separate); the body is placed in `postamble`. Returns a new
 * {@link DtsModuleParts}; the input is not mutated.
 *
 * Adapter imports are placed *before* the base imports in the merged list —
 * matching the legacy behaviour where adapter imports preceded the
 * `_EcssResult` import in the output.
 */
export function mergeAdapterDts(
  parts: DtsModuleParts,
  contribution: AdapterDtsContribution,
): DtsModuleParts {
  if (
    contribution.imports.length === 0 &&
    contribution.body.trim().length === 0
  ) {
    return parts;
  }

  const adapterImports = contribution.imports.map(parseImport);
  const mergedImports = mergeImports([...adapterImports, ...parts.imports]);

  let postamble = parts.postamble;

  if (contribution.body.length > 0) {
    postamble = new CodeBuilder();

    for (const line of contribution.body.split('\n')) {
      postamble.line(line);
    }
  }

  return {
    declarations: parts.declarations,
    imports: mergedImports,
    postamble,
  };
}

/**
 * Serialise {@link DtsModuleParts} into a `.d.ts` string.
 *
 * Layout (matching the legacy line-pushing emitter):
 *
 * 1. Imports (after `mergeImports`).
 * 2. Blank separator when any import was emitted.
 * 3. Declarations — appended verbatim.
 * 4. Adapter postamble (when present), preceded by a blank separator.
 */
export function renderDtsModule(parts: DtsModuleParts): string {
  const codeBuilder = new CodeBuilder();

  const dedupedImports = mergeImports(parts.imports);

  for (const imp of dedupedImports) {
    codeBuilder.line(renderImport(imp));
  }

  if (dedupedImports.length > 0) {
    codeBuilder.blank();
  }

  codeBuilder.append(parts.declarations);

  if (parts.postamble) {
    codeBuilder.append(parts.postamble);
  }

  return codeBuilder.toSource();
}
