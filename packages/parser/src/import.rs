//! Pre-tokenisation pass that extracts ECSS module-import declarations.
//!
//! The CSS grammar treats `{` as a block opener, so cssparser cannot parse
//! `@import { Foo } from '...'` as an at-rule prelude. We solve this by
//! scanning the source **before** cssparser sees it, extracting every ECSS
//! import, and replacing the matched region with an equal-length sequence of
//! spaces (newlines are preserved so all subsequent `cssparser::SourceLocation`
//! values remain valid).
//!
//! This pass must be called **after** `strip_line_comments` so that `//`
//! comments have already been erased.
//!
//! Supported syntax (top-level only):
//! ```ecss
//! @import { Foo, Bar as Baz } from './file.ecss';
//! @import { --my-color, --bg as --page-bg } from './tokens.ecss';
//! @import * from './file.ecss';
//! ```
//!
//! Native CSS `@import` (`@import './classic.css';`) is left untouched.

use crate::ast::{ImportDecl, ImportSpecifier, Span};
use crate::error::ParseError;

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/// Scan `source` for ECSS module imports, extract them, and replace each
/// matched source region with spaces (preserving newlines).
///
/// Returns `(modified_source, imports_in_order)`.  On a malformed ECSS import
/// pattern a [`ParseError`] is returned immediately.
#[allow(clippy::too_many_lines, clippy::many_single_char_names)]
pub fn extract_ecss_imports(
  source: &str,
) -> Result<(String, Vec<ImportDecl>), ParseError> {
  let bytes = source.as_bytes();
  let n = bytes.len();
  let mut out: Vec<u8> = bytes.to_vec();
  let mut imports: Vec<ImportDecl> = Vec::new();

  let mut i = 0usize;
  let mut line = 1u32;
  let mut col = 1u32;

  // Track nesting so we only match @import at brace-depth 0.
  let mut brace_depth: u32 = 0;
  let mut in_block_comment = false;
  let mut in_string: Option<u8> = None; // b'\'' or b'"'

  while i < n {
    let b = bytes[i];

    // ── inside block comment ──────────────────────────────────────────────
    if in_block_comment {
      if b == b'*' && i + 1 < n && bytes[i + 1] == b'/' {
        advance_pos(bytes[i + 1], &mut line, &mut col);
        i += 2;
        in_block_comment = false;
      } else {
        advance_pos(b, &mut line, &mut col);
        i += 1;
      }
      continue;
    }

    // ── inside string ─────────────────────────────────────────────────────
    if let Some(q) = in_string {
      if b == b'\\' && i + 1 < n {
        // Skip two bytes (escape sequence).
        advance_pos(b, &mut line, &mut col);
        advance_pos(bytes[i + 1], &mut line, &mut col);
        i += 2;
      } else if b == q || b == b'\n' {
        // Closing quote or unescaped newline (invalid but recover).
        in_string = None;
        advance_pos(b, &mut line, &mut col);
        i += 1;
      } else {
        advance_pos(b, &mut line, &mut col);
        i += 1;
      }
      continue;
    }

    // ── block comment start ───────────────────────────────────────────────
    if b == b'/' && i + 1 < n && bytes[i + 1] == b'*' {
      in_block_comment = true;
      advance_pos(b, &mut line, &mut col);
      advance_pos(bytes[i + 1], &mut line, &mut col);
      i += 2;
      continue;
    }

    // ── string start ──────────────────────────────────────────────────────
    if b == b'"' || b == b'\'' {
      in_string = Some(b);
      advance_pos(b, &mut line, &mut col);
      i += 1;
      continue;
    }

    // ── track brace depth ─────────────────────────────────────────────────
    if b == b'{' {
      brace_depth += 1;
      advance_pos(b, &mut line, &mut col);
      i += 1;
      continue;
    }
    if b == b'}' {
      brace_depth = brace_depth.saturating_sub(1);
      advance_pos(b, &mut line, &mut col);
      i += 1;
      continue;
    }

    // ── attempt to match ECSS @import at top level ───────────────────────
    if b == b'@' && brace_depth == 0 {
      let start_i = i;
      let start_line = line;
      let start_col = col;

      // Check for `import` keyword immediately after `@`.
      if match_keyword(bytes, i + 1, b"import").is_some() {
        let keyword_end = i + 1 + 6; // len("import")
        let mut j = skip_ws(bytes, keyword_end);

        if j < n && bytes[j] == b'{' {
          // ── named import: @import { ... } from '...'; ──
          j += 1; // skip `{`
          match parse_named_specifiers(bytes, j, start_i, start_line, start_col)
          {
            Ok((specifiers, after_brace)) => {
              let mut k = skip_ws(bytes, after_brace);
              if match_keyword(bytes, k, b"from").is_some() {
                k = skip_ws(bytes, k + 4);
                match parse_string_literal(bytes, k, start_line, start_col) {
                  Ok((path, after_path)) => {
                    let m = skip_ws(bytes, after_path);
                    if m < n && bytes[m] == b';' {
                      let end_i = m + 1;
                      let (end_line, end_col) = offset_to_loc(
                        bytes, start_i, end_i, start_line, start_col,
                      );
                      // k points at the opening quote; after_path points past the closing quote.
                      let (src_line, src_col) = offset_to_loc(
                        bytes,
                        start_i,
                        k + 1,
                        start_line,
                        start_col,
                      );
                      let (src_end_line, src_end_col) = offset_to_loc(
                        bytes,
                        start_i,
                        after_path - 1,
                        start_line,
                        start_col,
                      );
                      blank_region(&mut out, start_i, end_i);
                      imports.push(ImportDecl {
                        kind: "named".into(),
                        specifiers,
                        source: path,
                        source_span: Span {
                          line: src_line,
                          column: src_col,
                          end_line: src_end_line,
                          end_column: src_end_col,
                        },
                        span: Span {
                          line: start_line,
                          column: start_col,
                          end_line,
                          end_column: end_col,
                        },
                      });
                      skip_to(bytes, start_i, end_i, &mut line, &mut col);
                      i = end_i;
                      continue;
                    }
                    // Missing `;` — let cssparser handle what's left (it will error).
                  }
                  Err(e) => return Err(e),
                }
              } else {
                return Err(ParseError::new(
                  "Expected 'from' after import specifiers",
                  start_line,
                  start_col,
                ));
              }
            }
            Err(e) => return Err(e),
          }
        } else if j < n && bytes[j] == b'*' {
          // ── namespace import: @import * from '...'; ──
          let mut k = skip_ws(bytes, j + 1);
          if match_keyword(bytes, k, b"from").is_some() {
            k = skip_ws(bytes, k + 4);
            match parse_string_literal(bytes, k, start_line, start_col) {
              Ok((path, after_path)) => {
                let m = skip_ws(bytes, after_path);
                if m < n && bytes[m] == b';' {
                  let end_i = m + 1;
                  let (end_line, end_col) =
                    offset_to_loc(bytes, start_i, end_i, start_line, start_col);
                  let (src_line, src_col) =
                    offset_to_loc(bytes, start_i, k + 1, start_line, start_col);
                  let (src_end_line, src_end_col) = offset_to_loc(
                    bytes,
                    start_i,
                    after_path - 1,
                    start_line,
                    start_col,
                  );
                  blank_region(&mut out, start_i, end_i);
                  imports.push(ImportDecl {
                    kind: "namespace".into(),
                    specifiers: vec![],
                    source: path,
                    source_span: Span {
                      line: src_line,
                      column: src_col,
                      end_line: src_end_line,
                      end_column: src_end_col,
                    },
                    span: Span {
                      line: start_line,
                      column: start_col,
                      end_line,
                      end_column: end_col,
                    },
                  });
                  skip_to(bytes, start_i, end_i, &mut line, &mut col);
                  i = end_i;
                  continue;
                }
              }
              Err(e) => return Err(e),
            }
          }
          // If `from` or `;` not found fall through — maybe it's something
          // else; cssparser will produce an appropriate error.
        }
        // Not a recognised ECSS import pattern → fall through.
      }
    }

    // ── normal byte ───────────────────────────────────────────────────────
    advance_pos(b, &mut line, &mut col);
    i += 1;
  }

  let result = String::from_utf8(out)
    .expect("blanking only replaces ASCII; UTF-8 is preserved");
  Ok((result, imports))
}

