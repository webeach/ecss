import { CodeBuilder } from './codegen/builder';
import type { EcssConfig } from './config';
import { literalToCss } from './const-substitution';
import { applyCssAliases } from './module-resolver';
import { stripDashes } from './naming';
import {
  buildSelector,
  conditionToSelector,
  findParamByOriginalName,
} from './selector';
import type {
  BlockItem,
  ConditionExpression,
  CssDeclaration,
  CssQualifiedRule,
  CssRawAtRule,
  EcssStylesheet,
  ElementDecl,
  EnumMap,
  ExternalDecl,
  IfChain,
  ResolvedBlock,
  ResolvedParam,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/** A flat CSS rule ready to be serialised. */
interface CssRule {
  declarations: SerialisedDecl[];
  selector: string;
}

/** Contextual state threaded through recursive body emission. */
interface EmitContext {
  block: ResolvedBlock;
  /** All resolved blocks keyed by name — used to look up @external targets. */
  blocksByName: Map<string, ResolvedBlock>;
  conditionSelector: string;
  enums: EnumMap;
  /** Param `--name` → block-scoped CSS var (`--e-<hash>-name`). */
  paramVars: ParamVarMap;
  selectorContext: string;
}

/**
 * Lookup table from author-facing `--name` to the block-scoped CSS variable
 * (e.g. `--e-<hash>-name`) used in generated CSS. Empty when emitting a
 * top-level rule that has no enclosing block.
 */
type ParamVarMap = Map<string, string>;

/** A declaration whose value has already been stringified to plain CSS text. */
interface SerialisedDecl {
  important: boolean;
  property: string;
  value: string;
}

/**
 * Result of detecting an `@if`/`@elseif` chain that compares the same enum
 * param against distinct literal values. Used by `resolveElseSelector` to
 * emit a positive match on the remaining enum values instead of negating every
 * previous condition.
 */
interface SingleEnumChain {
  /** Enum values already matched by the preceding `@if`/`@elseif` clauses. */
  coveredValues: string[];
  /** Original name (with `--`) of the enum param being compared. */
  paramName: string;
}

/** Optional extra options for `emitCss`. */
export interface EmitCssOptions {
  /**
   * Path aliases to apply to native CSS `@import` URLs.
   * Resolved from `configDir`.
   */
  config?: EcssConfig;
  /** Absolute path of the config directory. */
  configDir?: string;
  /** Absolute path of the source file (for relative alias resolution). */
  filePath?: string;
  /**
   * Absolute paths of `.css` files from `globalImports` to prepend as
   * CSS `@import` statements at the top of the output.
   */
  globalCssImports?: string[];
}

// ─── Internal ─────────────────────────────────────────────────────────────────

const EMPTY_PARAM_MAP: ParamVarMap = new Map();

// Block base rule: param defaults + unconditional declarations.

/**
 * Emits the declarations for the base `.BlockName-hash {}` rule:
 *   - Default `--param: value;` declarations for every non-optional param.
 *   - All unconditional CSS declarations from the block body (those not
 *     wrapped in `@if`/qualified-rule).
 *
 * Note: nested qualified rules and `@if` chains are handled by
 * {@link emitBlockBody} and emitted as separate selectors.
 */
function collectBaseDeclarations(
  block: ResolvedBlock,
  paramVars: ParamVarMap,
): SerialisedDecl[] {
  const declarations: SerialisedDecl[] = [];

  // Param defaults first so author overrides win the cascade.
  // For blocks that inherit from a parent, only emit defaults for OWN params —
  // inherited params have their defaults emitted by the parent's base rule.
  const hasInheritance = block.inheritedClassNames.length > 0;

  for (const param of block.params) {
    if (hasInheritance && !block.ownParamNames.has(param.originalName)) {
      continue;
    }
    const defaultDecl = paramDefaultDecl(param);
    if (defaultDecl) {
      declarations.push(defaultDecl);
    }
  }

  for (const item of block.body) {
    if (item.kind === 'declaration') {
      declarations.push(serialiseDeclaration(item.declaration, paramVars));
    }
  }

  return declarations;
}

function paramDefaultDecl(param: ResolvedParam): SerialisedDecl | null {
  if (!param.defaultValue || param.defaultValue.kind === 'null') {
    // Optional / null-defaulted params don't get an explicit default; the var
    // simply remains unset and `var(--e-<hash>-name)` falls through to the
    // implicit initial.
    return null;
  }
  // `literalToCss` handles CSS quoting for string/enum defaults so the var
  // substitution behaves consistently with the runtime path.
  return {
    property: param.cssVarName,
    value: literalToCss(param.defaultValue),
    important: false,
  };
}

function buildParamVarMap(block: ResolvedBlock): ParamVarMap {
  const map: ParamVarMap = new Map();

  for (const param of block.params) {
    map.set(param.originalName, param.cssVarName);
  }

  return map;
}

// Block body recursion: conditional + nested rules only.

/**
 * Emits CSS rules from a block body.
 *
 * Declarations are buffered and flushed on selector boundaries so consecutive
 * declarations under the same selector merge into a single CSS rule.
 *
 * When `attachDeclarationsToBaseRule` is `true` (the top-level call from
 * `emitCss`), unconditional declarations at the base context are skipped
 * because the caller has already emitted them via the base rule. Every
 * nested call (`@if` branch, `@element`, `@external`, qualified-rule
 * descent) flips it back to `false` so declarations land in the active
 * selector regardless of how the chain folded.
 */
function emitBlockBody(
  items: BlockItem[],
  ctx: EmitContext,
  attachDeclarationsToBaseRule = false,
): CssRule[] {
  const rules: CssRule[] = [];
  const buffer: SerialisedDecl[] = [];

  const flush = (): void => {
    if (buffer.length === 0) {
      return;
    }

    const selector = buildSelector(
      ctx.selectorContext,
      ctx.block.className,
      ctx.conditionSelector,
    );
    rules.push({ declarations: [...buffer], selector });
    buffer.length = 0;
  };

  for (const item of items) {
    switch (item.kind) {
      case 'declaration': {
        if (attachDeclarationsToBaseRule) {
          // Already handled by the base rule.
          break;
        }
        buffer.push(serialiseDeclaration(item.declaration, ctx.paramVars));
        break;
      }
      case 'qualified-rule': {
        flush();

        const rule = item.qualifiedRule;

        rules.push(
          ...emitBlockBody(rule.body, {
            ...ctx,
            selectorContext: resolveNestedSelector(
              ctx.selectorContext,
              rule.selector,
            ),
          }),
        );
        break;
      }
      case 'if-chain': {
        flush();
        rules.push(...emitIfChain(item.ifChain, ctx));
        break;
      }
      case 'element': {
        flush();
        rules.push(...emitElement(item.element, ctx));
        break;
      }
      case 'external': {
        flush();
        rules.push(...emitExternal(item.external, ctx));
        break;
      }
      case 'at-rule':
      case 'const': {
        // @const is stripped by const-substitution pass; raw at-rules inside
        // block bodies are not yet supported.
        break;
      }
    }
  }

  flush();

  return rules;
}

// @if chain emission.

function emitIfChain(chain: IfChain, ctx: EmitContext): CssRule[] {
  const rules: CssRule[] = [];
  const allClauses = [chain.ifClause, ...chain.elseIfClauses];

  // Once a `static-true` clause is encountered every subsequent clause
  // (including the @else body) becomes unreachable.
  let elseReachable = true;
  // Conditions that survive const-folding; used to compute the `@else`
  // exhaustiveness selector. Static-false clauses contribute nothing here
  // because they can never be true.
  const liveConditions: ConditionExpression[] = [];

  for (const clause of allClauses) {
    if (clause.condition.kind === 'static') {
      if (clause.condition.value) {
        // Always-true: emit the body without an extra qualifier.
        rules.push(...emitBlockBody(clause.body, ctx));
        elseReachable = false;
        break;
      }
      // Always-false: skip this clause entirely.
      continue;
    }

    liveConditions.push(clause.condition);

    const conditionSelector = conditionToSelector(clause.condition, ctx.block);
    const newCtx: EmitContext = {
      ...ctx,
      conditionSelector: ctx.conditionSelector + conditionSelector,
    };

    rules.push(...emitBlockBody(clause.body, newCtx));
  }

  if (elseReachable && chain.elseBody) {
    if (liveConditions.length === 0) {
      // No surviving preceding conditions → @else is unconditional.
      rules.push(...emitBlockBody(chain.elseBody, ctx));
    } else {
      const elseSelector = resolveElseSelector(liveConditions, ctx);

      if (elseSelector) {
        const newCtx: EmitContext = {
          ...ctx,
          conditionSelector: ctx.conditionSelector + elseSelector,
        };

        rules.push(...emitBlockBody(chain.elseBody, newCtx));
      }
    }
  }

  return rules;
}

// @element emission.

/**
 * Emits CSS for a single `@element Name { ... }` occurrence.
 *
 * The element class is appended as a descendant of the current selector
 * context so that:
 *   - At block root (`selectorContext = '&'`):
 *       `.Block-hash .Element-hash { ... }`
 *   - Inside `&:hover { @element Text { ... } }`:
 *       `.Block-hash:hover .Text-hash { ... }`
 *   - Inside `@if (condition) { @element Icon { ... } }`:
 *       `.Block-hash[data-attr] .Icon-hash { ... }`
 *   - `@element Text { &:hover { ... } }`:
 *       `.Block-hash .Text-hash:hover { ... }`
 *
 * The current `conditionSelector` is preserved so that nested `@if` chains
 * inside the element body stack conditions correctly.
 */
function emitElement(element: ElementDecl, ctx: EmitContext): CssRule[] {
  const resolved = ctx.block.elements.find(
    (elem) => elem.name === element.name,
  );

  if (!resolved) {
    // Should never happen if resolveBlocks ran first.
    return [];
  }

  // Extend the current selectorContext by appending the element class as a
  // descendant. This preserves any existing qualified-rule nesting (e.g.
  // `&:hover`) so that `buildSelector` still works correctly when emitting
  // declarations inside the element body.
  const elementSelectorContext = `${ctx.selectorContext} .${resolved.className}`;

  return emitBlockBody(element.body, {
    ...ctx,
    selectorContext: elementSelectorContext,
  });
}

// @external emission.

/**
 * Emits CSS for an `@external Block, Block.Element { ... }` occurrence.
 *
 * Each target produces a descendant selector prefix by appending the target
 * block's class (and optionally its element class) to the current selector
 * context. When multiple targets are present they are joined with `, ` to
 * form a single CSS rule with a multi-selector.
 *
 * The current block's params, elements, and conditions are NOT changed —
 * `@external` only shifts the selector context.
 *
 * Examples (inside `.bar` context):
 *   - `@external Foo { ... }`          → `.bar .foo { ... }`
 *   - `@external Foo.Text { ... }`     → `.bar .foo .foo-text { ... }`
 *   - `@external A, B.Icon { ... }`    → `.bar .a, .bar .b .b-icon { ... }`
 *   - `&:hover { @external Foo { } }` → `.bar:hover .foo { ... }`
 */
function emitExternal(external: ExternalDecl, ctx: EmitContext): CssRule[] {
  const prefixes = external.targets
    .map((target) => {
      const targetBlock = ctx.blocksByName.get(target.blockName);

      if (!targetBlock) {
        // Should have been caught by semantic validation; skip defensively.
        return null;
      }

      let prefix = `${ctx.selectorContext} .${targetBlock.className}`;

      if (target.elementName) {
        const resolvedEl = targetBlock.elements.find(
          (element) => element.name === target.elementName,
        );

        if (resolvedEl) {
          prefix += ` .${resolvedEl.className}`;
        }
      }

      return prefix;
    })
    .filter((prefix): prefix is string => prefix !== null);

  if (prefixes.length === 0) {
    return [];
  }

  // Join multiple target prefixes with `, ` so that all targets share one
  // CSS declaration block (`.bar .a, .bar .b .c { ... }`).
  const combinedContext = prefixes.join(', ');

  return emitBlockBody(external.body, {
    ...ctx,
    selectorContext: combinedContext,
  });
}

// @else exhaustiveness optimisation.

function resolveElseSelector(
  previousConditions: ConditionExpression[],
  ctx: EmitContext,
): string | null {
  const singleEnum = extractSingleEnumChain(previousConditions);

  if (singleEnum) {
    const { paramName, coveredValues } = singleEnum;
    const param = findParamByOriginalName(ctx.block, paramName);

    if (param?.enumValues) {
      const remaining = param.enumValues.filter(
        (value) => !coveredValues.includes(value),
      );
      // Use the param's attrName (which may carry an ancestor's hash for
      // inherited params) rather than always building from block.hash.
      const bare = stripDashes(paramName);
      const attrBase = param.attrName ?? `data-e-${ctx.block.hash}-${bare}`;

      if (remaining.length === 1) {
        return `[${attrBase}="${remaining[0]}"]`;
      }

      if (remaining.length > 1) {
        const inner = remaining
          .map((value) => `[${attrBase}="${value}"]`)
          .join(', ');

        return `:is(${inner})`;
      }

      // remaining.length === 0 → @else is unreachable; emit nothing.
      return null;
    }
  }

  // Fallback: negate every covered condition.
  return previousConditions
    .map((condition) => `:not(${conditionToSelector(condition, ctx.block)})`)
    .join('');
}

/** Detects an `@if`/`@elseif` chain that compares the same enum param to literals. */
function extractSingleEnumChain(
  conditions: ConditionExpression[],
): SingleEnumChain | null {
  let paramName: string | null = null;
  const coveredValues: string[] = [];

  for (const condition of conditions) {
    if (condition.kind !== 'comparison' || condition.op !== '==') {
      return null;
    }
    // Optimisation only applies to `param == "literal"` after const-folding.
    if (condition.left.kind !== 'var') {
      return null;
    }
    if (
      condition.right.kind !== 'literal' ||
      condition.right.value.kind !== 'string'
    ) {
      return null;
    }
    if (paramName === null) {
      paramName = condition.left.var;
    } else if (condition.left.var !== paramName) {
      return null;
    }
    coveredValues.push(condition.right.value.string!);
  }

  return paramName ? { paramName, coveredValues } : null;
}

// Nested selector resolution.

function resolveNestedSelector(
  currentContext: string,
  nestedSelector: string,
): string {
  if (nestedSelector.includes('&')) {
    return nestedSelector.replaceAll('&', currentContext);
  }
  return `${currentContext} ${nestedSelector}`;
}

// Declaration serialisation.

/**
 * Serialises a CSS declaration into plain CSS text by joining its value tokens.
 *
 * `ecss-var` tokens (which at this point can only be `@param` references —
 * `@const` references were inlined by the const-substitution pass) become
 * `var(--e-<hash>-name)` calls. The `paramVars` lookup maps the author-facing
 * name to the block-scoped CSS variable; for top-level rules the map is empty
 * and the original name is preserved as a defensive fallback.
 */
function serialiseDeclaration(
  decl: CssDeclaration,
  paramVars: ParamVarMap,
): SerialisedDecl {
  const value = decl.valueTokens
    .map((token) => {
      if (token.kind === 'ecss-var') {
        const scoped = paramVars.get(token.name!);

        return `var(${scoped ?? token.name!})`;
      }
      return token.text ?? '';
    })
    .join('')
    .trim();

  return {
    property: decl.property,
    value,
    important: decl.important,
  };
}

// Top-level pass-through.

function emitTopLevelQualifiedRule(rule: CssQualifiedRule): string {
  const declarations = rule.body
    .filter(
      (item): item is Extract<BlockItem, { kind: 'declaration' }> =>
        item.kind === 'declaration',
    )
    .map((item) => serialiseDeclaration(item.declaration, EMPTY_PARAM_MAP));

  return formatRule({ selector: rule.selector, declarations: declarations });
}

function emitRawAtRule(rule: CssRawAtRule, options?: EmitCssOptions): string {
  // Apply path aliases to native CSS @import statement URLs.
  if (
    rule.name === 'import' &&
    !rule.block &&
    options?.config &&
    options.filePath &&
    options.configDir
  ) {
    const prelude = rewriteImportPrelude(
      rule.prelude,
      options.filePath,
      options.config,
      options.configDir,
    );

    return `@${rule.name} ${prelude};\n`;
  }

  if (rule.block) {
    return `@${rule.name} ${rule.prelude} ${rule.block}\n`;
  }

  return `@${rule.name} ${rule.prelude};\n`;
}

/**
 * Rewrite the URL inside a native CSS `@import` prelude by applying aliases.
 * The prelude may be `'./path.css'`, `"./path.css"`, or `url('./path.css')`.
 * We extract the URL string, apply aliases, then reconstruct the prelude.
 */
function rewriteImportPrelude(
  prelude: string,
  filePath: string,
  config: EcssConfig,
  configDir: string,
): string {
  const trimmed = prelude.trimStart();
  // Match quoted string (possibly followed by media queries etc.)
  const match = /^(['"])(.*?)\1(.*)$/s.exec(trimmed);

  if (match) {
    const [, quote, url, rest] = match;
    const rewritten = applyCssAliases(url, filePath, config, configDir);

    return `${quote}${rewritten}${quote}${rest}`;
  }

  // Match url(...)
  const urlMatch = /^url\((['"]?)(.*?)\1\)(.*)$/is.exec(trimmed);

  if (urlMatch) {
    const [, quote, url, rest] = urlMatch;
    const rewritten = applyCssAliases(url, filePath, config, configDir);

    return `url(${quote}${rewritten}${quote})${rest}`;
  }

  return prelude;
}

// Formatting.

function formatRule(rule: CssRule): string {
  const declarations = rule.declarations
    .map(
      (decl) =>
        `  ${decl.property}: ${decl.value}${decl.important ? ' !important' : ''};`,
    )
    .join('\n');
  return `${rule.selector} {\n${declarations}\n}\n`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates plain CSS output from a parsed (and const-substituted) ECSS stylesheet.
 *
 * Pipeline:
 *   1. Top-level qualified rules and raw at-rules are serialised verbatim.
 *   2. Each `@block` is emitted as:
 *      - A base rule with default `--param` CSS variables and unconditional
 *        declarations.
 *      - A series of conditional rules built from `@if` chains.
 *
 * @param ast            Parsed ECSS stylesheet (after const substitution).
 * @param resolvedBlocks Pre-resolved block descriptors from the transform phase.
 * @param enums          Enum → values lookup map (for `@else` exhaustiveness).
 * @param blocksByName   All resolved blocks keyed by name — used to resolve
 *                       `@external` target selectors.
 * @param options        Optional CSS emission options (alias rewriting, global imports).
 */
export function emitCss(
  ast: EcssStylesheet,
  resolvedBlocks: ResolvedBlock[],
  enums: EnumMap,
  blocksByName: Map<string, ResolvedBlock>,
  options?: EmitCssOptions,
): string {
  // CodeBuilder is used here purely for stylistic uniformity with the JS / DTS
  // emitters; CSS sourcemaps are not produced by this pipeline so every chunk
  // is appended with a `null` mapping slot.
  const codeBuilder = new CodeBuilder();

  // Inject global CSS imports at the very top.
  if (options?.globalCssImports && options.globalCssImports.length > 0) {
    for (const absPath of options.globalCssImports) {
      codeBuilder.line(`@import ${JSON.stringify(absPath)};\n`);
    }
  }

  // Pass 1: top-level rules that pass through as-is.
  for (const rule of ast.rules) {
    switch (rule.kind) {
      case 'block':
      case 'enum':
      case 'const':
      case 'import':
        // Handled separately or stripped by const substitution.
        break;
      case 'qualified-rule': {
        codeBuilder.line(emitTopLevelQualifiedRule(rule.qualifiedRule));
        break;
      }
      case 'at-rule': {
        codeBuilder.line(emitRawAtRule(rule.atRule, options));
        break;
      }
    }
  }

  // Pass 2: expand each @block into a base rule + conditional rules.
  for (const block of resolvedBlocks) {
    const paramVars = buildParamVarMap(block);
    const ctx: EmitContext = {
      selectorContext: '&',
      conditionSelector: '',
      block,
      enums,
      paramVars,
      blocksByName,
    };

    const baseDecls = collectBaseDeclarations(block, paramVars);

    if (baseDecls.length > 0) {
      codeBuilder.line(
        formatRule({
          selector: `.${block.className}`,
          declarations: baseDecls,
        }),
      );
    }

    const conditionalRules = emitBlockBody(block.body, ctx, true);

    for (const conditionalRule of conditionalRules) {
      codeBuilder.line(formatRule(conditionalRule));
    }
  }

  return codeBuilder.toSource();
}
