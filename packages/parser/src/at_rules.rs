//! Whitelist of at-rules accepted by the ECSS parser.
//!
//! ECSS is intentionally strict: every `@xyz` directive must be either an
//! ECSS-specific construct (handled by explicit `match` arms in
//! [`crate::parser`]) or a native CSS at-rule on the lists below. Anything
//! else surfaces as [`crate::error::EcssError::UnknownAtRule`] during parsing
//! so typos and unsupported (or vendor-prefixed) syntax fail loudly instead of
//! silently passing through to the generated CSS.
//!
//! The lists are intentionally closed and hand-maintained — vendor-prefixed
//! variants (`@-webkit-keyframes`, `@-moz-document`, …) are NOT accepted.

/// Native CSS at-rules that are only meaningful at the top level of a
/// stylesheet (never inside a `@block` body or a qualified rule).
pub const NATIVE_TOP_LEVEL_ONLY: &[&str] = &["charset", "import", "namespace"];

/// Native CSS at-rules that may appear both at the top level and nested
/// inside another rule body.
pub const NATIVE_NESTABLE: &[&str] = &[
  "media",
  "supports",
  "container",
  "layer",
  "scope",
  "starting-style",
  "page",
  "font-face",
  "keyframes",
  "counter-style",
  "font-feature-values",
  "font-palette-values",
  "property",
  "view-transition",
  "position-try",
];

/// Returns `true` for native CSS at-rules permitted at the top level of an
/// ECSS stylesheet. ECSS-specific names (`enum`, `block`, `const`, …) are
/// handled by dedicated arms in the parser before this function is consulted.
pub fn is_allowed_top_level(name: &str) -> bool {
  NATIVE_TOP_LEVEL_ONLY.contains(&name) || NATIVE_NESTABLE.contains(&name)
}

/// Returns `true` for native CSS at-rules permitted inside a rule body
/// (a `@block` body, a qualified rule, or an `@if`/`@elseif`/`@else` branch).
pub fn is_allowed_in_body(name: &str) -> bool {
  NATIVE_NESTABLE.contains(&name)
}

/// Comma-separated list of every accepted at-rule name (native + ECSS),
/// each prefixed with `@`. Used to render a helpful error message when an
/// unknown directive is encountered.
pub fn allowed_top_level_list() -> String {
  let mut names: Vec<&str> =
    Vec::with_capacity(NATIVE_TOP_LEVEL_ONLY.len() + NATIVE_NESTABLE.len() + 3);
  names.extend(NATIVE_TOP_LEVEL_ONLY);
  names.extend(NATIVE_NESTABLE);
  names.extend(["enum", "block", "const"]);
  format_at_list(&names)
}

/// Comma-separated list of every accepted body-scope at-rule name.
pub fn allowed_in_body_list() -> String {
  let mut names: Vec<&str> = Vec::with_capacity(NATIVE_NESTABLE.len() + 8);
  names.extend(NATIVE_NESTABLE);
  names.extend([
    "if", "elseif", "else", "const", "debug", "param", "element", "external",
  ]);
  format_at_list(&names)
}

fn format_at_list(names: &[&str]) -> String {
  let mut out = String::with_capacity(names.iter().map(|n| n.len() + 3).sum());
  for (i, n) in names.iter().enumerate() {
    if i > 0 {
      out.push_str(", ");
    }
    out.push('@');
    out.push_str(n);
  }
  out
}
