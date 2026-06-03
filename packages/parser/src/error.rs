//! Parse error types for ECSS.

use std::fmt;

/// A parse error with source location.
#[derive(Debug, Clone)]
pub struct ParseError {
  pub message: String,
  pub line: u32,
  pub column: u32,
}

impl ParseError {
  pub fn new(message: impl Into<String>, line: u32, column: u32) -> Self {
    Self {
      message: message.into(),
      line,
      column,
    }
  }
}

impl fmt::Display for ParseError {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    write!(f, "[{}:{}] {}", self.line, self.column, self.message)
  }
}

impl std::error::Error for ParseError {}

/// Convert a `ParseError` into a `napi::Error` so it becomes a JS Error.
impl From<ParseError> for napi::Error {
  fn from(e: ParseError) -> Self {
    napi::Error::from_reason(e.to_string())
  }
}

/// Our custom error kind used with cssparser.
#[allow(dead_code)]
#[derive(Debug, Clone)]
pub enum EcssError {
  UnexpectedToken(String),
  ExpectedIdent,
  ExpectedBlock,
  ExpectedValues,
  ExpectedQuotedString,
  ExpectedPascalCase(String),
  ExpectedType,
  UnknownType(String),
  ExpectedOperand,
  ExpectedLiteral,
  InvalidLiteral(String),
  InvalidUnitCase(String),
  UnknownUnit(String),
  /// `#xxx` token with a body that is not 3, 4, 6 or 8 hex digits.
  InvalidHexColor(String),
  /// Function call expected to be a recognised CSS color function but its
  /// name was not on the whitelist (`rgb`, `hsl`, `oklch`, …).
  UnknownColorFunction(String),
  ParamAfterBody,
  InvalidArgument(String),
  InvalidCondition(String),
  UnexpectedElse,
  DebugAtTopLevel,
  EmptyDebugArgs,
  /// `@element` used at the top level of the stylesheet (outside any `@block`).
  ElementOutsideBlock,
  /// `@element` nested inside another `@element` body.
  ElementInsideElement,
  /// `@param` used inside an `@element` body (elements have no parameters).
  ParamInsideElement,
  /// `@external` used at the top level of the stylesheet (outside any `@block`).
  ExternalOutsideBlock,
  /// `@param` used inside an `@external` body.
  ParamInsideExternal,
  /// `@import` with ECSS module-import syntax was found inside a rule body.
  ImportInBody,
  /// `@<name>` is not on the whitelist of accepted at-rules. `in_body` is
  /// `true` when the directive was used inside a rule body (a `@block` body,
  /// a qualified rule, or an `@if`/`@elseif`/`@else` branch) and `false`
  /// when it appeared at the top level of the stylesheet.
  UnknownAtRule {
    name: String,
    in_body: bool,
  },
  Custom(String),
}

impl fmt::Display for EcssError {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    match self {
      Self::UnexpectedToken(t) => write!(f, "Unexpected token: {t}"),
      Self::ExpectedIdent => write!(f, "Expected identifier"),
      Self::ExpectedBlock => write!(f, "Expected '{{' block"),
      Self::ExpectedValues => {
        write!(f, "Expected 'values:' inside @enum")
      }
      Self::ExpectedQuotedString => {
        write!(f, "Expected quoted string literal")
      }
      Self::ExpectedPascalCase(name) => {
        write!(f, "Identifier `{name}` must be in PascalCase")
      }
      Self::ExpectedType => write!(
        f,
        "Expected type: 'string' | 'number' | 'unit' | 'boolean' | 'null' | <EnumName>"
      ),
      Self::UnknownType(t) => write!(f, "Unknown type: `{t}`"),
      Self::ExpectedOperand => {
        write!(f, "Expected literal or variable reference")
      }
      Self::ExpectedLiteral => write!(f, "Expected literal value"),
      Self::InvalidLiteral(s) => write!(f, "Invalid literal: {s}"),
      Self::InvalidUnitCase(s) => {
        write!(f, "Unit suffix `{s}` must be lowercase")
      }
      Self::UnknownUnit(s) => write!(f, "Unknown unit suffix `{s}`"),
      Self::InvalidHexColor(s) => write!(
        f,
        "Invalid hex color `#{s}`: expected 3, 4, 6 or 8 hexadecimal digits"
      ),
      Self::UnknownColorFunction(s) => {
        let allowed = crate::colors::KNOWN_COLOR_FUNCTIONS.join(", ");
        write!(f, "Unknown color function `{s}(...)`. Allowed: {allowed}")
      }
      Self::ParamAfterBody => write!(
        f,
        "@param declarations must appear at the beginning of @block body, before any other items"
      ),
      Self::InvalidArgument(s) => write!(f, "Invalid argument: {s}"),
      Self::InvalidCondition(s) => write!(f, "Invalid condition: {s}"),
      Self::UnexpectedElse => write!(f, "@else without preceding @if"),
      Self::DebugAtTopLevel => write!(
        f,
        "@debug must be used inside a @block body (top-level @debug is not allowed)"
      ),
      Self::EmptyDebugArgs => {
        write!(f, "@debug requires at least one argument")
      }
      Self::ElementOutsideBlock => write!(
        f,
        "@element must be used inside a @block body (top-level @element is not allowed)"
      ),
      Self::ElementInsideElement => {
        write!(f, "@element cannot be nested inside another @element")
      }
      Self::ParamInsideElement => write!(
        f,
        "@param is not allowed inside @element (elements have no parameters)"
      ),
      Self::ExternalOutsideBlock => write!(
        f,
        "@external must be used inside a @block body (top-level @external is not allowed)"
      ),
      Self::ParamInsideExternal => write!(
        f,
        "@param is not allowed inside @external (use @param in the enclosing @block)"
      ),
      Self::ImportInBody => write!(
        f,
        "@import cannot be used inside a block body — module imports must be at the top level"
      ),
      Self::UnknownAtRule { name, in_body } => {
        let allowed = if *in_body {
          crate::at_rules::allowed_in_body_list()
        } else {
          crate::at_rules::allowed_top_level_list()
        };
        let scope = if *in_body { " in this scope" } else { "" };
        write!(
          f,
          "Unknown at-rule: @{name}{scope}. Allowed at-rules: {allowed}"
        )
      }
      Self::Custom(s) => write!(f, "{s}"),
    }
  }
}