// ---------------------------------------------------------------------------
// Specifier / string literal parsers
// ---------------------------------------------------------------------------

/// Parse a `{ name (, name)* }` block and return `(specifiers, pos_after_})`.
/// Accepts both `PascalCase` identifiers (`Foo`) and CSS custom-property names
/// (`--name`). Trailing comma is allowed; `as` renames the local binding.
fn parse_named_specifiers(
  bytes: &[u8],
  mut i: usize,
  import_start: usize,
  err_line: u32,
  err_col: u32,
) -> Result<(Vec<ImportSpecifier>, usize), ParseError> {
  let n = bytes.len();
  let mut specifiers: Vec<ImportSpecifier> = Vec::new();
  let mut first = true;

  loop {
    i = skip_ws(bytes, i);
    if i >= n {
      return Err(ParseError::new(
        "Unterminated import specifier list (expected '}')",
        err_line,
        err_col,
      ));
    }

    if bytes[i] == b'}' {
      if first {
        return Err(ParseError::new(
          "Empty import specifier list — expected at least one name",
          err_line,
          err_col,
        ));
      }
      return Ok((specifiers, i + 1));
    }

    // Record byte offset of the imported name so we can compute its span.
    let imported_byte_start = i;
    let (imported, after_imported) =
      parse_import_name(bytes, i, err_line, err_col)?;
    let imported_byte_end = after_imported;
    i = skip_ws(bytes, after_imported);

    // Optional `as <local>`.
    let local = if match_keyword(bytes, i, b"as").is_some() {
      i = skip_ws(bytes, i + 2);
      let (local_name, after_local) =
        parse_import_name(bytes, i, err_line, err_col)?;
      i = skip_ws(bytes, after_local);
      local_name
    } else {
      imported.clone()
    };

    // Reject duplicate local bindings.
    if specifiers
      .iter()
      .any(|s: &ImportSpecifier| s.local == local)
    {
      return Err(ParseError::new(
        format!("Duplicate import binding '{local}'"),
        err_line,
        err_col,
      ));
    }

    // Compute the real source location of the imported name.
    let (name_line, name_col) = offset_to_loc(
      bytes,
      import_start,
      imported_byte_start,
      err_line,
      err_col,
    );
    let (name_end_line, name_end_col) =
      offset_to_loc(bytes, import_start, imported_byte_end, err_line, err_col);

    specifiers.push(ImportSpecifier {
      imported,
      local,
      span: Span {
        line: name_line,
        column: name_col,
        end_line: name_end_line,
        end_column: name_end_col,
      },
    });
    first = false;

    i = skip_ws(bytes, i);
    // Consume optional comma.
    if i < n && bytes[i] == b',' {
      i += 1;
    }
  }
}

