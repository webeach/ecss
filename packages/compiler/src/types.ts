import type { EcssAdapter } from './adapter';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Shared base options required by all transformer entry points. */
export interface BaseConfig {
  /** Absolute or project-relative path to the `.ecss` source file. Used for hashing. */
  filePath: string;
  /**
   * When `true`, generated identifiers are shortened to pure hashes.
   * See {@link EcssConfig.minifyNames} for full documentation.
   * @default false
   */
  minifyNames?: boolean;
}

/** `@block Name { @param ...; ...body... }` — defines a styled component. */
export interface BlockDecl {
  /** Body items after the `@param` declarations. */
  body: BlockItem[];
  /**
   * Concatenated leading comments (line, block, JSDoc) attached to this
   * `@block` declaration. Emitted as JSDoc on the entry in `declare const blocks`
   * and on `E<Block>` exports from framework adapters.
   */
  docComment?: string;
  /** Optional parent block name from `@block Name extends Parent { ... }`. */
  extends?: string;
  /** PascalCase identifier used as the JS export name and base for the generated class. */
  name: string;
  /** Parameters declared with `@param` at the start of the block body. */
  params: ParamDecl[];
  span: Span;
}

/** A single item inside a block body or a nested qualified rule. */
export type BlockItem =
  | { kind: 'at-rule'; atRule: CssRawAtRule }
  | { kind: 'const'; constDecl: ConstDecl }
  | { kind: 'debug'; debug: DebugStmt }
  | { kind: 'declaration'; declaration: CssDeclaration }
  | { kind: 'element'; element: ElementDecl }
  | { kind: 'external'; external: ExternalDecl }
  | { kind: 'if-chain'; ifChain: IfChain }
  | { kind: 'qualified-rule'; qualifiedRule: CssQualifiedRule };

/**
 * The set of operators accepted in an `@if` comparison. Only equality and
 * inequality are supported — ECSS conditions don't have ordering operators
 * (`<`, `>`, etc.) because they would not collapse cleanly to attribute
 * selectors.
 */
export type ComparisonOperator = '==' | '!=';

