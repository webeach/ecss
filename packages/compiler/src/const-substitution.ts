import { assertNever } from './assert';
import type { FileScope } from './scope';
import type {
  BlockDecl,
  BlockItem,
  ComparisonOperator,
  ConditionExpression,
  ConstDecl,
  CssDeclaration,
  CssQualifiedRule,
  DebugArg,
  DebugStmt,
  DeclValueToken,
  ElementDecl,
  EcssStylesheet,
  ExternalDecl,
  IfChain,
  LiteralValue,
  Operand,
  ParamDecl,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

type ScopedSymbol =
  | { const: ConstDecl; kind: 'const' }
  | { kind: 'param'; param: ParamDecl };

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Evaluates a comparison whose both operands are typed literals at compile
 * time. Mismatched kinds always compare as not-equal (so `100px == "100px"`
 * is `false`, never an error — type mismatches are the user's responsibility
 * once a const is involved).
 */
function evaluateLiteralComparison(
  left: LiteralValue,
  op: ComparisonOperator,
  right: LiteralValue,
): boolean {
  const eq = literalsEqual(left, right);
  return op === '==' ? eq : !eq;
}

function isLiteralTruthy(literal: LiteralValue): boolean {
  switch (literal.kind) {
    case 'boolean':
      return literal.boolean === true;
    case 'color':
      // Any well-formed color literal is non-empty and therefore truthy
      // (matches JS-style truthiness for non-empty strings).
      return literal.color! !== '';
    case 'null':
      return false;
    case 'number':
      return literal.number !== 0;
    case 'string':
      return literal.string! !== '';
    case 'unit':
      return literal.number !== 0;
    default:
      return assertNever(literal.kind, 'Unexpected literal kind');
  }
}

function literalsEqual(left: LiteralValue, right: LiteralValue): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  switch (left.kind) {
    case 'boolean':
      return left.boolean === right.boolean;
    case 'color':
      // Both `left.color` and `right.color` are already in canonical
      // (lower-case + hex-normalised) form because the parser normalises
      // every color literal at parse time. A direct string comparison is
      // therefore enough to express semantic equality.
      return left.color === right.color;
    case 'number':
      return left.number === right.number;
    case 'null':
      return true;
    case 'string':
      return left.string === right.string;
    case 'unit':
      return (
        left.number === right.number && left.unitSuffix === right.unitSuffix
      );
    default:
      return assertNever(left.kind, 'Unexpected literal kind');
  }
}