/// Parse a single import name: either a `PascalCase` ident or a `--name` custom
/// property. Returns `(name_string, position_after_name)`.
fn parse_import_name(
  bytes: &[u8],
  i: usize,
  err_line: u32,
  err_col: u32,
) -> Result<(String, usize), ParseError> {
  let n = bytes.len();
  if i >= n {
    return Err(ParseError::new(
      "Expected identifier in import specifier",
      err_line,
      err_col,
    ));
  }

  // CSS custom property: `--name`
  if i + 1 < n && bytes[i] == b'-' && bytes[i + 1] == b'-' {
    let mut j = i + 2;
    while j < n && is_ident_byte(bytes[j]) {
      j += 1;
    }
    if j == i + 2 {
      return Err(ParseError::new(
        "Expected identifier after '--' in import specifier",
        err_line,
        err_col,
      ));
    }
    return Ok((String::from_utf8_lossy(&bytes[i..j]).into_owned(), j));
  }

  // PascalCase identifier (must start with uppercase letter A-Z).
  if i < n && bytes[i].is_ascii_uppercase() {
    let mut j = i + 1;
    while j < n && (bytes[j].is_ascii_alphanumeric() || bytes[j] == b'_') {
      j += 1;
    }
    return Ok((String::from_utf8_lossy(&bytes[i..j]).into_owned(), j));
  }

  Err(ParseError::new(
    format!(
      "Expected PascalCase identifier or '--name' in import specifier, got '{}'",
      bytes[i] as char
    ),
    err_line,
    err_col,
  ))
}

