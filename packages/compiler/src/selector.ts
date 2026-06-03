import { assertNever } from './assert';
import { stripDashes } from './naming';
import type {
  ComparisonOperator,
  ConditionExpression,
  LiteralValue,
  ResolvedBlock,
  ResolvedParam,
  SyntheticCondition,
} from './types';

// ─── Internal ─────────────────────────────────────────────────────────────────

/** Finds an already-registered synthetic, or returns `null`. */
function findSynthetic(
  block: ResolvedBlock,
  leftRaw: string,
  op: ComparisonOperator,
  rightRaw: string,
): SyntheticCondition | null {
  const leftCamel = paramRefToCamel(leftRaw, block);
  const rightCamel = paramRefToCamel(rightRaw, block);

  return (
    block.synthetics.find(
      (synthetic) =>
        synthetic.leftCamel === leftCamel &&
        synthetic.op === op &&
        synthetic.rightCamel === rightCamel,
    ) ?? null
  );
}

/**
 * Recursively flattens a left-associative OR expression tree into a flat array.
 *
 * The parser produces OR chains as nested binary nodes; flattening allows
 * `conditionToSelector` to emit a single `:is(a, b, c)` instead of
 * `:is(a, :is(b, c))`.
 */
function flattenOr(expression: ConditionExpression): ConditionExpression[] {
  if (expression.kind === 'or') {
    return [...flattenOr(expression.left), ...flattenOr(expression.right)];
  }

  return [expression];
}

/**
 * Returns the `data-e-…` attribute name for `paramName` on `block`.
 *
 * Prefers the param's pre-computed `attrName` when known so that inherited
 * params (whose `attrName` carries the original owner's hash) produce the
 * correct selector on a child block.
 */
function getAttrName(block: ResolvedBlock, paramName: string): string {
  const param = findParamByOriginalName(block, paramName);

  return param?.attrName ?? `data-e-${block.hash}-${stripDashes(paramName)}`;
}

/**
 * Stringifies a literal for inclusion inside an attribute value selector
 * (e.g. the `value` portion of `[attr="value"]`).
 *
 * Differs from `literalToCss`: strings here are NOT wrapped in CSS quotes
 * because the surrounding selector already supplies them.
 */
function literalToAttrString(literal: LiteralValue): string {
  switch (literal.kind) {
    case 'boolean':
      return literal.boolean ? 'true' : 'false';
    case 'color':
      // Color values reach the data attribute already in canonical form
      // (the runtime applies the same normalisation), so equality with the
      // CSS attribute selector behaves consistently with the source.
      return literal.color!;
    case 'null':
      return '';
    case 'number':
      return String(literal.number);
    case 'string':
      return literal.string!;
    case 'unit':
      return `${literal.number}${literal.unitSuffix}`;
    default:
      return assertNever(literal.kind, 'Unexpected literal kind');
  }
}

function paramRefToCamel(raw: string, block: ResolvedBlock): string {
  const found = findParamByOriginalName(block, raw);

  if (!found) {
    // Should never happen — semantic phase guarantees the ref resolves.
    throw new Error(`Param '${raw}' not found in block '${block.name}'.`);
  }

  return found.camelName;
}

/**
 * Emits the selector for a `==` / `!=` comparison expression. Extracted from
 * `conditionToSelector` for readability — the comparison case has the most
 * branches by far.
 */
