//! Helpers for typed literal validation (units, type names, identifiers).

use cssparser::{ParseError as CssParseError, Parser};

use crate::error::EcssError;

/// Fixed list of allowed unit suffixes. Mirrored in `@ecss/transformer` for
/// generating the `Unit` TS union and validating typed `unit` literals.
pub const KNOWN_UNITS: &[&str] = &[
  // absolute
  "px", "cm", "mm", "q", "in", "pt", "pc", // font-relative
  "em", "rem", "ex", "rex", "cap", "rcap", "ch", "rch", "ic", "ric", "lh",
  "rlh", // viewport
  "vw", "vh", "vmin", "vmax", "vi", "vb", "svw", "svh", "lvw", "lvh", "dvw",
  "dvh", // container query units
  "cqw", "cqh", "cqi", "cqb", "cqmin", "cqmax", // angles
  "deg", "grad", "rad", "turn", // time
  "s", "ms", // frequency
  "hz", "khz", // resolution
  "dpi", "dpcm", "dppx", "x",  // grid
  "fr", // percentage
  "%",
];

pub fn is_known_unit(suffix: &str) -> bool {
  KNOWN_UNITS.contains(&suffix)
}

/// Reject any unit suffix that is not strictly lowercase.
pub fn validate_unit_suffix<'i>(
  input: &mut Parser<'i, '_>,
  suffix: &str,
) -> Result<(), CssParseError<'i, EcssError>> {
  if suffix.chars().any(|c| c.is_ascii_uppercase()) {
    return Err(
      input.new_custom_error(EcssError::InvalidUnitCase(suffix.to_string())),
    );
  }
  Ok(())
}

/// One of the built-in primitive type names.
pub fn is_primitive_type(name: &str) -> bool {
  matches!(
    name,
    "string" | "number" | "unit" | "boolean" | "null" | "color"
  )
}

/// Returns true when `name` looks like a `PascalCase` identifier:
/// starts with an ASCII upper-case letter and contains only ASCII alphanumerics.
pub fn is_pascal_case(name: &str) -> bool {
  let mut chars = name.chars();
  match chars.next() {
    Some(c) if c.is_ascii_uppercase() => {}
    _ => return false,
  }
  chars.all(|c| c.is_ascii_alphanumeric())
}
