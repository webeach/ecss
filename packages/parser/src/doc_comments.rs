//! Pre-tokenisation pass that collects every leading comment in the source so
//! that the parser can later attach JSDoc-style documentation to `@block`,
//! `@enum`, and `@param` declarations.
//!
//! Mirrors the state machine in `comments.rs` (strings, URLs, escape, block
//! comments) but instead of stripping the comments we record their `(line,
//! column)` ranges and normalised text. Two API points:
//!
//! - [`extract_doc_comments`] scans the *original* source (before
//!   `strip_line_comments` runs — otherwise `// ...` would already be blanked
//!   out) and returns a `Vec<DocComment>` sorted by start position.
//! - [`attach_doc`] takes a target declaration position and walks the comment
//!   list backwards, concatenating every comment that is contiguous with the
//!   target (no blank line in between) and contiguous with each other.
//!
//! All positions are 1-based and char-based — matching `cssparser::SourceLocation`
//! after the `+1` line normalisation that `make_span` performs.

use std::cmp::Ordering;

#[derive(Debug, Clone)]
pub struct DocComment {
  /// 1-based char column where the `//` or `/*` starts.
  pub start_line: u32,
  pub start_column: u32,
  /// 1-based; for line comments this is the column of `\n` (or EOF + 1); for
  /// block comments it's the column right after the closing `*/`.
  pub end_line: u32,
  pub end_column: u32,
  /// Normalised text: leading `//` / `/*` / `*/` and per-line ` * ` prefix
  /// removed, surrounding whitespace trimmed.
  pub text: String,
}