/** Options for the main {@link transform} function. */
export interface CompileConfig extends BaseConfig {
  /**
   * The adapter `id` to activate for this transform call.
   * Set by the vite-plugin based on query suffix or `defaultAdapter`.
   * When `null` / `undefined`, only base `blocks` are exported.
   */
  activeAdapter?: string | null;
  /** Registered framework adapters (from config). */
  adapters?: EcssAdapter[];
  /**
   * Virtual module import specifier for the debug module.
   *
   * When set, `@debug` walkers are exported from a separate virtual ES
   * module (served by the Vite plugin at this URL) instead of being
   * wrapped with `new Function`. This eliminates `eval`-like code from
   * the generated bundle while keeping correct source-map attribution.
   *
   * The Vite plugin passes a display-path-relative specifier such as
   * `'/src/Btn.ecss?ecss-debug'`. When omitted, the transformer falls
   * back to the `new Function` approach (for non-Vite usage).
   */
  debugModuleId?: string;
  /** Default adapter `id` — fallback when `activeAdapter` is not set. */
  defaultAdapter?: string | null;
  /**
   * Absolute project root passed through to module-based adapters via
   * {@link AdapterInput.projectRoot}. Vite plugin populates this from
   * `config.root`; standalone callers may omit it.
   */
  projectRoot?: string;
  /**
   * When `true`, `@debug` statements emit a `console.log(...)` call at runtime
   * (each block compiles a debug walker function). When `false`, all
   * `@debug` nodes are stripped from the generated JS — no runtime cost,
   * no bundle impact.
   * @default false
   */
  enableDebug?: boolean;
  /**
   * Module specifier for the runtime import.
   * @default "virtual:ecss/runtime"
   */
  runtimeImport?: string;
  /**
   * When `true`, the generated JS imports `createBlockWithValidation` instead
   * of `createBlock`. Performs runtime type and presence checks on every call
   * and emits `console.warn(...)` for any violation. Render continues regardless.
   * @default false
   */
  runtimeValidation?: boolean;
  /**
   * Relative path (from the ghost `.d.ts` file) to the shared
   * `_ecss_shared.d.ts` file, e.g. `'../_ecss_shared.js'`.
   *
   * When provided, shared types (`_Unit`, `_UnitValue`, `_EcssResult`) are
   * imported from this path instead of being inlined in every declaration
   * file. Omit for standalone usage or tests.
   */
  sharedTypesPath?: string;
  /**
   * Original `.ecss` source text. Reserved for potential future use.
   * The per-block debug walker no longer embeds `sourcesContent`; instead
   * the browser fetches the `.ecss` file directly via `sources[0]`
   * (which Vite serves as an origin-relative URL). This avoids embedding
   * the full file content once per block in the bundle.
   */
  source?: string;
  /**
   * Path written into the per-block debug walker's `//# sourceURL`
   * comment and into the source map's `sources[0]` / `file` fields.
   *
   * Falls back to {@link BaseConfig.filePath} when omitted. Bundlers
   * should pass a path relative to the project root so absolute
   * developer paths (e.g. `/Users/alice/work/my-app/src/Btn.ecss`)
   * never leak into the production bundle.
   */
  sourceUrl?: string;
  /**
   * Virtual module import specifier for the validate module.
   *
   * When set alongside `runtimeValidation: true`, per-block validation
   * functions are exported from a separate virtual ES module (served by
   * the Vite plugin at this URL). Each function carries a source map
   * pointing `console.log` calls back to the originating `@param`
   * declaration in the `.ecss` file.
   *
   * The Vite plugin only passes this when `enableDebug: true` so that
   * source-mapped warnings are limited to development builds.
   *
   * When omitted, the transformer falls back to the runtime
   * `validateParams` function which uses {@link ecssWarn} without
   * source-map attribution.
   */
  validateModuleId?: string;
}

/** The three output artifacts produced by {@link transform}. */
export interface CompileResult {
  /** Plain CSS output with all conditional selectors expanded. */
  css: string;
  /**
   * Source code for the virtual debug module. Present only when
   * {@link CompileConfig.debugModuleId} is set, `enableDebug` is `true`,
   * and at least one block has reachable `@debug` statements.
   *
   * The Vite plugin caches this and serves it at the `debugModuleId` URL
   * so that DevTools can attribute `console.log` calls to the original
   * `.ecss` source lines without any `new Function` / eval.
   */
  debugModuleCode: string | null;
  /** TypeScript declaration file (`.d.ts`) for the helper object. */
  dts: string;
  /**
   * Auxiliary files contributed by the active adapter (e.g. generated
   * `.svelte` / `.astro` SFCs for module-based adapters). Empty / omitted
   * for inline adapters. The Vite plugin writes these to
   * `<projectRoot>/.ecss/<adapter.id>/<rel>/<basename>.ecss/<relPath>`.
   */
  files?: import('./adapter.js').AdapterFile[];
  /** ES module JS that exports a typed helper object. */
  js: string;
  /**
   * Symbol map for IDE go-to-definition navigation. Maps symbol names
   * (e.g. `'Button'`, `'ButtonParams.theme'`) to their source locations.
   *
   * Populated by `compileModule` so the TypeScript plugin can remap
   * definitions — including symbols from imported modules — back to their
   * originating `.ecss` files.
   *
   * Not populated by the low-level `compile()` function.
   */
  symbols?: import('./symbols.js').EcssSymbolMap;
  /**
   * Source code for the virtual validate module. Present only when
   * {@link CompileConfig.validateModuleId} is set, `runtimeValidation`
   * is `true`, and at least one block has params.
   *
   * The Vite plugin caches this and serves it at the `validateModuleId` URL
   * so that validation warnings carry source-map attribution pointing back
   * to the originating `@param` declaration in the `.ecss` file.
   */
  validateModuleCode: string | null;
}

