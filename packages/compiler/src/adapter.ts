import type { EnumMap, ResolvedBlock, Span, ValueType } from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Metadata about a single `@block`, exposed to adapters. */
export interface AdapterBlockMeta {
  /** Full CSS class string (may include inherited classes, space-separated). */
  className: string;
  /**
   * Concatenated leading comments attached to the original `@block` declaration.
   * Forwarded from `ResolvedBlock.docComment` so adapters can re-emit the same
   * JSDoc on their generated wrappers (e.g. `EButton` in the React adapter).
   */
  docComment?: string;
  /** `@element` declarations (for sub-component generation). */
  elements: AdapterElementMeta[];
  /**
   * `true` when at least one `@param` is required (no `?` suffix). Adapters
   * use this to flip their generated `params?` field to `params:` (and, where
   * applicable, the entire options/props object to required) so TypeScript
   * enforces presence at the call site — matches the runtime validation in
   * `createBlockWithValidation`.
   *
   * Always `false` when {@link params} is empty.
   */
  hasRequiredParams: boolean;
  /** PascalCase block name (e.g. `'Button'`). */
  name: string;
  /** Param descriptors in declaration order. */
  params: AdapterParamMeta[];
  /** Source location of the `@block` declaration in the `.ecss` file. */
  span: Span;
}

/** Metadata about a single `@element` inside a block. */
export interface AdapterElementMeta {
  /** Generated CSS class name (e.g. `'Icon-4763b0'`). */
  className: string;
  /** PascalCase element name (e.g. `'Icon'`). */
  name: string;
  /** Source location of the first `@element` declaration in the `.ecss` file. */
  span: Span;
}

/** Input data passed to {@link EcssAdapter.generate}. */
export interface AdapterInput {
  /** All resolved blocks in the file. */
  blocks: AdapterBlockMeta[];
  /** Enum name → values map (for type generation). */
  enums: Record<string, string[]>;
  /** Relative or absolute path to the `.ecss` file (for ambient module declarations). */
  filePath: string;
  /**
   * Absolute project root (Vite's `config.root`). Provided by the vite-plugin
   * so module-based adapters can compute relative import specifiers from
   * their generated files (under `.ecss/<adapter.id>/<rel>/<basename>.ecss/`)
   * back to the source `.ecss` file. Omitted when the compiler is invoked
   * standalone (e.g. from unit tests); inline adapters can ignore it.
   */
  projectRoot?: string;
}

/**
 * One auxiliary file the adapter wants the runtime (vite-plugin) to write to
 * disk alongside the source `.ecss` file. Used by *module-based* adapters —
 * those whose output is not a JS function (e.g. Svelte / Astro / Solid SFCs)
 * and therefore can't be inlined into {@link AdapterOutput.body}.
 *
 * The plugin writes each file to
 * `<projectRoot>/.ecss/<adapter.id>/<rel-src-dir>/<basename>.ecss/<relPath>`,
 * giving every adapter its own namespace so multiple coexisting adapters
 * (e.g. svelte + astro in a hybrid project) never clash.
 */
export interface AdapterFile {
  /**
   * Path relative to `.ecss/<adapter.id>/<rel-src-dir>/<basename>.ecss/`.
   * Forward-slash style. Must not start with `..` or `/`.
   */
  relPath: string;
  /** Full file contents to write verbatim. */
  content: string;
}

/** Structured output returned by {@link EcssAdapter.generate}. */
export interface AdapterOutput {
  /** Export declarations / component bodies appended after `blocks`. */
  body: string;
  /** DTS contribution. */
  dts: { imports?: string[]; body: string };
  /**
   * Auxiliary files the adapter wants written to disk. Empty / omitted for
   * *inline* adapters (React / Vue) whose entire output lives in `body`.
   * Populated by *module-based* adapters (Svelte / Astro) that emit one or
   * more SFC files plus a JS/TS entry. See {@link AdapterFile}.
   *
   * The redirect target for bare `import './X.ecss'` is declared statically
   * on the adapter via {@link EcssAdapter.entry}; the file at that relPath
   * must be present in this array.
   */
  files?: AdapterFile[];
  /** Import statements that get deduplicated and hoisted to the module top. */
  imports: string[];
  /**
   * Symbol map contributions. Each entry maps a DTS name (optionally
   * qualified by `containerName`) back to a source location in `.ecss`.
   * Used by the TypeScript plugin to support go-to-definition navigation.
   */
  symbols?: AdapterSymbolEntry[];
}

