//! ECSS AST types.
//!
//! napi-rs v3 does not support `#[napi(object)]` on Rust enums with data or Box<T>.
//! Strategy:
//!   - Non-recursive structs: `#[napi(object)]`
//!   - Recursive `ConditionExpr`: derives `serde::Serialize`, stored as `serde_json::Value`
//!     in `IfClause`. TypeScript sees the condition as `unknown` and can access it at runtime.
//!   - Enum variants are represented as tagged structs with a `kind: String` discriminant.

use napi_derive::napi;
use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Source location
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Span {
  pub line: u32,
  pub column: u32,
  pub end_line: u32,
  pub end_column: u32,
}

// ---------------------------------------------------------------------------
// Top-level stylesheet
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct EcssStylesheet {
  pub rules: Vec<EcssRule>,
}

// ---------------------------------------------------------------------------
// Top-level rule  (tagged union)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// ECSS module imports
// ---------------------------------------------------------------------------

/// A single specifier inside an `@import { ... }` list.
/// `imported` is the name in the source file; `local` is the binding in the
/// importing file (equals `imported` when no `as` clause is present).
#[napi(object)]
#[derive(Debug, Clone)]
pub struct ImportSpecifier {
  pub imported: String,
  pub local: String,
  pub span: Span,
}

/// Top-level `@import` declaration (ECSS module import, not a CSS `@import`).
///
/// - `kind == "named"` → `@import { Foo, Bar as Baz } from './file.ecss';`
/// - `kind == "namespace"` → `@import * from './file.ecss';`
#[napi(object)]
#[derive(Debug, Clone)]
pub struct ImportDecl {
  /// `"named"` or `"namespace"`.
  pub kind: String,
  /// Named specifiers (empty for namespace imports).
  pub specifiers: Vec<ImportSpecifier>,
  /// The raw source path as written in the source file (e.g. `./tokens.ecss`).
  pub source: String,
  /// Source location of the path string (the quoted value after `from`).
  pub source_span: Span,
  pub span: Span,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct EcssRule {
  /// Discriminant: "block" | "enum" | "const" | "qualified-rule" | "at-rule" | "import"
  pub kind: String,

  pub block: Option<BlockDecl>,
  pub enum_decl: Option<EnumDecl>,
  pub const_decl: Option<ConstDecl>,
  pub qualified_rule: Option<CssQualifiedRule>,
  pub at_rule: Option<CssRawAtRule>,
  /// Present when `kind == "import"`.
  pub import_decl: Option<ImportDecl>,
}

impl EcssRule {
  pub fn block(b: BlockDecl) -> Self {
    Self {
      kind: "block".into(),
      block: Some(b),
      enum_decl: None,
      const_decl: None,
      qualified_rule: None,
      at_rule: None,
      import_decl: None,
    }
  }

  pub fn enum_decl(e: EnumDecl) -> Self {
    Self {
      kind: "enum".into(),
      block: None,
      enum_decl: Some(e),
      const_decl: None,
      qualified_rule: None,
      at_rule: None,
      import_decl: None,
    }
  }

  pub fn const_decl(c: ConstDecl) -> Self {
    Self {
      kind: "const".into(),
      block: None,
      enum_decl: None,
      const_decl: Some(c),
      qualified_rule: None,
      at_rule: None,
      import_decl: None,
    }
  }

  pub fn qualified(q: CssQualifiedRule) -> Self {
    Self {
      kind: "qualified-rule".into(),
      block: None,
      enum_decl: None,
      const_decl: None,
      qualified_rule: Some(q),
      at_rule: None,
      import_decl: None,
    }
  }

  pub fn at_rule(r: CssRawAtRule) -> Self {
    Self {
      kind: "at-rule".into(),
      block: None,
      enum_decl: None,
      const_decl: None,
      qualified_rule: None,
      at_rule: Some(r),
      import_decl: None,
    }
  }

