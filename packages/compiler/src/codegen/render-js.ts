import { CodeBuilder, type LineMapping } from './builder';
import { mergeImports, parseImport, renderImport } from './imports';
import type { JsModuleParts } from './js-parts';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Adapter contribution as accepted by {@link mergeAdapterJs}. */
export interface AdapterJsContribution {
  /** Multi-line JS code appended after `export const blocks = …`. */
  body: string;
  /** Single-line import statements (parsed and unioned semantically). */
  imports: string[];
}

/**
 * Result of {@link renderJsModule}: the serialised module source and the
 * parallel array of per-line mappings.
 */
export interface RenderedJsModule {
  code: string;
  mappings: readonly LineMapping[];
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Merge an adapter's contribution into the structured {@link JsModuleParts}.
 *
 * - Imports are parsed and unioned with the existing list — `mergeImports`
 *   handles semantic dedupe (e.g. `import { A } from 'x'` + `import { B } from 'x'`
 *   collapse into a single `import { A, B } from 'x'`).
 * - The body is appended to `postamble`, replacing any existing postamble
 *   (adapters are run once per compile and own the postamble section).
 *
 * Returns a new {@link JsModuleParts}; the input is not mutated.
 */
export function mergeAdapterJs(
  parts: JsModuleParts,
  contribution: AdapterJsContribution,
): JsModuleParts {
  if (
    contribution.imports.length === 0 &&
    contribution.body.trim().length === 0
  ) {
    return parts;
  }

  const adapterImports = contribution.imports.map(parseImport);
  const mergedImports = mergeImports([...parts.imports, ...adapterImports]);

  let postamble = parts.postamble;

  if (contribution.body.length > 0) {
    postamble = new CodeBuilder();

    // Preserve the body's own internal layout (newlines as-authored by the
    // adapter), but funnel it through CodeBuilder so the lines/mappings
    // invariant holds for the rest of the rendering pipeline.
    for (const line of contribution.body.split('\n')) {
      postamble.line(line);
    }

    // Trailing blank — matches the conventional terminating newline the
    // legacy emitter appended via `lines.push('')`.
    postamble.blank();
  }

  return {
    sideEffectImports: parts.sideEffectImports,
    imports: mergedImports,
    blockDescriptors: parts.blockDescriptors,
    blocksExport: parts.blocksExport,
    postamble,
  };
}

/**
 * Serialise {@link JsModuleParts} into a string + line-mappings pair.
 *
 * Layout (matching what the legacy line-pushing emitter produced):
 *
 * 1. Side-effect imports — one `import 'x';` line each.
 * 2. Regular imports (after `mergeImports` dedupes by `(source, isTypeOnly)`).
 * 3. Blank separator (only when at least one import was emitted).
 * 4. Block descriptors — appended verbatim (preserving any mappings).
 * 5. Blank separator.
 * 6. `export const blocks = { … };`.
 * 7. Trailing blank line.
 * 8. Adapter postamble (when present), preceded by a blank separator.
 */
export function renderJsModule(parts: JsModuleParts): RenderedJsModule {
  const codeBuilder = new CodeBuilder();

  for (const imp of parts.sideEffectImports) {
    codeBuilder.line(renderImport(imp));
  }

  const dedupedImports = mergeImports(parts.imports);

  for (const imp of dedupedImports) {
    codeBuilder.line(renderImport(imp));
  }

  // Blank separator after the import block — always emitted, matching the
  // legacy line-pushing emitter (an `lines.push('')` was unconditional).
  codeBuilder.blank();

  codeBuilder.append(parts.blockDescriptors);

  codeBuilder.blank();

  const names = parts.blocksExport;
  const namesText = names.length > 0 ? ` ${names.join(', ')} ` : '';

  codeBuilder.line(`export const blocks = {${namesText}};`);

  codeBuilder.blank();

  // Adapter postamble (when present) carries its own trailing blank so the
  // emitted module ends with the conventional terminating newline.
  if (parts.postamble) {
    codeBuilder.append(parts.postamble);
  }

  return { code: codeBuilder.toSource(), mappings: codeBuilder.toMappings() };
}