/**
 * A boolean expression tree used in `@if` / `@elseif` conditions.
 *
 * - `var`        — variable is truthy (presence / runtime check): `--active`
 * - `literal`    — bare literal whose truthiness is folded statically by
 *                  the const-substitution pass (`@if (1)`, `@if (true)`).
 * - `not`        — logical negation: `!--active`
 * - `comparison` — equality / inequality: `--size == "lg"`, `--a == --b`
 * - `and`        — logical AND of two sub-expressions (`&&`)
 * - `or`         — logical OR  of two sub-expressions (`||`)
 * - `static`     — compile-time-resolved boolean. Produced by the
 *                  const-substitution pass when an entire sub-expression
 *                  reduces to a constant (e.g. `100px == 200px`, or a bare
 *                  `--const-name` whose truthiness can be evaluated).
 */
export type ConditionExpression =
  | { kind: 'and'; left: ConditionExpression; right: ConditionExpression }
  | {
      kind: 'comparison';
      left: Operand;
      op: ComparisonOperator;
      right: Operand;
    }
  | { kind: 'literal'; value: LiteralValue }
  | { kind: 'not'; expr: ConditionExpression }
  | { kind: 'or'; left: ConditionExpression; right: ConditionExpression }
  | { kind: 'static'; value: boolean }
  | { kind: 'var'; var: string };

/** `@const --name TYPE: literal;` — a lexically-scoped constant inlined at compile time. */
export interface ConstDecl {
  /** For enum-typed const: the referenced `@enum` name. */
  enumName?: string;
  /** Const name including the `--` prefix. */
  name: string;
  span: Span;
  value: LiteralValue;
  valueType: ValueType;
}

/** A CSS property–value pair where the value is a token sequence. */
export interface CssDeclaration {
  important: boolean;
  /** CSS property name (e.g. `color`, `--custom-prop`). */
  property: string;
  span: Span;
  /**
   * Tokenised value. `ecss-var` tokens reference `@param` or `@const` names
   * (without `var()`); `raw` tokens are pass-through CSS text fragments
   * (including native `var(--x)` calls).
   */
  valueTokens: DeclValueToken[];
}

/** A CSS qualified rule (selector + body) inside a block or at top level. */
export interface CssQualifiedRule {
  body: BlockItem[];
  selector: string;
  span: Span;
}

/** A raw at-rule that the transformer passes through verbatim. */
export interface CssRawAtRule {
  /** Present for block at-rules (`@media`, `@supports`, …), absent for statement at-rules. */
  block?: string;
  /** At-rule name without the `@` sigil (e.g. `media`, `keyframes`). */
  name: string;
  /** Everything between the at-rule name and the block or semicolon. */
  prelude: string;
  span: Span;
}

/**
 * One argument of a `@debug` statement.
 *
 * The discriminant `kind` is `'literal'` for typed literal values and
 * `'var'` for `--ident` references. The shape mirrors the napi-rs object
 * generated from `packages/parser/src/ast.rs::DebugArg` — fields are
 * optional and present according to `kind`.
 */
export interface DebugArg {
  kind: 'literal' | 'var';
  /** Present when `kind === 'literal'`. */
  literal?: LiteralValue;
  span: Span;
  /** Present when `kind === 'var'`: variable name including the `--` prefix. */
  varName?: string;
}

/**
 * A `@debug arg1, arg2, ...;` statement. Carries an ordered list of
 * arguments (typed literals or `--ident` references) for runtime
 * `console.log` output when `enableDebug` is enabled.
 */
export interface DebugStmt {
  args: DebugArg[];
  span: Span;
}

/** One token in a CSS declaration value. */
export interface DeclValueToken {
  kind: 'ecss-var' | 'raw';
  /** For `ecss-var`: the variable name including `--` prefix. */
  name?: string;
  /** For `raw`: a pass-through CSS text fragment. */
  text?: string;
}