function quoteCssString(str: string): string {
  return `"${str.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

/** Lexical scope of in-scope `@const` and `@param` declarations. */
class ScopeStack {
  private readonly frames: Map<string, ScopedSymbol>[] = [];
  private readonly topConsts: Map<string, ConstDecl>;

  constructor(topConsts: Map<string, ConstDecl>) {
    this.topConsts = topConsts;
  }

  public defineConst(decl: ConstDecl): void {
    this.frames[this.frames.length - 1].set(decl.name, {
      kind: 'const',
      const: decl,
    });
  }

  public defineParam(param: ParamDecl): void {
    this.frames[this.frames.length - 1].set(param.name, {
      kind: 'param',
      param,
    });
  }

  public enter(): void {
    this.frames.push(new Map());
  }

  public leave(): void {
    this.frames.pop();
  }

  public resolve(name: string): ScopedSymbol | undefined {
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const symbol = this.frames[i].get(name);

      if (symbol) {
        return symbol;
      }
    }

    const topConstHit = this.topConsts.get(name);

    if (topConstHit) {
      return { kind: 'const', const: topConstHit };
    }

    return undefined;
  }
}

function staticBool(value: boolean): ConditionExpression {
  return { kind: 'static', value };
}

function substituteBlock(
  block: BlockDecl,
  topConsts: Map<string, ConstDecl>,
  inheritedParams?: Map<string, { decl: ParamDecl; sourceBlock: string }>,
): BlockDecl {
  const scope = new ScopeStack(topConsts);

  scope.enter();

  // Register inherited params first so references to them in @if conditions
  // are kept as `var` nodes (not folded as const substitutions).
  // Inherited @const declarations are intentionally NOT registered here.
  if (inheritedParams) {
    for (const { decl } of inheritedParams.values()) {
      scope.defineParam(decl);
    }
  }

  for (const param of block.params) {
    scope.defineParam(param);
  }

  const body = substituteBody(block.body, scope);

  scope.leave();

  return {
    ...block,
    body,
  };
}

function substituteBody(items: BlockItem[], scope: ScopeStack): BlockItem[] {
  const result: BlockItem[] = [];

  for (const item of items) {
    switch (item.kind) {
      case 'const': {
        scope.defineConst(item.constDecl);
        break;
      }
      case 'declaration': {
        result.push({
          kind: 'declaration',
          declaration: substituteDeclaration(item.declaration, scope),
        });
        break;
      }
      case 'qualified-rule': {
        result.push({
          kind: 'qualified-rule',
          qualifiedRule: substituteQualifiedRule(item.qualifiedRule, scope),
        });
        break;
      }
      case 'if-chain': {
        result.push({
          kind: 'if-chain',
          ifChain: substituteIfChain(item.ifChain, scope),
        });
        break;
      }
      case 'at-rule': {
        result.push(item);
        break;
      }
      case 'debug': {
        result.push({
          kind: 'debug',
          debug: substituteDebug(item.debug, scope),
        });
        break;
      }
      case 'element': {
        result.push({
          kind: 'element',
          element: substituteElement(item.element, scope),
        });
        break;
      }
      case 'external': {
        result.push({
          kind: 'external',
          external: substituteExternal(item.external, scope),
        });
        break;
      }
      default:
        assertNever(item, 'Unexpected block item kind');
    }
  }

  return result;
}

function substituteCondition(
  expression: ConditionExpression,
  scope: ScopeStack,
): ConditionExpression {
  switch (expression.kind) {
    case 'var': {
      // A bare `--name` is truthy/falsy. For a @param the truthiness is
      // resolved at runtime via the data attribute; for a @const we can fold
      // it to a static boolean here.
      const symbol = scope.resolve(expression.var);
      if (symbol?.kind === 'const') {
        return staticBool(isLiteralTruthy(symbol.const.value));
      }
      return expression;
    }
    case 'literal': {
      // Bare literal — fold to a static boolean using JS-style truthiness.
      return staticBool(isLiteralTruthy(expression.value));
    }
    case 'not': {
      const inner = substituteCondition(expression.expr, scope);
      if (inner.kind === 'static') {
        return staticBool(!inner.value);
      }
      return { kind: 'not', expr: inner };
    }
    case 'and': {
      const left = substituteCondition(expression.left, scope);
      const right = substituteCondition(expression.right, scope);
      // Short-circuit: any static branch collapses the whole AND.
      if (left.kind === 'static') {
        return left.value ? right : staticBool(false);
      }
      if (right.kind === 'static') {
        return right.value ? left : staticBool(false);
      }
      return { kind: 'and', left, right };
    }
    case 'or': {
      const left = substituteCondition(expression.left, scope);
      const right = substituteCondition(expression.right, scope);
      if (left.kind === 'static') {
        return left.value ? staticBool(true) : right;
      }
      if (right.kind === 'static') {
        return right.value ? staticBool(true) : left;
      }
      return { kind: 'or', left, right };
    }
    case 'comparison': {
      // Both operands may now be variables (param / const) or literals.
      // Substitution resolves @const references to their literal value;
      // afterwards we may be able to fold the whole thing statically or
      // swap operands so the @param ends up on the left (the form the CSS
      // emitter expects).
      const left = substituteOperand(expression.left, scope);
      const right = substituteOperand(expression.right, scope);

      if (left.kind === 'literal' && right.kind === 'literal') {
        // Both sides reduced to literals → compile-time evaluation.
        return staticBool(
          evaluateLiteralComparison(left.value, expression.op, right.value),
        );
      }

      if (left.kind === 'literal' && right.kind === 'var') {
        // Param on the right, literal on the left → swap. `==` and `!=` are
        // commutative so the boolean value is preserved.
        return {
          kind: 'comparison',
          left: right,
          op: expression.op,
          right: left,
        };
      }

      return {
        kind: 'comparison',
        left,
        op: expression.op,
        right,
      };
    }
    case 'static': {
      return expression;
    }
    default:
      return assertNever(expression, 'Unexpected condition kind');
  }
}

function substituteDebug(statement: DebugStmt, scope: ScopeStack): DebugStmt {
  const args: DebugArg[] = statement.args.map((argument) => {
    if (argument.kind !== 'var' || !argument.varName) {
      return argument;
    }

    const symbol = scope.resolve(argument.varName);

    if (symbol?.kind === 'const') {
      return {
        kind: 'literal',
        literal: symbol.const.value,
        span: argument.span,
      };
    }

    return argument;
  });

  return { ...statement, args };
}

function substituteDeclaration(
  decl: CssDeclaration,
  scope: ScopeStack,
): CssDeclaration {
  const newTokens: DeclValueToken[] = [];

  for (const token of decl.valueTokens) {
    if (token.kind !== 'ecss-var') {
      newTokens.push(token);
      continue;
    }

    const symbol = scope.resolve(token.name!);

    if (symbol?.kind === 'const') {
      newTokens.push({
        kind: 'raw',
        text: literalToCss(symbol.const.value),
      });
      continue;
    }

    // Param ref or unknown (semantic phase guarantees existence) — keep as-is.
    newTokens.push(token);
  }

  return { ...decl, valueTokens: newTokens };
}

function substituteElement(
  element: ElementDecl,
  scope: ScopeStack,
): ElementDecl {
  return {
    ...element,
    body: withScope(scope, () => substituteBody(element.body, scope)),
  };
}

function substituteExternal(
  external: ExternalDecl,
  scope: ScopeStack,
): ExternalDecl {
  return {
    ...external,
    body: withScope(scope, () => substituteBody(external.body, scope)),
  };
}

function substituteIfChain(chain: IfChain, scope: ScopeStack): IfChain {
  const ifClause = {
    ...chain.ifClause,
    condition: substituteCondition(chain.ifClause.condition, scope),
    body: withScope(scope, () => substituteBody(chain.ifClause.body, scope)),
  };

  const elseIfClauses = chain.elseIfClauses.map((clause) => ({
    ...clause,
    condition: substituteCondition(clause.condition, scope),
    body: withScope(scope, () => substituteBody(clause.body, scope)),
  }));

  const elseBody = chain.elseBody
    ? withScope(scope, () => substituteBody(chain.elseBody!, scope))
    : undefined;

  return { ...chain, ifClause, elseIfClauses, elseBody };
}

function substituteOperand(operand: Operand, scope: ScopeStack): Operand {
  if (operand.kind === 'var') {
    const symbol = scope.resolve(operand.var);

    if (symbol?.kind === 'const') {
      return { kind: 'literal', value: symbol.const.value };
    }
  }

  return operand;
}

function substituteQualifiedRule(
  rule: CssQualifiedRule,
  scope: ScopeStack,
): CssQualifiedRule {
  scope.enter();

  const body = substituteBody(rule.body, scope);

  scope.leave();

  return { ...rule, body };
}

function withScope<T>(scope: ScopeStack, fn: () => T): T {
  scope.enter();
  try {
    return fn();
  } finally {
    scope.leave();
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Converts a typed literal value to its CSS textual form.
 *
 * String literals are wrapped in CSS double quotes so that `@const`
 * substitutions and param defaults of string/enum type produce a valid
 * `<string>` token after `var(...)` resolution (e.g. inside `content`).
 * This mirrors the runtime path which also quotes string/enum values.
 *
 * @param literal The typed literal value to serialise.
 * @returns       The CSS textual representation of the literal.
 */
export function literalToCss(literal: LiteralValue): string {
  switch (literal.kind) {
    case 'string':
      return quoteCssString(literal.string!);
    case 'number':
      return String(literal.number);
    case 'unit':
      return `${literal.number}${literal.unitSuffix}`;
    case 'boolean':
      return literal.boolean ? 'true' : 'false';
    case 'null':
      return 'initial';
    case 'color':
      // Color literals are stored in their canonical (lower-cased +
      // hex-normalised) form by the parser, so the raw text is the value
      // we want to splice into CSS verbatim.
      return literal.color!;
    default:
      return assertNever(literal.kind, 'Unexpected literal kind');
  }
}

/**
 * Performs scope-aware substitution of `@const` references throughout the AST.
 *
 * Walks the tree with a scope stack mirroring the lexical scopes of `@const`
 * declarations. For every `ecss-var` token in declaration values and for every
 * variable reference in `@if` conditions, looks the name up in the active
 * scope; if it resolves to a `@const`, the reference is replaced with the
 * const's literal value.
 *
 * `@param` references inside `@block` bodies are preserved — they become CSS
 * variables emitted by the css-emitter.
 *
 * The returned stylesheet is a deep copy with all `@const` declarations removed
 * (top-level and inside block bodies).
 *
 * @param ast                The parsed ECSS stylesheet.
 * @param blockInheritedParams Per-block map of inherited `@param` declarations
 *   (from `AnalysisResult.blockInheritedParams`). Inherited params are added to
 *   each block's scope so that references to them in `@if` conditions are
 *   preserved as `var` nodes rather than being folded away. Inherited `@const`
 *   declarations are intentionally NOT included — they remain inaccessible.
 * @param scope              Optional cross-file visibility context. When present,
 *   imported `@const` declarations are made available for substitution (at lower
 *   priority than local top-level consts).
 */
export function substituteConsts(
  ast: EcssStylesheet,
  blockInheritedParams?: Map<
    string,
    Map<string, { decl: ParamDecl; sourceBlock: string }>
  >,
  scope?: FileScope,
): EcssStylesheet {
  const topConsts = new Map<string, ConstDecl>();

  // Seed with imported consts (lower priority than local consts).
  if (scope) {
    for (const [localName, imp] of scope.importedConsts) {
      // Store with the local name so references to it in the current file
      // are resolved correctly.
      topConsts.set(localName, { ...imp.decl, name: localName });
    }
  }

  // Build top-level const scope (local consts override imports).
  for (const rule of ast.rules) {
    if (rule.kind === 'const' && rule.constDecl) {
      topConsts.set(rule.constDecl.name, rule.constDecl);
    }
  }

  const newRules = ast.rules
    .map((rule) => {
      if (rule.kind === 'const') {
        return null;
      }
      if (rule.kind === 'import') {
        // ECSS import declarations are stripped from the substituted AST
        // (they are not CSS rules and should not be emitted).
        return null;
      }
      if (rule.kind === 'block' && rule.block) {
        const inherited = blockInheritedParams?.get(rule.block.name);
        return {
          ...rule,
          block: substituteBlock(rule.block, topConsts, inherited),
        };
      }
      if (rule.kind === 'qualified-rule' && rule.qualifiedRule) {
        return {
          ...rule,
          qualifiedRule: substituteQualifiedRule(
            rule.qualifiedRule,
            new ScopeStack(topConsts),
          ),
        };
      }
      return rule;
    })
    .filter((rule): rule is NonNullable<typeof rule> => rule !== null);

  return { rules: newRules };
}