function selectorForComparison(
  expression: Extract<ConditionExpression, { kind: 'comparison' }>,
  block: ResolvedBlock,
): string {
  // After const-substitution, the left operand is either a variable
  // (always a @param at this point — @const refs were inlined and
  // literal-on-left cases were either swapped or folded statically) or
  // a literal that survived because the right side is also a variable
  // (param-vs-literal-from-const). Defensively handle the latter by
  // swapping back so the param is on the left.
  let leftVar: string;
  let right = expression.right;

  if (expression.left.kind === 'var') {
    leftVar = expression.left.var;
  } else if (expression.right.kind === 'var') {
    leftVar = expression.right.var;
    right = expression.left;
  } else {
    // Two literals: should have been folded to a `static` clause already.
    throw new Error(
      `Internal: literal == literal comparison reached selector emission`,
    );
  }

  const attrName = getAttrName(block, leftVar);

  if (right.kind === 'var') {
    // Synthetic runtime-evaluated condition — must have been registered
    // by `registerSynthetic` in the priming phase before CSS emission.
    const synthetic = findSynthetic(block, leftVar, expression.op, right.var);

    if (!synthetic) {
      throw new Error(
        `Internal: synthetic not primed for '${leftVar} ${expression.op} ${right.var}'`,
      );
    }

    return `[${synthetic.attrName}]`;
  }

  const literal = right.value;

  // boolean / null literals collapse to attribute presence checks.
  if (literal.kind === 'boolean') {
    const present = literal.boolean === true;
    const presenceSelector = `[${attrName}]`;
    const isPositive = expression.op === '==' ? present : !present;

    return isPositive ? presenceSelector : `:not(${presenceSelector})`;
  }

  if (literal.kind === 'null') {
    const presenceSelector = `[${attrName}]`;
    const isPositive = expression.op === '!=';

    return isPositive ? presenceSelector : `:not(${presenceSelector})`;
  }

  // string / number / unit / enum: emit attribute value selector.
  const value = literalToAttrString(literal);

  if (expression.op === '!=') {
    return `:not([${attrName}="${value}"])`;
  }

  return `[${attrName}="${value}"]`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Builds the full CSS selector for a rule inside a `@block` body.
 *
 * If `selectorContext` contains `&`, each occurrence is replaced with the
 * combined base-class + condition selector (standard CSS nesting semantics).
 * Otherwise the condition selector is prepended and `selectorContext` is
 * appended as a descendant combinator.
 *
 * @param selectorContext   Current nested selector context (e.g. `'&'` at block root
 *                          or `'&:hover'` inside a qualified rule).
 * @param baseClass         The block's generated CSS class name (without the leading `.`).
 * @param conditionSelector Accumulated attribute-selector fragment from enclosing `@if`
 *                          chains (e.g. `'[data-e-abc-theme="dark"]'`). Empty string
 *                          at the block root.
 */
export function buildSelector(
  selectorContext: string,
  baseClass: string,
  conditionSelector: string,
): string {
  const replacement = `.${baseClass}${conditionSelector}`;

  if (selectorContext.includes('&')) {
    return selectorContext.replaceAll('&', replacement);
  }

  return `${replacement} ${selectorContext}`;
}

/**
 * Converts a condition expression tree into a CSS attribute-selector fragment.
 *
 * The generated selectors target `data-e-<hash>-<param>` attributes that are
 * set on the host element by the JS runtime helper.
 *
 * Mapping rules:
 *   - `and`        → concatenated selectors (both must match the same element)
 *   - `comparison` → see {@link selectorForComparison}
 *   - `literal`    → throw (should have been folded to `static`)
 *   - `not`        → `:not(<inner>)`
 *   - `or`         → `:is(<sel1>, <sel2>, …)`
 *   - `static`     → empty (true) or `:not(*)` (false, defensive)
 *   - `var`        → `[data-e-<hash>-<param>]`           (presence check)
 *
 * @param expression The condition expression tree to convert.
 * @param block      The resolved block whose param metadata (attr names, hashes)
 *                   are used when building data-attribute selectors.
 */
export function conditionToSelector(
  expression: ConditionExpression,
  block: ResolvedBlock,
): string {
  switch (expression.kind) {
    case 'and':
      return (
        conditionToSelector(expression.left, block) +
        conditionToSelector(expression.right, block)
      );
    case 'comparison':
      return selectorForComparison(expression, block);
    case 'literal':
      // Should be folded to `static` by const-substitution — handle
      // defensively just in case.
      throw new Error(
        `Internal: bare literal condition reached selector emission`,
      );
    case 'not':
      return `:not(${conditionToSelector(expression.expr, block)})`;
    case 'or': {
      const parts = flattenOr(expression);
      const inner = parts
        .map((part) => conditionToSelector(part, block))
        .join(', ');

      return `:is(${inner})`;
    }
    case 'static':
      // Static-true clauses receive no extra qualifier — declarations end up
      // attached to the plain base selector. Static-false clauses are
      // filtered out by the css-emitter before reaching this point; we still
      // emit a never-matching guard defensively so a stray call cannot leak
      // declarations into the base rule.
      return expression.value ? '' : ':not(*)';
    case 'var':
      return `[${getAttrName(block, expression.var)}]`;
    default:
      return assertNever(expression, 'Unexpected condition kind');
  }
}

/**
 * Looks up a resolved param by its **author-facing** original name (with the
 * leading `--`). Returns `undefined` when the param is not declared on
 * `block` (own or inherited).
 *
 * Exported so other emitters share the same lookup logic instead of inlining
 * `.find((param) => param.originalName === …)` at every call site.
 *
 * @param block        The resolved block to search (own + inherited params).
 * @param originalName The raw param name as written in ECSS (e.g. `'--is-active'`).
 */
export function findParamByOriginalName(
  block: ResolvedBlock,
  originalName: string,
): ResolvedParam | undefined {
  return block.params.find((param) => param.originalName === originalName);
}

/**
 * Registers a synthetic `param == param` condition on `block` if one with the
 * same operands and operator does not already exist. Synthetic conditions are
 * deduplicated so that repeated `--a == --b` references share the same data
 * attribute and runtime evaluation.
 *
 * Must be called during the priming phase (before CSS emission) so that
 * `conditionToSelector` can look up the pre-registered synthetic without
 * mutating `block`.
 *
 * @param block    The resolved block to register the synthetic on.
 * @param leftRaw  Raw (original-name) of the left-hand param operand.
 * @param op       Comparison operator (`'=='` or `'!='`).
 * @param rightRaw Raw (original-name) of the right-hand param operand.
 */
export function registerSynthetic(
  block: ResolvedBlock,
  leftRaw: string,
  op: ComparisonOperator,
  rightRaw: string,
): void {
  if (findSynthetic(block, leftRaw, op, rightRaw)) {
    return;
  }

  const id = `c${block.synthetics.length}`;

  block.synthetics.push({
    attrName: `data-e-${block.hash}-${id}`,
    id,
    leftCamel: paramRefToCamel(leftRaw, block),
    op,
    rightCamel: paramRefToCamel(rightRaw, block),
  });
}