/** Options for standalone `.d.ts` generation via {@link generateDts}. */
export interface DtsConfig extends BaseConfig {
  /**
   * The adapter `id` to activate for this DTS generation.
   * When `null` / `undefined`, all registered adapters contribute types.
   */
  activeAdapter?: string | null;
  /** Registered framework adapters (from config). */
  adapters?: EcssAdapter[];
  /** Default adapter `id` — fallback when `activeAdapter` is not set. */
  defaultAdapter?: string | null;
  /**
   * Absolute project root passed through to module-based adapters via
   * {@link AdapterInput.projectRoot}. Vite plugin populates this from
   * `config.root`; standalone callers may omit it.
   */
  projectRoot?: string;
  /**
   * Relative path (from the ghost `.d.ts` file) to the shared
   * `_ecss_shared.d.ts` file, e.g. `'../_ecss_shared.js'`.
   *
   * When provided, shared types (`_Unit`, `_UnitValue`, `_EcssResult`) are
   * imported from this path instead of being inlined in every declaration
   * file. Omit for standalone usage or tests.
   */
  sharedTypesPath?: string;
}

/** A single top-level rule in an ECSS stylesheet. */
export type EcssRule =
  | { kind: 'at-rule'; atRule: CssRawAtRule }
  | { kind: 'block'; block: BlockDecl }
  | { kind: 'const'; constDecl: ConstDecl }
  | { kind: 'enum'; enumDecl: EnumDecl }
  | { kind: 'import'; importDecl: ImportDecl }
  | { kind: 'qualified-rule'; qualifiedRule: CssQualifiedRule };

/** Root node returned by the parser. */
export interface EcssStylesheet {
  /** All top-level rules in document order. */
  rules: EcssRule[];
}

/** `@element Name { ...body... }` — a named sub-element inside a `@block`. */
export interface ElementDecl {
  /** Body items (no `@param`, no nested `@element` allowed). */
  body: BlockItem[];
  /** PascalCase element name. */
  name: string;
  span: Span;
}

/** `@enum Name { values: "a", "b"; }` — a string-valued enumeration. */
export interface EnumDecl {
  /**
   * Concatenated leading comments (line, block, JSDoc) attached to this
   * declaration. Emitted as JSDoc on `type _Enum<Name>` in the generated DTS.
   */
  docComment?: string;
  /** Optional parent enum name from `@enum Name extends Parent { ... }`. */
  extends?: string;
  /** PascalCase identifier used to reference this enum from `@param` / `@const` types. */
  name: string;
  span: Span;
  /** Ordered list of allowed string values. */
  values: string[];
}

/** Map from `@enum` name to its `docComment` (when one was attached). */
export interface EnumDocs {
  [name: string]: string | undefined;
}

/** Map from `@enum` name to its list of allowed string values. */
export interface EnumMap {
  [name: string]: string[];
}

/** `@external Block, Block.Element { ...body... }` — applies styles to a
 * descendant block (or element) selector within the current block context.
 * The `@external` itself does not create new elements or params; it only
 * shifts the CSS selector context.
 */
export interface ExternalDecl {
  /** Body items (no `@param` allowed). */
  body: BlockItem[];
  span: Span;
  /** One or more targets (block or block.element references). */
  targets: ExternalTarget[];
}

/** One target in an `@external` prelude: `BlockName` or `BlockName.ElementName`. */
export interface ExternalTarget {
  /** PascalCase block name. */
  blockName: string;
  /** Optional PascalCase element name (from `Block.ElementName` syntax). */
  elementName?: string;
  span: Span;
}

/** An `@if` / `@elseif` / `@else` chain. */
export interface IfChain {
  elseBody?: BlockItem[];
  elseIfClauses: IfClause[];
  ifClause: IfClause;
  span: Span;
}