/// Scans `source` for every line- and block-comment outside of strings and
/// `url(...)` arguments. Result is sorted by `(start_line, start_column)`.
#[allow(clippy::too_many_lines)]
pub fn extract_doc_comments(source: &str) -> Vec<DocComment> {
  let mut out: Vec<DocComment> = Vec::new();
  let bytes = source.as_bytes();
  let len = bytes.len();
  let mut state = State::Normal;
  let mut i = 0usize;

  // Inline (line, col) tracking. `col` counts CHARACTERS (not bytes) — to
  // align with `cssparser::SourceLocation::column`, which is 1-based and
  // char-based for ASCII; for non-ASCII bytes it's the count of code points
  // up to the start of the current char. `cssparser` actually uses
  // *byte* offsets internally and reports the column as 1-based bytes but in
  // practice ASCII vs non-ASCII gives matching numbers because column is
  // re-derived per line. We intentionally count chars to keep emoji/cyrillic
  // doc-blocks aligned with cssparser's columns; if that ever drifts the
  // tests will catch it.
  let mut line: u32 = 1;
  let mut col: u32 = 1;

  while i < len {
    let b = bytes[i];

    match state {
      State::Normal => {
        // Backslash escape: `\X` always copies through, even `\/`.
        if b == b'\\' && i + 1 < len {
          // Advance over the escape and the escaped byte. Update positions
          // for both bytes (the second may be ASCII or start a UTF-8 seq;
          // multibyte continuations are handled below by skipping those bytes).
          let (consumed, line2, col2) = advance_one(bytes, i, line, col);
          line = line2;
          col = col2;
          i = consumed;
          let (consumed2, line3, col3) = advance_one(bytes, i, line, col);
          line = line3;
          col = col3;
          i = consumed2;
          continue;
        }

        if b == b'/' && i + 1 < len && bytes[i + 1] == b'/' {
          let start_line = line;
          let start_col = col;
          // Skip past `//`
          i += 2;
          col += 2;
          // Collect raw text up to (but not including) `\n` or EOF.
          let text_start = i;
          while i < len && bytes[i] != b'\n' {
            let (consumed, line2, col2) = advance_one(bytes, i, line, col);
            line = line2;
            col = col2;
            i = consumed;
          }
          let end_line = line;
          let end_col = col;
          let raw = &source[text_start..i];
          out.push(DocComment {
            start_line,
            start_column: start_col,
            end_line,
            end_column: end_col,
            text: raw.trim().to_string(),
          });
          continue;
        }

        if b == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
          let start_line = line;
          let start_col = col;
          // Skip past `/*`
          i += 2;
          col += 2;
          let text_start = i;
          // Collect until `*/` or EOF.
          while i < len {
            if bytes[i] == b'*' && i + 1 < len && bytes[i + 1] == b'/' {
              break;
            }
            let (consumed, line2, col2) = advance_one(bytes, i, line, col);
            line = line2;
            col = col2;
            i = consumed;
          }
          let raw_text = &source[text_start..i];
          // Skip past `*/` if found.
          if i + 1 < len && bytes[i] == b'*' && bytes[i + 1] == b'/' {
            i += 2;
            col += 2;
          } else {
            // Unterminated — treat what we have. Position stays at EOF.
          }
          out.push(DocComment {
            start_line,
            start_column: start_col,
            end_line: line,
            end_column: col,
            text: normalise_block(raw_text),
          });
          continue;
        }

        if b == b'"' || b == b'\'' {
          state = State::InString(b);
          let (consumed, line2, col2) = advance_one(bytes, i, line, col);
          line = line2;
          col = col2;
          i = consumed;
          continue;
        }

        // url( detection — same conditions as comments.rs.
        if (b == b'u' || b == b'U')
          && i + 3 < len
          && (bytes[i + 1] == b'r' || bytes[i + 1] == b'R')
          && (bytes[i + 2] == b'l' || bytes[i + 2] == b'L')
          && bytes[i + 3] == b'('
          && (i == 0 || !is_ident_continuation(bytes[i - 1]))
        {
          state = State::InUrl;
          // Advance over `url(` (4 ASCII bytes).
          i += 4;
          col += 4;
          continue;
        }

        let (consumed, line2, col2) = advance_one(bytes, i, line, col);
        line = line2;
        col = col2;
        i = consumed;
      }

      State::InString(quote) => {
        if b == b'\\' && i + 1 < len {
          let (consumed, line2, col2) = advance_one(bytes, i, line, col);
          line = line2;
          col = col2;
          i = consumed;
          let (consumed2, line3, col3) = advance_one(bytes, i, line, col);
          line = line3;
          col = col3;
          i = consumed2;
          continue;
        }
        if b == quote || b == b'\n' {
          state = State::Normal;
        }
        let (consumed, line2, col2) = advance_one(bytes, i, line, col);
        line = line2;
        col = col2;
        i = consumed;
      }

      State::InUrl => {
        if b == b'\\' && i + 1 < len {
          let (consumed, line2, col2) = advance_one(bytes, i, line, col);
          line = line2;
          col = col2;
          i = consumed;
          let (consumed2, line3, col3) = advance_one(bytes, i, line, col);
          line = line3;
          col = col3;
          i = consumed2;
          continue;
        }
        if b == b'"' || b == b'\'' {
          state = State::InString(b);
          let (consumed, line2, col2) = advance_one(bytes, i, line, col);
          line = line2;
          col = col2;
          i = consumed;
          continue;
        }
        if b == b')' {
          state = State::Normal;
        }
        let (consumed, line2, col2) = advance_one(bytes, i, line, col);
        line = line2;
        col = col2;
        i = consumed;
      }
    }
  }

  out
}