/// Parse a single- or double-quoted string literal. Returns `(content, pos_after_closing_quote)`.
fn parse_string_literal(
  bytes: &[u8],
  i: usize,
  err_line: u32,
  err_col: u32,
) -> Result<(String, usize), ParseError> {
  let n = bytes.len();
  if i >= n {
    return Err(ParseError::new(
      "Expected string literal for import source path",
      err_line,
      err_col,
    ));
  }
  let quote = bytes[i];
  if quote != b'\'' && quote != b'"' {
    return Err(ParseError::new(
      format!(
        "Expected string literal for import path, got '{}'",
        quote as char
      ),
      err_line,
      err_col,
    ));
  }
  let mut j = i + 1;
  let mut content: Vec<u8> = Vec::new();
  while j < n {
    let b = bytes[j];
    if b == b'\\' && j + 1 < n {
      content.push(bytes[j + 1]);
      j += 2;
    } else if b == quote {
      j += 1;
      return Ok((String::from_utf8_lossy(&content).into_owned(), j));
    } else if b == b'\n' {
      return Err(ParseError::new(
        "Unterminated string literal in import path",
        err_line,
        err_col,
      ));
    } else {
      content.push(b);
      j += 1;
    }
  }
  Err(ParseError::new(
    "Unterminated string literal in import path",
    err_line,
    err_col,
  ))
}

// ---------------------------------------------------------------------------
// Low-level helpers
// ---------------------------------------------------------------------------

#[inline]
fn advance_pos(b: u8, line: &mut u32, col: &mut u32) {
  if b == b'\n' {
    *line += 1;
    *col = 1;
  } else {
    *col += 1;
  }
}

/// Advance line/col from offset `start` to `end` by scanning bytes.
fn skip_to(
  bytes: &[u8],
  start: usize,
  end: usize,
  line: &mut u32,
  col: &mut u32,
) {
  for &b in &bytes[start..end] {
    advance_pos(b, line, col);
  }
}

/// Compute `(line, col)` after scanning `bytes[start..end]` starting from
/// `(start_line, start_col)`.
fn offset_to_loc(
  bytes: &[u8],
  start: usize,
  end: usize,
  start_line: u32,
  start_col: u32,
) -> (u32, u32) {
  let mut line = start_line;
  let mut col = start_col;
  for &b in &bytes[start..end] {
    advance_pos(b, &mut line, &mut col);
  }
  (line, col)
}

/// Skip ASCII whitespace (space, tab, newline, carriage return).
fn skip_ws(bytes: &[u8], mut i: usize) -> usize {
  while i < bytes.len()
    && (bytes[i] == b' '
      || bytes[i] == b'\t'
      || bytes[i] == b'\n'
      || bytes[i] == b'\r')
  {
    i += 1;
  }
  i
}

/// Match `keyword` at `bytes[i..]`. Requires that the byte immediately after
/// the keyword is NOT an ident-continuation character (i.e. it's a word
/// boundary). Returns `Some(i + keyword.len())` on match.
fn match_keyword(bytes: &[u8], i: usize, keyword: &[u8]) -> Option<usize> {
  let end = i.checked_add(keyword.len())?;
  if end > bytes.len() {
    return None;
  }
  if &bytes[i..end] != keyword {
    return None;
  }
  // Keyword boundary check.
  if end < bytes.len() && is_ident_byte(bytes[end]) {
    return None;
  }
  Some(end)
}

fn is_ident_byte(b: u8) -> bool {
  b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

/// Replace all bytes in `out[start..end]` with spaces, preserving newlines.
fn blank_region(out: &mut [u8], start: usize, end: usize) {
  for b in &mut out[start..end] {
    if *b != b'\n' {
      *b = b' ';
    }
  }
}
