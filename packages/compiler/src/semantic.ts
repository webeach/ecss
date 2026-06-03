import { walkBlockItems } from './block-walker';
import type { FileScope } from './scope';
import type {
  BlockDecl,
  BlockItem,
  ConditionExpression,
  ConstDecl,
  CssDeclaration,
  CssQualifiedRule,
  DebugStmt,
  ElementDecl,
  EcssStylesheet,
  EnumDecl,
  EnumMap,
  ExternalDecl,
  IfChain,
  LiteralValue,
  Operand,
  ParamDecl,
  Span,
  ValueType,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Resolved description of one side of an `@if` comparison. The `kind` tag
 * tracks where the operand came from (param/const/literal) so error messages
 * can name it precisely; `type` is the canonical {@link ValueType} used for
 * compatibility checks.
 */
type OperandInfo =
  | {
      enumName?: string;
      kind: 'const';
      name: string;
      span: Span;
      type: ValueType;
      value: LiteralValue;
    }
  | {
      kind: 'literal';
      span: Span;
      type: ValueType;
      value: LiteralValue;
    }
  | {
      enumName?: string;
      kind: 'param';
      name: string;
      span: Span;
      type: ValueType;
    };

/** Symbol entry tracked in the lexical scope stack. */
type Symbol =
  | { const: ConstDecl; kind: 'const' }
  | { kind: 'param'; param: ParamDecl };

/** Aggregated semantic-analysis result consumed by downstream passes. */
export interface AnalysisResult {
  /**
   * Per-block map of all inherited parameter declarations (transitively, from
   * the full ancestor chain). Key is the block name; value maps param name →
   * `{ decl, sourceBlock }` where `sourceBlock` is the closest ancestor that
   * introduced the param.
   *
   * Built in topological order so parent entries are always populated before
   * child entries.
   */
  blockInheritedParams: Map<
    string,
    Map<string, { decl: ParamDecl; sourceBlock: string }>
  >;
  /**
   * `@block` declarations in topological order (ancestors before descendants).
   * Every parent block appears before any of its children so downstream passes
   * can safely process blocks in this order.
   */
  blockOrder: BlockDecl[];
  /** All `@block` declarations in source order. */
  blocks: BlockDecl[];
  /** All `@enum` declarations from the file, keyed by name. */
  enums: Map<string, EnumDecl>;
  /** Lookup map mirroring `enums` but exposing only values for the emitters. */
  enumValues: EnumMap;
  /** Top-level `@const` declarations in source order. */
  topLevelConsts: ConstDecl[];
}

/** Thrown by {@link analyze} when the AST violates ECSS semantics. */
export class SemanticError extends Error {
  /** Source location where the violation was detected, if known. */
  readonly span?: Span;

  constructor(message: string, span?: Span) {
    super(formatMessage(message, span));
    this.name = 'SemanticError';
    this.span = span;
  }
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/** PascalCase identifier check used for `@enum` and `@block` names. */
const PASCAL_RE = /^[A-Z][A-Za-z0-9]*$/;

function assertEnumCompatible(
  enumSide: OperandInfo,
  other: OperandInfo,
  enums: Map<string, EnumDecl>,
  span: Span,
): void {
  const enumName = (enumSide as { enumName?: string }).enumName!;

  if (other.type === 'enum') {
    const otherEnum = (other as { enumName?: string }).enumName;
    if (otherEnum !== enumName) {
      throw new SemanticError(
        `Enum mismatch in @if comparison: ${describeOperandInfo(enumSide)} cannot be compared to ${describeOperandInfo(other)}.`,
        span,
      );
    }
    return;
  }

  // String literal / @const-string compared with an enum-typed operand: must
  // be a member of the enum's allowed values.
  const literalString =
    other.kind === 'literal' && other.type === 'string'
      ? other.value.string
      : other.kind === 'const' && other.type === 'string'
        ? other.value.string
        : null;

  if (literalString !== null) {
    const enumDecl = enums.get(enumName);

    if (
      literalString !== undefined &&
      enumDecl &&
      !enumDecl.values.includes(literalString)
    ) {
      throw new SemanticError(
        `Value "${literalString}" is not a member of enum ${enumName} (allowed: ${enumDecl.values.map((value) => `"${value}"`).join(', ')}).`,
        other.span,
      );
    }
    return;
  }

  throw new SemanticError(
    `Type mismatch in @if comparison: ${describeOperandInfo(enumSide)} cannot be compared to ${describeOperandInfo(other)}.`,
    preferLiteralSpan(enumSide, other, span),
  );
}

function assertLiteralTypeCompatible(
  param: ParamDecl,
  literal: LiteralValue,
  enums: Map<string, EnumDecl>,
  span: Span,
): void {
  // null is always allowed (covers optional params and explicit null literal).
  if (literal.kind === 'null') {
    return;
  }

  switch (param.paramType) {
    case 'string':
      if (literal.kind !== 'string') {
        throw new SemanticError(
          `Type mismatch: param '${param.name}' is string, got ${literal.kind} literal.`,
          span,
        );
      }
      return;
    case 'number':
      if (literal.kind !== 'number') {
        throw new SemanticError(
          `Type mismatch: param '${param.name}' is number, got ${literal.kind} literal.`,
          span,
        );
      }
      return;
    case 'unit':
      if (literal.kind !== 'unit') {
        throw new SemanticError(
          `Type mismatch: param '${param.name}' is unit, got ${literal.kind} literal.`,
          span,
        );
      }
      return;
    case 'color':
      if (literal.kind !== 'color') {
        throw new SemanticError(
          `Type mismatch: param '${param.name}' is color, got ${literal.kind} literal.`,
          span,
        );
      }
      return;
    case 'boolean':
      if (literal.kind !== 'boolean') {
        throw new SemanticError(
          `Type mismatch: param '${param.name}' is boolean, got ${literal.kind} literal.`,
          span,
        );
      }
      return;
    case 'enum': {
      if (literal.kind !== 'string') {
        throw new SemanticError(
          `Type mismatch: param '${param.name}' is enum ${param.enumName}, got ${literal.kind} literal.`,
          span,
        );
      }
      const enumDecl = enums.get(param.enumName!);

      if (enumDecl && !enumDecl.values.includes(literal.string!)) {
        throw new SemanticError(
          `Value "${literal.string}" is not a member of enum ${param.enumName} (allowed: ${enumDecl.values.map((value) => `"${value}"`).join(', ')}).`,
          span,
        );
      }
      return;
    }
    case 'null': {
      throw new SemanticError(
        `param '${param.name}' has type null and cannot be compared to a literal.`,
        span,
      );
    }
  }
}

/**
 * Symmetric type compatibility check for an `@if` comparison. `null` on either
 * side is always permitted (covers optional params and explicit `null`
 * comparisons). Otherwise both operands must agree on {@link ValueType};
 * for `enum`-typed operands the enum name must match too, and a string literal
 * may be compared against an enum only if its value is one of the enum's
 * members.
 */
function assertOperandsCompatible(
  left: OperandInfo,
  right: OperandInfo,
  enums: Map<string, EnumDecl>,
  span: Span,
): void {
  if (left.type === 'null' || right.type === 'null') {
    return;
  }

  if (left.type === 'enum' || right.type === 'enum') {
    const enumSide = left.type === 'enum' ? left : right;
    const otherSide = left.type === 'enum' ? right : left;

    assertEnumCompatible(enumSide, otherSide, enums, span);
    return;
  }

  if (left.type !== right.type) {
    throw new SemanticError(
      `Type mismatch in @if comparison: ${describeOperandInfo(left)} cannot be compared to ${describeOperandInfo(right)}.`,
      preferLiteralSpan(left, right, span),
    );
  }
}

/**
 * Recursively collects `@element` names declared anywhere in a body (at any
 * depth: inside qualified rules, @if branches, @external bodies).
 */
function collectElementNamesFromBody(
  items: BlockItem[],
  out: Set<string>,
): void {
  walkBlockItems(items, {
    element(element) {
      out.add(element.name);
      return { recurse: false };
    },
  });
}

function describeOperand(
  operand: Operand,
  scope: ScopeStack,
  topConsts: Map<string, ConstDecl>,
  span: Span,
): OperandInfo {
  if (operand.kind === 'literal') {
    return {
      kind: 'literal',
      type: operand.value.kind,
      value: operand.value,
      span: operand.value.span ?? span,
    };
  }
  const symbol = lookup(operand.var, scope, topConsts);

  if (!symbol) {
    throw new SemanticError(
      `Unknown variable '${operand.var}' in @if comparison.`,
      span,
    );
  }

  if (symbol.kind === 'param') {
    return {
      kind: 'param',
      type: symbol.param.paramType,
      enumName: symbol.param.enumName,
      name: operand.var,
      span,
    };
  }

  return {
    kind: 'const',
    type: symbol.const.valueType,
    enumName: symbol.const.enumName,
    name: operand.var,
    value: symbol.const.value,
    span,
  };
}

function describeOperandInfo(info: OperandInfo): string {
  switch (info.kind) {
    case 'param':
      return `@param '${info.name}' (${typeLabel(info.type, info.enumName)})`;
    case 'const':
      return `@const '${info.name}' (${typeLabel(info.type, info.enumName)})`;
    case 'literal':
      return `${info.type} literal`;
  }
}

function formatMessage(message: string, span?: Span): string {
  if (!span) {
    return message;
  }
  return `[${span.line}:${span.column}] ${message}`;
}

function lookup(
  name: string,
  scope: ScopeStack,
  topConsts: Map<string, ConstDecl>,
): Symbol | undefined {
  const symbol = scope.resolve(name);

  if (symbol) {
    return symbol;
  }

  const topConstHit = topConsts.get(name);

  if (topConstHit) {
    return { kind: 'const', const: topConstHit };
  }

  return undefined;
}

function preferLiteralSpan(
  left: OperandInfo,
  right: OperandInfo,
  fallback: Span,
): Span {
  if (left.kind === 'literal') {
    return left.span;
  }

  if (right.kind === 'literal') {
    return right.span;
  }

  return fallback;
}

class ScopeStack {
  private readonly frames: Map<string, Symbol>[] = [];

  enter(): void {
    this.frames.push(new Map());
  }

  leave(): void {
    this.frames.pop();
  }

  /** Define a symbol in the current (top) frame. Throws if it already exists in any frame for `@const` shadowing rules. */
  defineConst(decl: ConstDecl): void {
    // Forbid shadowing a @param defined in any enclosing block scope first,
    // since the top frame of a @block body also contains the params.
    for (const frame of this.frames) {
      const symbol = frame.get(decl.name);

      if (symbol?.kind === 'param') {
        throw new SemanticError(
          `@const '${decl.name}' shadows @param of the enclosing @block.`,
          decl.span,
        );
      }
    }

    const top = this.frames[this.frames.length - 1];

    if (top.has(decl.name)) {
      throw new SemanticError(
        `Duplicate @const '${decl.name}' in the same scope.`,
        decl.span,
      );
    }

    top.set(decl.name, { kind: 'const', const: decl });
  }

  defineParam(param: ParamDecl): void {
    const top = this.frames[this.frames.length - 1];

    top.set(param.name, { kind: 'param', param });
  }

  resolve(name: string): Symbol | undefined {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const symbol = this.frames[i].get(name);

      if (symbol) {
        return symbol;
      }
    }

    return undefined;
  }
}

/**
 * Generic DFS topological sort over a `name → node` graph where each node
 * declares an optional `extends` parent by name. Returns nodes in the order
 * "ancestors before descendants" and throws a {@link SemanticError} on cycle.
 *
 * `skip` filters out names that should be treated as already processed (used
 * by `topoSortBlocks` to ignore imported parent blocks).
 *
 * @param nodes        Iterable of node names to seed the traversal.
 * @param nodeByName   Lookup from name to its declaration.
 * @param parentOf     Returns the parent name (or `undefined`) for a node.
 * @param spanOf       Returns the source span of a node, for error reporting.
 * @param cycleMessage Builds the error text from the rendered cycle string.
 * @param skip         Optional set of names to short-circuit on entry.
 */
function topoSort<T>(
  nodes: Iterable<string>,
  nodeByName: Map<string, T>,
  parentOf: (node: T) => string | undefined,
  spanOf: (node: T) => Span,
  cycleMessage: (cycle: string) => string,
  skip: Set<string> = new Set(),
): T[] {
  const order: T[] = [];
  const WHITE = 0,
    GRAY = 1,
    BLACK = 2;
  const color = new Map<string, number>();

  function visit(name: string, path: string[]): void {
    if (skip.has(name)) {
      return;
    }

    const state = color.get(name) ?? WHITE;

    if (state === BLACK) {
      return;
    }

    if (state === GRAY) {
      // Cycle detected — reconstruct the path from the first occurrence of
      // `name` to the current stack top and include `name` at both ends so
      // the message reads "A → B → A".
      const cycleStart = path.indexOf(name);
      const cycle = [...path.slice(cycleStart), name].join(' → ');
      const node = nodeByName.get(name)!;

      throw new SemanticError(cycleMessage(cycle), spanOf(node));
    }

    color.set(name, GRAY);

    const node = nodeByName.get(name)!;
    const parent = parentOf(node);

    if (parent) {
      visit(parent, [...path, name]);
    }

    color.set(name, BLACK);
    order.push(node);
  }

  for (const name of nodes) {
    if ((color.get(name) ?? WHITE) === WHITE) {
      visit(name, []);
    }
  }

  return order;
}

/**
 * Returns `@block` declarations in topological order: ancestors always appear
 * before their descendants. Throws a {@link SemanticError} if a cycle is
 * detected.
 *
 * `externalBlockNames` is the set of imported block names; we skip recursion
 * into them (they are already in order from their own modules).
 */
function topoSortBlocks(
  blocks: BlockDecl[],
  blockByName: Map<string, BlockDecl>,
  externalBlockNames: Set<string> = new Set(),
): BlockDecl[] {
  return topoSort(
    blocks.map((block) => block.name),
    blockByName,
    (block) => block.extends,
    (block) => block.span,
    (cycle) => `Cyclic @block inheritance: ${cycle}.`,
    externalBlockNames,
  );
}

/**
 * Returns `@enum` declarations in topological order: ancestors always appear
 * before their descendants. Throws a {@link SemanticError} if a cycle is
 * detected.
 */
function topoSortEnums(enums: Map<string, EnumDecl>): EnumDecl[] {
  return topoSort(
    enums.keys(),
    enums,
    (declaration) => declaration.extends,
    (declaration) => declaration.span,
    (cycle) => `Cyclic @enum inheritance: ${cycle}.`,
  );
}

function typeLabel(type: ValueType, enumName?: string): string {
  return type === 'enum' ? `enum ${enumName ?? '?'}` : type;
}

function validateBlock(
  block: BlockDecl,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
  inheritedParams: Map<string, { decl: ParamDecl; sourceBlock: string }>,
): void {
  const scope = new ScopeStack();
  scope.enter();

  // Register all inherited params in the scope first so the body can
  // reference them in `@if` conditions and CSS declarations.
  // Inherited `@const` declarations are intentionally NOT added here.
  for (const { decl } of inheritedParams.values()) {
    scope.defineParam(decl);
  }

  // Validate own params: check for duplicates (with each other and with any
  // inherited param from anywhere in the ancestor chain).
  const seenParams = new Set<string>();

  for (const param of block.params) {
    const inherited = inheritedParams.get(param.name);

    if (inherited) {
      throw new SemanticError(
        `@param '${param.name}' in @block '${block.name}' duplicates inherited @param from @block '${inherited.sourceBlock}'.`,
        param.span,
      );
    }

    if (seenParams.has(param.name)) {
      throw new SemanticError(
        `Duplicate @param '${param.name}' in @block '${block.name}'.`,
        param.span,
      );
    }

    seenParams.add(param.name);
    validateParamDecl(param, enums);
    scope.defineParam(param);
  }

  validateBody(block.body, scope, enums, topConsts);
}

function validateBody(
  items: BlockItem[],
  scope: ScopeStack,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
): void {
  for (const item of items) {
    switch (item.kind) {
      case 'const': {
        const cd = item.constDecl;

        validateConstDecl(cd, enums);
        scope.defineConst(cd);
        break;
      }
      case 'declaration': {
        validateDeclaration(item.declaration, scope, topConsts);
        break;
      }
      case 'qualified-rule': {
        validateQualifiedRule(item.qualifiedRule, scope, enums, topConsts);
        break;
      }
      case 'if-chain': {
        validateIfChain(item.ifChain, scope, enums, topConsts);
        break;
      }
      case 'at-rule': {
        // Raw at-rules pass through as-is; no validation needed here.
        break;
      }
      case 'debug': {
        validateDebug(item.debug, scope, topConsts);
        break;
      }
      case 'element': {
        validateElement(item.element, scope, enums, topConsts);
        break;
      }
      case 'external': {
        validateExternalBody(item.external, scope, enums, topConsts);
        break;
      }
    }
  }
}

function validateCondition(
  expression: ConditionExpression,
  scope: ScopeStack,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
  span: Span,
): void {
  switch (expression.kind) {
    case 'var': {
      const symbol = lookup(expression.var, scope, topConsts);

      if (!symbol) {
        throw new SemanticError(
          `Unknown variable '${expression.var}' in @if condition.`,
          span,
        );
      }
      // Both @param and @const are accepted: a bare const var is folded to
      // a static truthy/falsy value by the const-substitution pass.
      break;
    }
    case 'literal': {
      // Bare literal — JS-style truthiness, folded to a static boolean by
      // the const-substitution pass. No type checks needed.
      break;
    }
    case 'not': {
      validateCondition(expression.expr, scope, enums, topConsts, span);
      break;
    }
    case 'and':
    case 'or': {
      validateCondition(expression.left, scope, enums, topConsts, span);
      validateCondition(expression.right, scope, enums, topConsts, span);
      break;
    }
    case 'comparison': {
      // Symmetric type-checking: works whichever side the @param / @const /
      // literal happens to be on. We resolve every named operand and reject
      // the comparison if the typed kinds (or enum names) don't line up.
      const leftInfo = describeOperand(expression.left, scope, topConsts, span);
      const rightInfo = describeOperand(
        expression.right,
        scope,
        topConsts,
        span,
      );

      assertOperandsCompatible(leftInfo, rightInfo, enums, span);
      break;
    }
    case 'static': {
      // Synthesised by const-substitution; never appears in source AST.
      break;
    }
  }
}

function validateConstDecl(
  decl: ConstDecl,
  enums: Map<string, EnumDecl>,
): void {
  if (decl.valueType === 'enum') {
    if (!decl.enumName) {
      throw new SemanticError(
        `@const '${decl.name}' has enum type but no enum name.`,
        decl.span,
      );
    }

    if (!enums.has(decl.enumName)) {
      throw new SemanticError(
        `@const '${decl.name}' references unknown @enum '${decl.enumName}'.`,
        decl.span,
      );
    }

    if (
      decl.value.kind === 'string' &&
      !enums.get(decl.enumName)!.values.includes(decl.value.string!)
    ) {
      throw new SemanticError(
        `@const '${decl.name}' value "${decl.value.string}" is not a member of enum ${decl.enumName}.`,
        // Prefer the literal's own span so the caret lands on the value.
        decl.value.span ?? decl.span,
      );
    }
  } else if (decl.value.kind !== decl.valueType && decl.value.kind !== 'null') {
    throw new SemanticError(
      `@const '${decl.name}' value is ${decl.value.kind} but type annotation is ${decl.valueType}.`,
      decl.value.span ?? decl.span,
    );
  }
}

function validateDebug(
  statement: DebugStmt,
  scope: ScopeStack,
  topConsts: Map<string, ConstDecl>,
): void {
  for (const argument of statement.args) {
    if (argument.kind !== 'var' || !argument.varName) {
      continue;
    }
    const symbol = lookup(argument.varName, scope, topConsts);

    if (!symbol) {
      throw new SemanticError(
        `Unknown variable '${argument.varName}' in @debug.`,
        argument.span,
      );
    }
  }
}

function validateDeclaration(
  decl: CssDeclaration,
  scope: ScopeStack,
  topConsts: Map<string, ConstDecl>,
): void {
  for (const token of decl.valueTokens) {
    if (token.kind === 'ecss-var') {
      const name = token.name!;
      const symbol = lookup(name, scope, topConsts);

      if (!symbol) {
        throw new SemanticError(
          `Unknown ECSS variable '${name}' in declaration value.`,
          decl.span,
        );
      }
    }
  }
}

function validateElement(
  element: ElementDecl,
  scope: ScopeStack,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
): void {
  validatePascal('@element', element.name, element.span);
  scope.enter();
  validateBody(element.body, scope, enums, topConsts);
  scope.leave();
}

function validateExternalBody(
  ext: ExternalDecl,
  scope: ScopeStack,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
): void {
  scope.enter();
  validateBody(ext.body, scope, enums, topConsts);
  scope.leave();
}

/**
 * Recursively walks body items and validates every `@external` target:
 * - The referenced block must exist in the same file.
 * - If an element name is given, it must be declared in that block.
 */
function validateExternalTargets(
  items: BlockItem[],
  blockNames: Set<string>,
  blockElementNames: Map<string, Set<string>>,
): void {
  walkBlockItems(items, {
    external(ext) {
      for (const target of ext.targets) {
        if (!blockNames.has(target.blockName)) {
          throw new SemanticError(
            `@external references unknown @block '${target.blockName}'.`,
            target.span,
          );
        }

        if (target.elementName !== undefined) {
          const elNames = blockElementNames.get(target.blockName);

          if (!elNames || !elNames.has(target.elementName)) {
            throw new SemanticError(
              `@external '${target.blockName}' has no @element '${target.elementName}'.`,
              target.span,
            );
          }
        }
      }
      // return void → auto-recurse into ext.body for nested @external
    },
  });
}

function validateIfChain(
  chain: IfChain,
  scope: ScopeStack,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
): void {
  validateCondition(
    chain.ifClause.condition,
    scope,
    enums,
    topConsts,
    chain.ifClause.span,
  );
  scope.enter();
  validateBody(chain.ifClause.body, scope, enums, topConsts);
  scope.leave();

  for (const clause of chain.elseIfClauses) {
    validateCondition(clause.condition, scope, enums, topConsts, clause.span);
    scope.enter();
    validateBody(clause.body, scope, enums, topConsts);
    scope.leave();
  }

  if (chain.elseBody) {
    scope.enter();
    validateBody(chain.elseBody, scope, enums, topConsts);
    scope.leave();
  }
}

function validateParamDecl(
  param: ParamDecl,
  enums: Map<string, EnumDecl>,
): void {
  // A required (non-optional) param must not have a default value —
  // providing one is contradictory and usually means the author forgot `?`.
  if (!param.optional && param.defaultValue) {
    throw new SemanticError(
      `@param '${param.name}' is required but has a default value. Did you mean to make it optional? Change '${param.name}' to '${param.name}?'.`,
      param.span,
    );
  }

  if (param.paramType === 'enum') {
    if (!param.enumName) {
      throw new SemanticError(
        `@param '${param.name}' has enum type but no enum name.`,
        param.span,
      );
    }

    if (!enums.has(param.enumName)) {
      throw new SemanticError(
        `@param '${param.name}' references unknown @enum '${param.enumName}'.`,
        param.span,
      );
    }
  }

  if (param.defaultValue) {
    assertLiteralTypeCompatible(
      param,
      param.defaultValue,
      enums,
      // Prefer the literal's own span so the editor caret lands on the
      // offending value (e.g. the empty `""`) rather than on the param
      // declaration as a whole.
      param.defaultValue.span ?? param.span,
    );
  }
}

function validatePascal(kind: string, name: string, span: Span): void {
  if (!PASCAL_RE.test(name)) {
    throw new SemanticError(
      `${kind} name '${name}' must be PascalCase (start with an uppercase letter).`,
      span,
    );
  }
}

function validateQualifiedRule(
  qr: CssQualifiedRule,
  scope: ScopeStack,
  enums: Map<string, EnumDecl>,
  topConsts: Map<string, ConstDecl>,
): void {
  scope.enter();
  validateBody(qr.body, scope, enums, topConsts);
  scope.leave();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Walks the parsed AST and validates every ECSS-specific invariant:
 *
 *   - PascalCase enum / block names.
 *   - Unique enum names; unique block names.
 *   - `@param` placement and uniqueness within a block.
 *   - Default value type compatibility for params.
 *   - Type compatibility of `@const` declarations.
 *   - No duplicate `@const` within a single lexical scope.
 *   - `@const` may not shadow a `@param` in the same block.
 *   - Every variable reference (declaration value, condition operand) resolves
 *     to a known `@param` or in-scope `@const`.
 *   - Conditions only mix compatible types; variable RHS must be a `@param`.
 *
 * Throws a {@link SemanticError} on the first violation.
 *
 * @param ast   The parsed ECSS stylesheet to analyse.
 * @param scope Optional cross-file visibility context built from `@import`
 *              declarations. When present, imported enums, blocks, and consts
 *              are visible during validation and inheritance resolution.
 */
export function analyze(
  ast: EcssStylesheet,
  scope?: FileScope,
): AnalysisResult {
  const enums = new Map<string, EnumDecl>();
  const blocks: BlockDecl[] = [];
  const blockNames = new Set<string>();
  const topLevelConsts: ConstDecl[] = [];

  // First pass: collect enums and validate their names.
  for (const rule of ast.rules) {
    if (rule.kind === 'enum' && rule.enumDecl) {
      validatePascal('@enum', rule.enumDecl.name, rule.enumDecl.span);

      if (enums.has(rule.enumDecl.name)) {
        throw new SemanticError(
          `Duplicate @enum '${rule.enumDecl.name}'.`,
          rule.enumDecl.span,
        );
      }

      enums.set(rule.enumDecl.name, rule.enumDecl);
    }
  }

  // Validate enum inheritance references and detect cycles.
  for (const [, decl] of enums) {
    if (decl.extends && !enums.has(decl.extends)) {
      // Allow extends targeting an imported enum.
      if (!scope?.importedEnums.has(decl.extends)) {
        throw new SemanticError(
          `@enum '${decl.name}' extends unknown @enum '${decl.extends}'.`,
          decl.span,
        );
      }
    }
  }

  // Build enumValues in topological order, merging ancestor values with deduplication.
  const enumOrder = topoSortEnums(enums);
  const enumValues: EnumMap = {};

  // Seed with imported enum values so local enums can extend them.
  if (scope) {
    for (const [localName, imp] of scope.importedEnums) {
      enumValues[localName] = [...imp.values];
    }
  }

  for (const decl of enumOrder) {
    if (decl.extends) {
      const parentValues = enumValues[decl.extends] ?? [];
      const seen = new Set(parentValues);
      const ownNew = decl.values.filter((val) => !seen.has(val));

      enumValues[decl.name] = [...parentValues, ...ownNew];
    } else {
      enumValues[decl.name] = [...decl.values];
    }
  }

  // Build a merged-enums map so all downstream validators see the full merged
  // value list for enum types (important when a child @enum extends a parent).
  const mergedEnums = new Map<string, EnumDecl>();
  // Include imported enums in the merged map.
  if (scope) {
    for (const [localName, imp] of scope.importedEnums) {
      mergedEnums.set(localName, imp.decl);
    }
  }

  for (const [name, decl] of enums) {
    mergedEnums.set(name, { ...decl, values: enumValues[name] ?? decl.values });
  }

  // Second pass: collect top-level consts (with dedicated scope).
  const topConstScope = new Map<string, ConstDecl>();

  for (const rule of ast.rules) {
    if (rule.kind === 'const' && rule.constDecl) {
      validateConstDecl(rule.constDecl, mergedEnums);

      if (topConstScope.has(rule.constDecl.name)) {
        throw new SemanticError(
          `Duplicate @const '${rule.constDecl.name}' at top level.`,
          rule.constDecl.span,
        );
      }

      topConstScope.set(rule.constDecl.name, rule.constDecl);
      topLevelConsts.push(rule.constDecl);
    }
  }

  // Third pass: collect and validate block declarations (uniqueness + PascalCase).
  for (const rule of ast.rules) {
    if (rule.kind !== 'block' || !rule.block) {
      continue;
    }
    const block = rule.block;

    validatePascal('@block', block.name, block.span);

    if (blockNames.has(block.name)) {
      throw new SemanticError(`Duplicate @block '${block.name}'.`, block.span);
    }

    blockNames.add(block.name);
    blocks.push(block);
  }

  // Fourth pass: inheritance graph validation and topological ordering.
  const blockByName = new Map<string, BlockDecl>();

  for (const block of blocks) {
    blockByName.set(block.name, block);
  }

  // Check for unknown parent references.
  for (const block of blocks) {
    if (block.extends && !blockByName.has(block.extends)) {
      // Allow extends targeting an imported block.
      if (!scope?.importedBlocks.has(block.extends)) {
        throw new SemanticError(
          `@block '${block.name}' extends unknown @block '${block.extends}'.`,
          block.span,
        );
      }
    }
  }

  // Topological sort with cycle detection (DFS, grey/black colouring).
  // Pass the set of imported block names so the topo-sort skips recursion
  // into them (they are already in order from their own modules).
  const importedBlockNames = scope
    ? new Set(scope.importedBlocks.keys())
    : new Set<string>();
  const blockOrder = topoSortBlocks(blocks, blockByName, importedBlockNames);

  // Build the transitive inherited-params map in topological order.
  const blockInheritedParams = new Map<
    string,
    Map<string, { decl: ParamDecl; sourceBlock: string }>
  >();

  for (const block of blockOrder) {
    const inherited = new Map<
      string,
      { decl: ParamDecl; sourceBlock: string }
    >();

    if (block.extends) {
      if (blockByName.has(block.extends)) {
        // Local parent: use the already-computed inherited params.
        const parentInherited = blockInheritedParams.get(block.extends)!;

        for (const [key, val] of parentInherited) {
          inherited.set(key, val);
        }

        // Then direct parent's own params.
        const parentDecl = blockByName.get(block.extends)!;

        for (const param of parentDecl.params) {
          inherited.set(param.name, {
            decl: param,
            sourceBlock: block.extends,
          });
        }
      } else if (scope?.importedBlocks.has(block.extends)) {
        // Imported parent: get full param chain from scope.
        const imp = scope.importedBlocks.get(block.extends)!;

        // Grandparent chain from the source module.
        for (const [key, val] of imp.inheritedParams) {
          inherited.set(key, val);
        }

        // Direct parent's own params.
        for (const param of imp.blockDecl.params) {
          inherited.set(param.name, {
            decl: param,
            sourceBlock: block.extends,
          });
        }
      }
    }

    blockInheritedParams.set(block.name, inherited);

    // Also add imported const scope for validation.
    const constScopeWithImports = new Map(topConstScope);

    if (scope) {
      for (const [, imp] of scope.importedConsts) {
        constScopeWithImports.set(imp.localName, imp.decl);
      }
    }

    // Validate the block body with its inherited params in scope.
    validateBlock(block, mergedEnums, constScopeWithImports, inherited);
  }

  // Fifth pass: validate @external target references.
  // Build a map of block name → set of all element names (own + inherited).
  // Include imported blocks in this map.
  const blockElementNames = new Map<string, Set<string>>();

  // Seed with imported block element names.
  if (scope) {
    for (const [localName, elems] of scope.importedBlockElements) {
      blockElementNames.set(localName, new Set(elems));
    }
  }

  for (const block of blockOrder) {
    const parentElems = block.extends
      ? (blockElementNames.get(block.extends) ?? new Set<string>())
      : new Set<string>();
    const ownElements = new Set<string>(parentElems);

    collectElementNamesFromBody(block.body, ownElements);
    blockElementNames.set(block.name, ownElements);
  }

  // Combined block names set includes imported block names for @external validation.
  const allBlockNames = new Set(blockNames);

  if (scope) {
    for (const localName of scope.importedBlocks.keys()) {
      allBlockNames.add(localName);
    }
  }

  for (const block of blocks) {
    validateExternalTargets(block.body, allBlockNames, blockElementNames);
  }

  return {
    blockInheritedParams,
    blockOrder,
    blocks,
    enums,
    enumValues,
    topLevelConsts,
  };
}