/** A single `@if` or `@elseif` branch. */
export interface IfClause {
  body: BlockItem[];
  /** Boolean condition expression that guards this branch. */
  condition: ConditionExpression;
  span: Span;
}

/**
 * An ECSS module-import declaration (not a native CSS `@import`).
 *
 * - `kind === 'named'`     → `@import { Foo, Bar as Baz } from './file.ecss';`
 * - `kind === 'namespace'` → `@import * from './file.ecss';`
 */
export interface ImportDecl {
  kind: 'named' | 'namespace';
  /** Raw source path as written in the ECSS source. */
  source: string;
  span: Span;
  /** Named specifiers (empty for namespace imports). */
  specifiers: ImportSpecifier[];
}

/** A single specifier inside `@import { ... }`. */
export interface ImportSpecifier {
  /** Name as it appears in the source module (e.g. `Button` or `--my-color`). */
  imported: string;
  /** Local binding in the importing file (equals `imported` when no `as` clause). */
  local: string;
  span: Span;
}

/** Discriminant for primitive literal kinds. */
export type LiteralKind =
  | 'boolean'
  | 'color'
  | 'null'
  | 'number'
  | 'string'
  | 'unit';

/** A typed literal value (param default, const value, comparison RHS). */
export interface LiteralValue {
  boolean?: boolean;
  /**
   * For `kind === 'color'`: the canonical (lower-cased + hex-normalised)
   * textual representation of the color literal, e.g. `'#ffffff'` or
   * `'rgb(0 0 0 / 0.5)'`.
   */
  color?: string;
  kind: LiteralKind;
  number?: number;
  /**
   * Source location of the literal token, when known. Absent for literals
   * synthesised by the const-substitution pass (no source position).
   */
  span?: Span;
  string?: string;
  unitSuffix?: string;
}

/** Right-hand side of a comparison: a typed literal or a variable reference. */
export type Operand =
  | { kind: 'literal'; value: LiteralValue }
  | { kind: 'var'; var: string };

/** A single `@param --name TYPE: default;` declaration. */
export interface ParamDecl {
  /** Default literal value applied when the caller omits the argument. */
  defaultValue?: LiteralValue;
  /**
   * Concatenated leading comments attached to this `@param` declaration.
   * Emitted as JSDoc on the field in the generated `<Block>Params` interface.
   */
  docComment?: string;
  /** For `paramType === 'enum'`: the referenced `@enum` name. */
  enumName?: string;
  /** Parameter name including the `--` prefix (e.g. `--is-active`). */
  name: string;
  /** When `true`, the param has no required default and resolves to `null`. */
  optional: boolean;
  /** Param value type. */
  paramType: ValueType;
  span: Span;
}

/** A fully-resolved `@block` ready for code generation. */
export interface ResolvedBlock {
  /** Body items from the original `@block`, after const substitution. */
  body: BlockItem[];
  /** Generated CSS class name (after applying the class template). */
  className: string;
  /**
   * Concatenated leading comments attached to the original `@block` declaration.
   * Forwarded from `BlockDecl.docComment`; emitted as JSDoc by the DTS emitter
   * and (when present) by framework adapters.
   */
  docComment?: string;
  /**
   * Unique elements declared with `@element` inside this block, in first-
   * appearance order. Multiple `@element Foo { … }` occurrences with the
   * same name share one entry here; their CSS bodies are merged by the
   * cascade (all emitted under the same class).
   */
  elements: ResolvedElement[];
  /** Parent block name from `extends`, if this block inherits from another. */
  extends?: string;
  /**
   * Short hash segment extracted from `className`.
   * Used to build `data-e-<hash>-<param>` data attributes.
   */
  hash: string;
  /**
   * CSS class names of all ancestor blocks, ordered from root to direct parent.
   * Joined with the block's own `className` to form the full `c` string in the
   * runtime descriptor (e.g. `'BaseButton-xxx Button-yyy'`).
   */
  inheritedClassNames: string[];
  /**
   * Names of `@element`s inherited from parent blocks. Used when collecting
   * elements from the child body to avoid creating duplicate entries.
   */
  inheritedElementNames: Set<string>;
  /** Original identifier from the ECSS source. */
  name: string;
  /**
   * Original names (with `--` prefix) of parameters declared directly in this
   * block (not inherited). Used by the CSS emitter to skip re-emitting
   * inherited parameter defaults in the child's base rule.
   */
  ownParamNames: Set<string>;
  /** Resolved parameter descriptors in declaration order. */
  params: ResolvedParam[];
  /** Source location of the `@block` declaration in the `.ecss` file. */
  span: Span;
  /** Synthetic conditions that require runtime evaluation (`param == param`). */
  synthetics: SyntheticCondition[];
}