/// Returns concatenated doc text for a declaration starting at `target_line`/
/// `target_column`. Walks backwards through `comments`, collecting every
/// comment that is contiguous (no blank line between adjacent comments and
/// no blank line between the last comment and the target). Returns `None` if
/// the search yields zero comments or any of the gaps contains a blank line.
pub fn attach_doc(
  comments: &[DocComment],
  target_line: u32,
  target_column: u32,
  source: &str,
) -> Option<String> {
  if comments.is_empty() {
    return None;
  }

  // Find the highest index whose end <= (target_line, target_column).
  // Comments are sorted by start; ends are also monotonically non-decreasing
  // because comments don't overlap. Use simple binary search by start, then
  // walk back over any whose end > target (rare — only if the search lands
  // inside a comment that starts at the target).
  let pos = comments.partition_point(|cc| {
    pos_le(
      (cc.start_line, cc.start_column),
      (target_line, target_column),
    )
  });

  // pos is the first index whose start > target; the candidates we care about
  // are [0..pos), iterated in reverse.
  let mut idx = pos.checked_sub(1)?;

  // The most recent comment: ensure its end is before the target AND there's
  // no blank line between them.
  if !is_contiguous(
    (comments[idx].end_line, comments[idx].end_column),
    (target_line, target_column),
    source,
  ) {
    return None;
  }

  let mut chosen: Vec<usize> = vec![idx];

  // Walk backwards while previous comment is contiguous to the current one.
  while idx > 0 {
    let prev = idx - 1;
    let curr = idx;
    if is_contiguous(
      (comments[prev].end_line, comments[prev].end_column),
      (comments[curr].start_line, comments[curr].start_column),
      source,
    ) {
      chosen.push(prev);
      idx = prev;
    } else {
      break;
    }
  }

  chosen.reverse();
  let mut parts: Vec<String> = Vec::with_capacity(chosen.len());
  for ci in chosen {
    if !comments[ci].text.is_empty() {
      parts.push(comments[ci].text.clone());
    }
  }
  if parts.is_empty() {
    None
  } else {
    Some(parts.join("\n"))
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
enum State {
  Normal,
  InString(u8),
  InUrl,
}

fn is_ident_continuation(b: u8) -> bool {
  b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

/// Advance past one Unicode code point at byte index `i`. Returns
/// `(new_i, new_line, new_col)`. Newline (`\n`) increments line and resets
/// col; everything else increments col by 1. Multibyte UTF-8 characters
/// increment `i` by 2..=4 but `col` only by 1.
fn advance_one(
  bytes: &[u8],
  i: usize,
  line: u32,
  col: u32,
) -> (usize, u32, u32) {
  let b = bytes[i];
  if b == b'\n' {
    return (i + 1, line + 1, 1);
  }
  // Determine UTF-8 sequence length from leading byte.
  let seq_len = if b < 0x80 {
    1
  } else if b & 0xE0 == 0xC0 {
    2
  } else if b & 0xF0 == 0xE0 {
    3
  } else if b & 0xF8 == 0xF0 {
    4
  } else {
    1 // Invalid leading byte — advance by 1 to make progress.
  };
  (i + seq_len, line, col + 1)
}

/// Strips a block-comment body's leading `*` markers (per CSS/JSDoc convention)
/// and trims surrounding whitespace.
fn normalise_block(raw: &str) -> String {
  // For `/** doc */` raw == "* doc " (we kept the leading `*` from `/**`).
  // For multiline `/**\n * a\n * b\n */` raw == "*\n * a\n * b\n ".
  // Per-line: trim leading whitespace, then optionally one `*` followed by
  // optional whitespace.
  let mut lines: Vec<&str> = Vec::new();
  for raw_line in raw.lines() {
    let trimmed = raw_line.trim_start();
    let stripped = if let Some(rest) = trimmed.strip_prefix('*') {
      rest.strip_prefix(' ').unwrap_or(rest)
    } else {
      trimmed
    };
    lines.push(stripped);
  }
  // Drop fully-empty leading and trailing lines for nicer output.
  let mut start = 0usize;
  while start < lines.len() && lines[start].trim().is_empty() {
    start += 1;
  }
  let mut end = lines.len();
  while end > start && lines[end - 1].trim().is_empty() {
    end -= 1;
  }
  lines[start..end]
    .iter()
    .map(|ll| ll.trim_end())
    .collect::<Vec<_>>()
    .join("\n")
}

fn pos_le(a: (u32, u32), b: (u32, u32)) -> bool {
  match a.0.cmp(&b.0) {
    Ordering::Less => true,
    Ordering::Greater => false,
    Ordering::Equal => a.1 <= b.1,
  }
}

/// Returns `true` if the source between position `from` (exclusive) and
/// position `to` (exclusive) contains only whitespace and at most ONE newline
/// separating them. A blank line — i.e. two `\n` with only whitespace in
/// between — breaks contiguity.
fn is_contiguous(from: (u32, u32), to: (u32, u32), source: &str) -> bool {
  if !pos_le(from, to) || from == to {
    // `from == to` is fine; `from > to` should not happen.
    return from == to;
  }
  let Some(from_off) = line_col_to_offset(source, from.0, from.1) else {
    return false;
  };
  let Some(to_off) = line_col_to_offset(source, to.0, to.1) else {
    return false;
  };
  if to_off < from_off {
    return false;
  }
  let between = &source[from_off..to_off];
  let mut newlines = 0u32;
  for ch in between.chars() {
    if ch == '\n' {
      newlines += 1;
      if newlines >= 2 {
        return false;
      }
    } else if !ch.is_whitespace() {
      return false;
    }
  }
  true
}

/// Convert 1-based char-based `(line, col)` into a byte offset in `source`.
/// Returns `None` if the position is past EOF.
fn line_col_to_offset(source: &str, line: u32, col: u32) -> Option<usize> {
  let mut cur_line = 1u32;
  let mut cur_col = 1u32;
  for (offset, ch) in source.char_indices() {
    if cur_line == line && cur_col == col {
      return Some(offset);
    }
    if ch == '\n' {
      cur_line += 1;
      cur_col = 1;
    } else {
      cur_col += 1;
    }
  }
  // EOF
  if cur_line == line && cur_col == col {
    Some(source.len())
  } else {
    None
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn extracts_line_comment() {
    let src = "// hello\nfoo;";
    let cs = extract_doc_comments(src);
    assert_eq!(cs.len(), 1);
    assert_eq!(cs[0].text, "hello");
    assert_eq!(cs[0].start_line, 1);
    assert_eq!(cs[0].start_column, 1);
  }

  #[test]
  fn extracts_simple_block_comment() {
    let src = "/* hello */ foo;";
    let cs = extract_doc_comments(src);
    assert_eq!(cs.len(), 1);
    assert_eq!(cs[0].text, "hello");
  }

  #[test]
  fn extracts_jsdoc_with_stars() {
    let src = "/** foo\n * bar\n */\nbaz;";
    let cs = extract_doc_comments(src);
    assert_eq!(cs.len(), 1);
    assert_eq!(cs[0].text, "foo\nbar");
  }

  #[test]
  fn skips_comment_inside_string() {
    let src = "content: \"// not a comment\";";
    let cs = extract_doc_comments(src);
    assert!(cs.is_empty(), "got {cs:?}");
  }

  #[test]
  fn skips_comment_inside_url() {
    let src = "background: url(http://x);";
    let cs = extract_doc_comments(src);
    assert!(cs.is_empty(), "got {cs:?}");
  }

  #[test]
  fn attach_basic() {
    let src = "// hello\n@block Foo {}";
    let cs = extract_doc_comments(src);
    let attached = attach_doc(&cs, 2, 1, src);
    assert_eq!(attached.as_deref(), Some("hello"));
  }

  #[test]
  fn attach_blank_line_breaks_link() {
    let src = "// hello\n\n@block Foo {}";
    let cs = extract_doc_comments(src);
    let attached = attach_doc(&cs, 3, 1, src);
    assert_eq!(attached, None);
  }

  #[test]
  fn attach_concatenates_consecutive_line_comments() {
    let src = "// foo\n// bar\n@block X {}";
    let cs = extract_doc_comments(src);
    let attached = attach_doc(&cs, 3, 1, src);
    assert_eq!(attached.as_deref(), Some("foo\nbar"));
  }

  #[test]
  fn attach_blank_line_between_two_comments_breaks() {
    let src = "// foo\n\n// bar\n@block X {}";
    let cs = extract_doc_comments(src);
    // Only `// bar` attaches.
    let attached = attach_doc(&cs, 4, 1, src);
    assert_eq!(attached.as_deref(), Some("bar"));
  }

  #[test]
  fn attach_skips_when_other_node_between() {
    // A previous declaration takes the doc; the next has no doc.
    let src = "// for-foo\n@block Foo {}\n@block Bar {}";
    let cs = extract_doc_comments(src);
    // Bar starts on line 3.
    let attached = attach_doc(&cs, 3, 1, src);
    // Between `// for-foo` (end line 1, col 11) and Bar (line 3, col 1) sits
    // `@block Foo {}` — non-whitespace — so contiguity fails.
    assert_eq!(attached, None);
  }

  #[test]
  fn jsdoc_single_line() {
    let src = "/** doc */\n@block X {}";
    let cs = extract_doc_comments(src);
    assert_eq!(cs[0].text, "doc");
    let attached = attach_doc(&cs, 2, 1, src);
    assert_eq!(attached.as_deref(), Some("doc"));
  }

  #[test]
  fn block_comment_with_trailing_text_normalised() {
    let src = "/*\n * foo\n * bar\n */\n@block X {}";
    let cs = extract_doc_comments(src);
    assert_eq!(cs[0].text, "foo\nbar");
  }

  #[test]
  fn cyrillic_passthrough() {
    let src = "/** Кнопка 🎨 */\n@block X {}";
    let cs = extract_doc_comments(src);
    assert_eq!(cs.len(), 1);
    assert_eq!(cs[0].text, "Кнопка 🎨");
  }

  #[test]
  fn unterminated_block_comment_is_tolerated() {
    let src = "/* unterminated";
    let cs = extract_doc_comments(src);
    assert_eq!(cs.len(), 1);
  }
}