/** Metadata about a single block parameter, exposed to adapters. */
export interface AdapterParamMeta {
  /** camelCase property name (e.g. `'theme'`). */
  camelName: string;
  /** Referenced `@enum` name (for type generation). */
  enumName?: string;
  /** Whether the param was declared with `?`. */
  optional: boolean;
  /** Source location of the `@param` declaration in the `.ecss` file. */
  span: Span;
  /** ECSS value type. */
  type: ValueType;
}

/**
 * A single symbol emitted by an adapter, mapping a DTS identifier back to
 * its source location in the original `.ecss` file.
 */
export interface AdapterSymbolEntry {
  /**
   * For interface members (e.g. a param field), the containing interface name,
   * e.g. `'EButtonParams'`. When set, the symbol key used for lookup is
   * `'<containerName>.<name>'`.
   */
  containerName?: string;
  /** DTS identifier name, e.g. `'EButton'` or `'isActive'` (for a field). */
  name: string;
  /** Source location in the `.ecss` file. */
  span: Span;
}

/**
 * A framework adapter that generates wrapper code for ECSS blocks.
 *
 * Each adapter has a stable `id` used in query-suffix imports (`?react`)
 * and a `generate()` method called once per file per active build.
 */
export interface EcssAdapter {
  /**
   * Marks this adapter as **module-based**: bare `import './X.ecss'`
   * imports get redirected by the vite-plugin to the absolute path of the
   * file at this relPath inside the per-block adapter directory
   * (`<projectRoot>/.ecss/<id>/<rel>/<basename>.ecss/<entry>`).
   *
   * Set to `'./index.ts'` for Svelte/Astro/etc. adapters whose output is
   * a generated SFC file the user cannot meaningfully import directly. The
   * adapter's `generate()` must populate {@link AdapterOutput.files} with a
   * matching entry.
   *
   * Omit (or leave `undefined`) for *inline* adapters (React/Vue) whose
   * output lives entirely inside `AdapterOutput.body` — the user's
   * `import { EButton } from './X.ecss'` resolves to the regular ECSS JS
   * module as today.
   */
  entry?: string;
  /** Called once per file per active build. */
  generate(input: AdapterInput): AdapterOutput;
  /** Stable lowercase id: `'react'`, `'vue'`, `'svelte'`, … Used in `?<id>` query. */
  id: string;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Builds an {@link AdapterInput} from resolved blocks and enum values.
 *
 * Used by the transformer pipeline to construct the input for
 * {@link EcssAdapter.generate}.
 *
 * @param resolvedBlocks Resolved block descriptors from the compile phase.
 * @param enums          Enum name → values map from the analysis phase.
 * @param filePath       Relative or absolute path to the source `.ecss` file.
 */
export function buildAdapterInput(
  resolvedBlocks: ResolvedBlock[],
  enums: EnumMap,
  filePath: string,
  projectRoot?: string,
): AdapterInput {
  const blocks: AdapterBlockMeta[] = resolvedBlocks.map((block) => ({
    className: [...block.inheritedClassNames, block.className].join(' '),
    docComment: block.docComment,
    elements: block.elements.map((element) => ({
      className: element.className,
      name: element.name,
      span: element.span,
    })),
    hasRequiredParams: block.params.some((param) => !param.optional),
    name: block.name,
    params: block.params.map((param) => ({
      camelName: param.camelName,
      enumName: param.enumName,
      optional: param.optional,
      span: param.span,
      type: param.type,
    })),
    span: block.span,
  }));

  return { blocks, enums, filePath, ...(projectRoot && { projectRoot }) };
}