/** A resolved `@element` inside a `@block`. */
export interface ResolvedElement {
  /** Generated CSS class name (same template as the block). */
  className: string;
  /** Short hash extracted from `className` (for source-map / debug uses). */
  hash: string;
  /** Original PascalCase element name. */
  name: string;
  /** Source location of the first `@element Name` declaration in the `.ecss` file. */
  span: Span;
}

/** A fully-resolved parameter of a `@block`. */
export interface ResolvedParam {
  /**
   * Data attribute name set on the host element (e.g. `data-e-abc123-is-active`),
   * present only for params used in `@if` conditions (boolean / enum literal compares).
   */
  attrName: string | null;
  /** camelCase JS property name (e.g. `isActive`). */
  camelName: string;
  /**
   * Block-scoped CSS custom-property name written to `element.style` and read
   * back via `var(...)` in generated CSS (e.g. `--e-a1b2c3-is-active`).
   *
   * Prefixed with the block hash to avoid colliding with same-named vars from
   * parent components that would otherwise inherit through the CSS cascade.
   */
  cssVarName: string;
  /** Typed default value applied when the caller omits the argument. */
  defaultValue: LiteralValue | null;
  /**
   * Concatenated leading comments attached to the original `@param` declaration.
   * Emitted as JSDoc on the field of `<Block>Params` interface in the DTS.
   */
  docComment?: string;
  /** For enum params: the referenced `@enum` name. */
  enumName?: string;
  /** For enum params: the allowed string values from the referenced enum. */
  enumValues?: string[];
  /** Whether the param was declared with `?` (defaults to `null` and accepts `null`). */
  optional: boolean;
  /** Raw parameter name as written in ECSS (e.g. `--is-active`). */
  originalName: string;
  /**
   * Short hash of the block that originally declared this param.
   * Inherited params preserve the declaring block's hash so CSS attribute
   * selectors and runtime data-attribute names stay consistent across the
   * inheritance chain.
   */
  ownerHash: string;
  /** Source location of the `@param` declaration in the `.ecss` file. */
  span: Span;
  /** Param value type. */
  type: ValueType;
}

/** Source location of an AST node, 1-based lines and 0-based columns. */
export interface Span {
  /** 0-based start column. */
  column: number;
  /** 0-based end column (exclusive). */
  endColumn: number;
  /** 1-based end line (inclusive). */
  endLine: number;
  /** 1-based start line. */
  line: number;
}

/** A `param == param` (or `!=`) condition compiled to a synthetic data attribute. */
export interface SyntheticCondition {
  /** Generated data attribute set by the runtime when the condition holds. */
  attrName: string;
  /** Stable id within the block (`c0`, `c1`, …). */
  id: string;
  /** camelCase name of the left operand param. */
  leftCamel: string;
  /** Comparison operator. */
  op: ComparisonOperator;
  /** camelCase name of the right operand param. */
  rightCamel: string;
}

/** Param / const value type. `'enum'` is a reference to an `@enum` declaration. */
export type ValueType = LiteralKind | 'enum';
