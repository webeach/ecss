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
  EcssRule,
  EcssStylesheet,
  EnumDecl,
  ExternalDecl,
  ExternalTarget,
  IfChain,
  IfClause,
  LiteralValue,
  Operand,
  ParamDecl,
  Span,
  ValueType,
} from '../src/types';

export const SPAN: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 };

export function sheet(rules: EcssRule[]): EcssStylesheet {
  return { rules };
}

export function enumRule(
  name: string,
  values: string[],
  extendsName?: string,
  docComment?: string,
): EcssRule {
  return {
    kind: 'enum',
    enumDecl: {
      name,
      extends: extendsName,
      values,
      docComment,
      span: SPAN,
    },
  };
}

export function constRule(decl: ConstDecl): EcssRule {
  return { kind: 'const', constDecl: decl };
}

export function blockRule(block: BlockDecl): EcssRule {
  return { kind: 'block', block };
}

export function qualifiedRule(qr: CssQualifiedRule): EcssRule {
  return { kind: 'qualified-rule', qualifiedRule: qr };
}

export function block(opts: {
  name: string;
  extends?: string;
  params?: ParamDecl[];
  body?: BlockItem[];
  docComment?: string;
}): BlockDecl {
  return {
    name: opts.name,
    extends: opts.extends,
    params: opts.params ?? [],
    body: opts.body ?? [],
    docComment: opts.docComment,
    span: SPAN,
  };
}

export function param(opts: {
  name: string;
  type: ValueType;
  enumName?: string;
  optional?: boolean;
  default?: LiteralValue;
  docComment?: string;
}): ParamDecl {
  // Params with a default value are implicitly optional (a default and
  // `optional: false` are semantically contradictory and the semantic
  // analyser will reject them). Allow callers to omit `optional` when
  // a default is present and just let the correct value be inferred.
  const optional = opts.optional ?? (opts.default !== undefined ? true : false);
  return {
    name: opts.name,
    paramType: opts.type,
    enumName: opts.enumName,
    optional,
    defaultValue: opts.default,
    docComment: opts.docComment,
    span: SPAN,
  };
}

export function constDecl(opts: {
  name: string;
  type: ValueType;
  enumName?: string;
  value: LiteralValue;
}): ConstDecl {
  return {
    name: opts.name,
    valueType: opts.type,
    enumName: opts.enumName,
    value: opts.value,
    span: SPAN,
  };
}

// ─── Literals ────────────────────────────────────────────────────────────────

export function litString(str: string): LiteralValue {
  return { kind: 'string', string: str };
}
export function litNumber(n: number): LiteralValue {
  return { kind: 'number', number: n };
}
export function litUnit(n: number, suffix: string): LiteralValue {
  return { kind: 'unit', number: n, unitSuffix: suffix };
}
export function litBool(bool: boolean): LiteralValue {
  return { kind: 'boolean', boolean: bool };
}
export function litNull(): LiteralValue {
  return { kind: 'null' };
}
export function litColor(text: string): LiteralValue {
  return { kind: 'color', color: text };
}

// ─── Declaration value tokens ────────────────────────────────────────────────

export function tokRaw(text: string): DeclValueToken {
  return { kind: 'raw', text };
}
export function tokVar(name: string): DeclValueToken {
  return { kind: 'ecss-var', name };
}

// ─── Block body items ────────────────────────────────────────────────────────

export function decl(
  property: string,
  valueTokens: DeclValueToken[],
  important = false,
): BlockItem {
  const cssDecl: CssDeclaration = {
    property,
    valueTokens,
    important,
    span: SPAN,
  };
  return { kind: 'declaration', declaration: cssDecl };
}

export function rawDecl(
  property: string,
  value: string,
  important = false,
): BlockItem {
  return decl(property, [tokRaw(value)], important);
}

export function nested(selector: string, body: BlockItem[]): BlockItem {
  const qr: CssQualifiedRule = { selector, body, span: SPAN };
  return { kind: 'qualified-rule', qualifiedRule: qr };
}

export function ifChain(
  ifClause: IfClause,
  elseIfClauses: IfClause[] = [],
  elseBody?: BlockItem[],
): BlockItem {
  const chain: IfChain = { ifClause, elseIfClauses, elseBody, span: SPAN };
  return { kind: 'if-chain', ifChain: chain };
}

export function clause(
  condition: ConditionExpression,
  body: BlockItem[],
): IfClause {
  return { condition, body, span: SPAN };
}

export function constItem(decl: ConstDecl): BlockItem {
  return { kind: 'const', constDecl: decl };
}

export function elementItem(name: string, body: BlockItem[] = []): BlockItem {
  const el: ElementDecl = { name, body, span: SPAN };
  return { kind: 'element', element: el };
}

export function externalTarget(
  blockName: string,
  elementName?: string,
): ExternalTarget {
  return { blockName, elementName, span: SPAN };
}

export function externalItem(
  targets: ExternalTarget[],
  body: BlockItem[] = [],
): BlockItem {
  const ext: ExternalDecl = { targets, body, span: SPAN };
  return { kind: 'external', external: ext };
}

// ─── @debug helpers ──────────────────────────────────────────────────────────

export function debugArgLit(value: LiteralValue): DebugArg {
  return { kind: 'literal', literal: value, span: SPAN };
}

export function debugArgVar(name: string): DebugArg {
  return { kind: 'var', varName: name, span: SPAN };
}

export function debugItem(args: DebugArg[]): BlockItem {
  const statement: DebugStmt = { args, span: SPAN };
  return { kind: 'debug', debug: statement };
}

// ─── Conditions ──────────────────────────────────────────────────────────────

export function varRef(name: string): ConditionExpression {
  return { kind: 'var', var: name };
}

export function notExpr(expr: ConditionExpression): ConditionExpression {
  return { kind: 'not', expr };
}

export function cmp(
  left: string | Operand,
  op: ComparisonOperator,
  right: Operand,
): ConditionExpression {
  // Convenience: a string left operand is treated as a variable reference.
  const leftOp: Operand =
    typeof left === 'string' ? { kind: 'var', var: left } : left;
  return { kind: 'comparison', left: leftOp, op, right };
}

export function opLit(lit: LiteralValue): Operand {
  return { kind: 'literal', value: lit };
}

export function opVar(name: string): Operand {
  return { kind: 'var', var: name };
}

export function andExpr(
  left: ConditionExpression,
  right: ConditionExpression,
): ConditionExpression {
  return { kind: 'and', left, right };
}

export function orExpr(
  left: ConditionExpression,
  right: ConditionExpression,
): ConditionExpression {
  return { kind: 'or', left, right };
}

// ─── Enum for convenience (return EnumDecl inside enumRule) ─────────────────

export function enumDecl(
  name: string,
  values: string[],
  extendsName?: string,
): EnumDecl {
  return { name, extends: extendsName, values, span: SPAN };
}
