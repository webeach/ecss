// ─── Types ───────────────────────────────────────────────────────────────────

/** Object descriptor passed to {@link createBlock} by the generated JS module. */
export interface BlockDescriptor {
  /** Generated CSS class name (may contain spaces for inherited blocks). */
  className: string;
  /**
   * Optional per-block debug walker. Present when the source contained
   * at least one reachable `@debug` and the compiler was run with
   * `enableDebug: true`. Stripped from the descriptor entirely in
   * production builds, leaving zero runtime cost.
   */
  debug?: DebugWalker;
  /**
   * Allowed values for enum-typed params, keyed by their index in `params`.
   * Present only when the compiler was run with `runtimeValidation: true`,
   * no `validateModuleId` was supplied, and the block has at least one enum param.
   *
   * @example `{ 1: ['light', 'dark'], 3: ['sm', 'md', 'lg'] }`
   */
  enumDefs?: Record<number, string[]>;
  /**
   * Block name used in `console.log` messages by {@link createBlockWithValidation}.
   * Present only when the compiler was run with `runtimeValidation: true`
   * and no `validateModuleId` was supplied (fallback path).
   */
  name?: string;
  /** Param definitions. */
  params: ParamDef[];
  /** Synthetic conditions evaluated at call time. */
  synths: SyntheticDef[];
  /**
   * Per-block validation walker imported from the virtual validate module.
   * When present, {@link createBlockWithValidation} calls this instead of the
   * generic `validateParams` fallback — enabling source-mapped warnings that
   * point back to the originating `@param` declaration in the `.ecss` file.
   *
   * Generated only when `validateModuleId` is set in the compiler config
   * (i.e. `enableDebug: true` in the Vite plugin).
   */
  validateFn?: (args: Record<string, unknown> | undefined) => void;
}

/** Normalised result returned by every block helper. All three fields are always present. */
export interface BlockResult {
  /** CSS class name(s), space-separated. */
  class: string;
  /** CSS custom properties (e.g. `{ '--e-abc-theme': '"dark"' }`). Empty `{}` when no params have values. */
  cssVariables: Record<string, string>;
  /** Data attributes for `@if` conditions (e.g. `{ 'data-e-abc-theme': '"dark"' }`). Empty `{}` when none apply. */
  dataAttributes: Record<string, string | boolean>;
}

/**
 * The set of operators accepted in an `@if` comparison. Duplicated from
 * `compiler/types.ts` because the runtime is bundled standalone and must
 * not import from the compiler. Keep both in sync.
 */
export type ComparisonOperator = '!=' | '==';

/**
 * Per-block debug walker function emitted when the compiler is run
 * with `enableDebug: true`.
 *
 * Receives the resolved param values map (the same one `createBlock` builds from
 * caller arguments + defaults) and is expected to perform `console.log`
 * calls for every reachable `@debug` statement, gated by the same
 * conditions as the source `@if` chains.
 *
 * The function source carries `//# sourceURL` and
 * `//# sourceMappingURL` comments so DevTools attributes the resulting
 * console output to the original `.ecss` file at the position of each
 * `@debug` statement.
 */
export type DebugWalker = (values: Record<string, unknown>) => void;

/**
 * Compact descriptor for a single block parameter.
 *
 * Encoded as a tuple to minimise bundle size in the generated JS output:
 *   [0] attrName     — `data-e-<hash>-<param>` if the param is used in `@if`,
 *                      otherwise `null` (the value flows only through `style`).
 *   [1] camelName    — JS property name used when calling the block helper.
 *   [2] cssVarName   — block-scoped `--e-<hash>-name` CSS variable written on `style`.
 *                      Prefixed by the block hash so vars from parent components
 *                      cannot leak through the cascade and override the value.
 *   [3] defaultValue — typed default applied when the caller omits the argument.
 *   [4] optional     — when `true`, defaults to `null` and accepts `null` to unset the var.
 *   [5] type         — one of the {@link ParamType} values.
 */
export type ParamDef = [
  attrName: string | null,
  camelName: string,
  cssVarName: string,
  defaultValue: unknown,
  optional: boolean,
  type: ParamType,
];

/** Every ECSS primitive type a param can carry. */
export type ParamType =
  | 'boolean'
  | 'color'
  | 'enum'
  | 'number'
  | 'string'
  | 'unit';

/**
 * Synthetic condition descriptor: a `param == param` (or `!=`) comparison that
 * the runtime evaluates and reports via a synthetic data attribute.
 *
 *   [0] attrName     — `data-e-<hash>-c<N>` set on the element when the condition holds.
 *   [1] leftCamel    — camelName of the left operand param.
 *   [2] op           — `'=='` or `'!='`.
 *   [3] rightCamel   — camelName of the right operand param.
 */
export type SyntheticDef = [
  attrName: string,
  leftCamel: string,
  op: ComparisonOperator,
  rightCamel: string,
];

/**
 * Per-type validation + CSS-formatting rules.
 *
 * `expected`  — human-readable label used in warning messages.
 * `format`    — converts a resolved value to its CSS representation:
 *               `<string>` values (enum / string) get wrapped in CSS double-quotes;
 *               everything else is emitted verbatim.
 * `validate` — returns `true` when the caller-supplied JS value has the right
 *              shape for this ECSS type.
 */
export type TypeSpec = {
  expected: string;
  format: (value: unknown) => string;
  validate: (value: unknown) => boolean;
};

// ─── Internal ─────────────────────────────────────────────────────────────────

const cssQuote = (value: unknown) => {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
};

// ─── Public API ───────────────────────────────────────────────────────────────

export const TYPE_SPECS: Record<ParamType, TypeSpec> = {
  boolean: {
    expected: 'boolean',
    format: (value) => (value === true ? 'true' : 'false'),
    validate: (value) => typeof value === 'boolean',
  },
  color: {
    expected: 'string (color)',
    // Color values are emitted verbatim (no quoting): the var(…) substitution
    // must produce a <color> token, not a <string>.
    format: String,
    validate: (value) => typeof value === 'string',
  },
  enum: {
    expected: 'string (enum)',
    format: cssQuote,
    validate: (value) => typeof value === 'string',
  },
  number: {
    expected: 'number',
    format: String,
    validate: (value) => typeof value === 'number',
  },
  string: {
    expected: 'string',
    format: cssQuote,
    validate: (value) => typeof value === 'string',
  },
  unit: {
    expected: 'string (unit)',
    format: String,
    validate: (value) => typeof value === 'string',
  },
};