  pub fn import_decl(d: ImportDecl) -> Self {
    Self {
      kind: "import".into(),
      block: None,
      enum_decl: None,
      const_decl: None,
      qualified_rule: None,
      at_rule: None,
      import_decl: Some(d),
    }
  }
}

// ---------------------------------------------------------------------------
// @enum Name { values: "a", "b"; }
// @enum Name extends Parent { values: "c"; }
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct EnumDecl {
  pub name: String,
  /// Optional parent enum name from `@enum Name extends Parent { ... }`.
  pub extends: Option<String>,
  pub values: Vec<String>,
  /// Concatenated leading comments (`//`, `/* */`, `/** */`) attached to this
  /// declaration. `None` when no comment immediately precedes the `@enum`.
  pub doc_comment: Option<String>,
  pub span: Span,
}

// ---------------------------------------------------------------------------
// @block Name { @param ...; ...body... }
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct BlockDecl {
  pub name: String,
  /// Optional parent block name from `@block Name extends Parent { ... }`.
  pub extends: Option<String>,
  pub params: Vec<ParamDecl>,
  pub body: Vec<BlockItem>,
  /// Concatenated leading comments attached to this `@block` declaration.
  pub doc_comment: Option<String>,
  pub span: Span,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct ParamDecl {
  /// Parameter name including the `--` prefix (e.g. "--is-active").
  pub name: String,
  /// "string" | "number" | "unit" | "boolean" | "null" | "enum"
  pub param_type: String,
  /// For `param_type == "enum"`: the referenced `@enum` name.
  pub enum_name: Option<String>,
  pub optional: bool,
  pub default_value: Option<LiteralValue>,
  /// Concatenated leading comments attached to this `@param` declaration.
  pub doc_comment: Option<String>,
  pub span: Span,
}

// ---------------------------------------------------------------------------
// @const --name TYPE: literal;
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct ConstDecl {
  /// Const name including the `--` prefix.
  pub name: String,
  /// "string" | "number" | "unit" | "boolean" | "null" | "enum"
  pub value_type: String,
  /// For enum-typed const: the referenced `@enum` name.
  pub enum_name: Option<String>,
  pub value: LiteralValue,
  pub span: Span,
}

// ---------------------------------------------------------------------------
// Literal value (typed)
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiteralValue {
  /// "string" | "number" | "unit" | "boolean" | "null" | "color"
  pub kind: String,
  pub string: Option<String>,
  pub number: Option<f64>,
  pub unit_suffix: Option<String>,
  pub boolean: Option<bool>,
  /// For `kind == "color"`: the canonical (lower-cased + hex-normalised)
  /// textual representation of the color literal, e.g. `"#ffffff"` or
  /// `"rgb(0 0 0 / 0.5)"`.
  pub color: Option<String>,
  /// Source location of the literal token. Optional because some
  /// literals are synthesised by the const-substitution pass and have no
  /// position in the original source.
  pub span: Option<Span>,
}

impl LiteralValue {
  pub fn string(s: String) -> Self {
    Self {
      kind: "string".into(),
      string: Some(s),
      number: None,
      unit_suffix: None,
      boolean: None,
      color: None,
      span: None,
    }
  }

  pub fn number(n: f64) -> Self {
    Self {
      kind: "number".into(),
      string: None,
      number: Some(n),
      unit_suffix: None,
      boolean: None,
      color: None,
      span: None,
    }
  }

  pub fn unit(n: f64, suffix: String) -> Self {
    Self {
      kind: "unit".into(),
      string: None,
      number: Some(n),
      unit_suffix: Some(suffix),
      boolean: None,
      color: None,
      span: None,
    }
  }

  pub fn boolean(b: bool) -> Self {
    Self {
      kind: "boolean".into(),
      string: None,
      number: None,
      unit_suffix: None,
      boolean: Some(b),
      color: None,
      span: None,
    }
  }

  pub fn null() -> Self {
    Self {
      kind: "null".into(),
      string: None,
      number: None,
      unit_suffix: None,
      boolean: None,
      color: None,
      span: None,
    }
  }

  /// Builds a color literal from its canonical textual form. The caller is
  /// responsible for normalising the value (lower-casing function names and
  /// canonicalising hex notation via `colors::normalize_hex`).
  pub fn color(text: String) -> Self {
    Self {
      kind: "color".into(),
      string: None,
      number: None,
      unit_suffix: None,
      boolean: None,
      color: Some(text),
      span: None,
    }
  }

  #[must_use]
  pub fn with_span(mut self, span: Span) -> Self {
    self.span = Some(span);
    self
  }
}

// ---------------------------------------------------------------------------
// Items inside @block bodies, qualified rules, @if branches, etc.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// @element Name { ...body... }
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct ElementDecl {
  /// `PascalCase` element name.
  pub name: String,
  /// Body items (no @param, no nested @element allowed).
  pub body: Vec<BlockItem>,
  pub span: Span,
}

// ---------------------------------------------------------------------------
// @external Block, Block.Element { ...body... }
// ---------------------------------------------------------------------------

/// One target in an `@external` prelude: `BlockName` or `BlockName.ElementName`.
#[napi(object)]
#[derive(Debug, Clone)]
pub struct ExternalTarget {
  /// `PascalCase` block name.
  pub block_name: String,
  /// Optional `PascalCase` element name (from `Block.ElementName` syntax).
  pub element_name: Option<String>,
  pub span: Span,
}

/// `@external Block, Block.Element { ...body... }` — applies styles to a
/// descendant block (or element) selector within the current block context.
#[napi(object)]
#[derive(Debug, Clone)]
pub struct ExternalDecl {
  /// One or more targets (block or block.element references).
  pub targets: Vec<ExternalTarget>,
  /// Body items (no `@param` allowed; everything else is permitted, including
  /// `@element`, `@if`, nested `@external`, qualified rules, native at-rules).
  pub body: Vec<BlockItem>,
  pub span: Span,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct BlockItem {
  /// Discriminant: "declaration" | "qualified-rule" | "if-chain" | "at-rule" | "const" | "debug" | "element" | "external"
  pub kind: String,

  pub declaration: Option<CssDeclaration>,
  pub qualified_rule: Option<CssQualifiedRule>,
  pub if_chain: Option<IfChain>,
  pub at_rule: Option<CssRawAtRule>,
  pub const_decl: Option<ConstDecl>,
  pub debug: Option<DebugStmt>,
  pub element: Option<ElementDecl>,
  pub external: Option<ExternalDecl>,
}

impl BlockItem {
  pub fn declaration(d: CssDeclaration) -> Self {
    Self {
      kind: "declaration".into(),
      declaration: Some(d),
      qualified_rule: None,
      if_chain: None,
      at_rule: None,
      const_decl: None,
      debug: None,
      element: None,
      external: None,
    }
  }

  pub fn qualified(q: CssQualifiedRule) -> Self {
    Self {
      kind: "qualified-rule".into(),
      declaration: None,
      qualified_rule: Some(q),
      if_chain: None,
      at_rule: None,
      const_decl: None,
      debug: None,
      element: None,
      external: None,
    }
  }

  pub fn if_chain(c: IfChain) -> Self {
    Self {
      kind: "if-chain".into(),
      declaration: None,
      qualified_rule: None,
      if_chain: Some(c),
      at_rule: None,
      const_decl: None,
      debug: None,
      element: None,
      external: None,
    }
  }

  pub fn at_rule(r: CssRawAtRule) -> Self {
    Self {
      kind: "at-rule".into(),
      declaration: None,
      qualified_rule: None,
      if_chain: None,
      at_rule: Some(r),
      const_decl: None,
      debug: None,
      element: None,
      external: None,
    }
  }

  pub fn const_decl(c: ConstDecl) -> Self {
    Self {
      kind: "const".into(),
      declaration: None,
      qualified_rule: None,
      if_chain: None,
      at_rule: None,
      const_decl: Some(c),
      debug: None,
      element: None,
      external: None,
    }
  }

  pub fn debug(d: DebugStmt) -> Self {
    Self {
      kind: "debug".into(),
      declaration: None,
      qualified_rule: None,
      if_chain: None,
      at_rule: None,
      const_decl: None,
      debug: Some(d),
      element: None,
      external: None,
    }
  }

  pub fn element(e: ElementDecl) -> Self {
    Self {
      kind: "element".into(),
      declaration: None,
      qualified_rule: None,
      if_chain: None,
      at_rule: None,
      const_decl: None,
      debug: None,
      element: Some(e),
      external: None,
    }
  }

  pub fn external(e: ExternalDecl) -> Self {
    Self {
      kind: "external".into(),
      declaration: None,
      qualified_rule: None,
      if_chain: None,
      at_rule: None,
      const_decl: None,
      debug: None,
      element: None,
      external: Some(e),
    }
  }
}

// ---------------------------------------------------------------------------
// @debug arg1, arg2, ...;
// ---------------------------------------------------------------------------

/// A single `@debug` statement inside a block body.
///
/// Carries an ordered list of arguments — typed literals or `--ident`
/// references — to be emitted verbatim by `console.log` at runtime when the
/// `enableDebug` config flag is set. Outside `@block` bodies the parser
/// rejects `@debug` outright (see `EcssError::DebugAtTopLevel`).
#[napi(object)]
#[derive(Debug, Clone)]
pub struct DebugStmt {
  pub args: Vec<DebugArg>,
  pub span: Span,
}

/// One argument of a `@debug` statement.
///
/// `kind` is the discriminant: `"literal"` carries a typed [`LiteralValue`]
/// in `literal`; `"var"` carries a CSS variable reference (with `--` prefix)
/// in `var_name`. The const-substitution pass folds `var` arguments that
/// resolve to a `@const` into `literal` arguments.
#[napi(object)]
#[derive(Debug, Clone)]
pub struct DebugArg {
  /// Discriminant: "literal" | "var"
  pub kind: String,
  pub literal: Option<LiteralValue>,
  /// For `var`: the variable name including `--` prefix (e.g. "--variant").
  pub var_name: Option<String>,
  pub span: Span,
}

impl DebugArg {
  pub fn literal(value: LiteralValue, span: Span) -> Self {
    Self {
      kind: "literal".into(),
      literal: Some(value),
      var_name: None,
      span,
    }
  }

  pub fn var(name: String, span: Span) -> Self {
    Self {
      kind: "var".into(),
      literal: None,
      var_name: Some(name),
      span,
    }
  }
}

// ---------------------------------------------------------------------------
// CSS primitives
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct CssDeclaration {
  pub property: String,
  /// Tokenised value: `EcssVar { name }` for `--ident` references (without `var()`),
  /// otherwise `Raw { text }` for any other CSS token sequence (including native
  /// `var(--x)` calls, which are passed through unchanged).
  pub value_tokens: Vec<DeclValueToken>,
  pub important: bool,
  pub span: Span,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct DeclValueToken {
  /// Discriminant: "ecss-var" | "raw"
  pub kind: String,
  /// For `ecss-var`: the variable name including `--` prefix.
  pub name: Option<String>,
  /// For `raw`: a pass-through CSS text fragment.
  pub text: Option<String>,
}

impl DeclValueToken {
  pub fn ecss_var(name: String) -> Self {
    Self {
      kind: "ecss-var".into(),
      name: Some(name),
      text: None,
    }
  }

  pub fn raw(text: String) -> Self {
    Self {
      kind: "raw".into(),
      name: None,
      text: Some(text),
    }
  }
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct CssQualifiedRule {
  /// Raw selector text, e.g. "&:hover", "span", ".class > div"
  pub selector: String,
  pub body: Vec<BlockItem>,
  pub span: Span,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct CssRawAtRule {
  pub name: String,
  pub prelude: String,
  pub block: Option<String>,
  pub span: Span,
}

// ---------------------------------------------------------------------------
// @if / @elseif / @else
// ---------------------------------------------------------------------------

#[napi(object)]
#[derive(Debug, Clone)]
pub struct IfChain {
  pub if_clause: IfClause,
  pub else_if_clauses: Vec<IfClause>,
  pub else_body: Option<Vec<BlockItem>>,
  pub span: Span,
}

#[napi(object)]
#[derive(Debug, Clone)]
pub struct IfClause {
  /// JSON-serialized `ConditionExpr`. TypeScript sees `unknown`; use a type-guard to narrow.
  pub condition: serde_json::Value,
  pub body: Vec<BlockItem>,
  pub span: Span,
}

// ---------------------------------------------------------------------------
// Condition expressions (not exposed directly via napi — serialized to JSON)
//
// Shape of the JSON:
//   { kind: "var",        var: "--name" }
//   { kind: "literal",    value: <LiteralValue> }   // bare literal → JS-style truthiness
//   { kind: "not",        expr: <ConditionExpr> }
//   { kind: "comparison", left: <Operand>, op: "==" | "!=", right: <Operand> }
//   { kind: "and",        left: <ConditionExpr>, right: <ConditionExpr> }
//   { kind: "or",         left: <ConditionExpr>, right: <ConditionExpr> }
//
// Operand JSON:
//   { kind: "literal", value: <LiteralValue> }
//   { kind: "var",     var: "--name" }
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ConditionExpr {
  #[serde(rename = "var")]
  Var { var: String },

  #[serde(rename = "literal")]
  Literal { value: LiteralValue },

  #[serde(rename = "not")]
  Not { expr: Box<ConditionExpr> },

  #[serde(rename = "comparison")]
  Comparison {
    left: Operand,
    op: String,
    right: Operand,
  },

  #[serde(rename = "and")]
  And {
    left: Box<ConditionExpr>,
    right: Box<ConditionExpr>,
  },

  #[serde(rename = "or")]
  Or {
    left: Box<ConditionExpr>,
    right: Box<ConditionExpr>,
  },
}

impl ConditionExpr {
  pub fn var(name: String) -> Self {
    Self::Var { var: name }
  }

  pub fn literal(value: LiteralValue) -> Self {
    Self::Literal { value }
  }

  #[allow(clippy::should_implement_trait)]
  pub fn not(expr: ConditionExpr) -> Self {
    Self::Not {
      expr: Box::new(expr),
    }
  }

  pub fn comparison(left: Operand, op: String, right: Operand) -> Self {
    Self::Comparison { left, op, right }
  }

  pub fn and(left: ConditionExpr, right: ConditionExpr) -> Self {
    Self::And {
      left: Box::new(left),
      right: Box::new(right),
    }
  }

  pub fn or(left: ConditionExpr, right: ConditionExpr) -> Self {
    Self::Or {
      left: Box::new(left),
      right: Box::new(right),
    }
  }

  /// # Panics
  ///
  /// Panics if `ConditionExpr` fails to serialize, which should never happen
  /// since all its fields are JSON-compatible primitives.
  pub fn to_json(&self) -> serde_json::Value {
    serde_json::to_value(self).expect("ConditionExpr is always serializable")
  }
}

/// Right-hand side of a comparison: a literal value or a variable reference
/// (param or const). Const refs are resolved to literals later, in the
/// transformer's const-substitution pass.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Operand {
  #[serde(rename = "literal")]
  Literal { value: LiteralValue },

  #[serde(rename = "var")]
  Var { var: String },
}

impl Operand {
  pub fn literal(v: LiteralValue) -> Self {
    Self::Literal { value: v }
  }

  pub fn variable(name: String) -> Self {
    Self::Var { var: name }
  }
}
