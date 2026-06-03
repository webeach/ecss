//! Color literal helpers shared across the parser and transformer.
//!
//! ECSS supports a `color` typed literal accepting:
//!   - hex notation: `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` (case-insensitive)
//!   - color functions from [`KNOWN_COLOR_FUNCTIONS`] such as
//!     `rgb(...)`, `hsl(...)`, `oklch(...)`, `color-mix(...)`, etc.
//!
//! Bare CSS named colors (`red`, `blue`, …) are intentionally **not** accepted
//! and surface as parse errors.

/// Allowed CSS color function names (lower-case, ASCII).
///
/// Mirrored in `packages/transformer/src/colors.ts`. Keep both lists in sync
/// when adding new functions.
pub const KNOWN_COLOR_FUNCTIONS: &[&str] = &[
  "rgb",
  "rgba",
  "hsl",
  "hsla",
  "hwb",
  "lab",
  "lch",
  "oklab",
  "oklch",
  "color",
  "color-mix",
];

/// Returns true when `name` (compared case-insensitively) is one of the
/// recognised CSS color function names.
pub fn is_known_color_function(name: &str) -> bool {
  let lower = name.to_ascii_lowercase();
  KNOWN_COLOR_FUNCTIONS.iter().any(|known| *known == lower)
}

/// Returns true when `s` is a syntactically valid hex color body, i.e. 3, 4,
/// 6 or 8 hexadecimal characters (without the leading `#`).
pub fn is_valid_hex_body(s: &str) -> bool {
  matches!(s.len(), 3 | 4 | 6 | 8) && s.chars().all(|c| c.is_ascii_hexdigit())
}

/// Normalises a hex color literal into the canonical `#rrggbb[aa]` form.
///
/// - `#rgb`  → `#rrggbb`
/// - `#rgba` → `#rrggbb` when alpha expands to `ff`, otherwise `#rrggbbaa`
/// - `#rrggbb` → `#rrggbb`
/// - `#rrggbbaa` → `#rrggbb` when `aa == ff`, otherwise `#rrggbbaa`
///
/// The result is always lower-case. Caller must ensure `body` passes
/// [`is_valid_hex_body`]; otherwise the original input is returned unchanged.
pub fn normalize_hex(body: &str) -> String {
  if !is_valid_hex_body(body) {
    return format!("#{body}");
  }
  let lower = body.to_ascii_lowercase();
  let bytes = lower.as_bytes();
  let (r, g, b, a) = match bytes.len() {
    3 => (
      double(bytes[0]),
      double(bytes[1]),
      double(bytes[2]),
      "ff".to_string(),
    ),
    4 => (
      double(bytes[0]),
      double(bytes[1]),
      double(bytes[2]),
      double(bytes[3]),
    ),
    6 => (
      pair(&lower, 0),
      pair(&lower, 2),
      pair(&lower, 4),
      "ff".to_string(),
    ),
    8 => (
      pair(&lower, 0),
      pair(&lower, 2),
      pair(&lower, 4),
      pair(&lower, 6),
    ),
    _ => return format!("#{lower}"),
  };
  if a == "ff" {
    format!("#{r}{g}{b}")
  } else {
    format!("#{r}{g}{b}{a}")
  }
}

fn double(byte: u8) -> String {
  let c = byte as char;
  format!("{c}{c}")
}

fn pair(s: &str, idx: usize) -> String {
  s[idx..idx + 2].to_string()
}

/// Lower-cases `name` (the function identifier) and joins it with the
/// (already-trimmed) `inner` arguments to form the canonical raw string
/// representation of a color function call: `name(inner)`.
pub fn build_color_function(name: &str, inner: &str) -> String {
  format!("{}({})", name.to_ascii_lowercase(), inner.trim())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn normalises_short_hex() {
    assert_eq!(normalize_hex("fff"), "#ffffff");
    assert_eq!(normalize_hex("ABC"), "#aabbcc");
  }

  #[test]
  fn collapses_full_alpha() {
    assert_eq!(normalize_hex("FFFFFFFF"), "#ffffff");
    assert_eq!(normalize_hex("ffff"), "#ffffff");
  }

  #[test]
  fn keeps_partial_alpha() {
    assert_eq!(normalize_hex("FFFFFF80"), "#ffffff80");
    assert_eq!(normalize_hex("abc8"), "#aabbcc88");
  }

  #[test]
  fn lowercases_six_digit() {
    assert_eq!(normalize_hex("AaBbCc"), "#aabbcc");
  }

  #[test]
  fn rejects_named_function_case_sensitively() {
    assert!(is_known_color_function("rgb"));
    assert!(is_known_color_function("RGB"));
    assert!(is_known_color_function("color-mix"));
    assert!(!is_known_color_function("calc"));
  }
}
