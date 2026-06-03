//! Pre-tokenisation pass that strips ECSS line comments (`// ...`).
//!
//! `cssparser` only understands block comments (`/* ... */`). To support
//! SCSS/Less-style line comments without rewriting the tokenizer we run a
//! tiny byte scanner over the source and rewrite each line comment as a run
//! of ASCII spaces. Newlines are preserved verbatim so every byte/line/column
//! position emitted by `cssparser::SourceLocation` (and downstream source
//! maps) stays identical to the original source.
//!
//! Rules:
//! * `//` starts a line comment unless it appears inside a string literal,
//!   inside a `/* ... */` block comment, inside an unquoted `url(...)`
//!   argument, or is escaped via `\` (CSS-style escape — the byte right after
//!   `\` is always treated as literal).
//! * String literals (`"..."` and `'...'`) honour `\` escapes and terminate
//!   on the matching quote or an unescaped newline (mirrors the CSS spec —
//!   raw newlines are not allowed inside strings).
//! * Block comments are passed through verbatim; `cssparser` handles them.
//! * Inside `url(` ... `)` (the unquoted form) the scanner ignores `//` so
//!   that URLs like `https://example.com` survive untouched.

pub fn strip_line_comments(source: &str) -> String {
  let bytes = source.as_bytes();
  let len = bytes.len();
  let mut out = Vec::with_capacity(len);
  let mut state = State::Normal;
  let mut i = 0usize;

  while i < len {
    let b = bytes[i];
    match state {
      State::Normal => {
        // Backslash escape: copy `\` plus the next byte verbatim. This
        // covers `\/\/`, `\"`, `\\`, etc. Multi-byte UTF-8 sequences are
        // safe — any continuation bytes (>= 0x80) won't match the ASCII
        // patterns we look for in subsequent iterations.
        if b == b'\\' && i + 1 < len {
          out.push(b);
          out.push(bytes[i + 1]);
          i += 2;
          continue;
        }

        if b == b'/' && i + 1 < len && bytes[i + 1] == b'/' {
          // Line comment: blank out every byte up to (but not including)
          // the next `\n`. Length and line breaks are preserved so
          // downstream positions don't shift.
          while i < len && bytes[i] != b'\n' {
            out.push(b' ');
            i += 1;
          }
          continue;
        }

        if b == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
          state = State::BlockComment;
          out.push(b);
          out.push(bytes[i + 1]);
          i += 2;
          continue;
        }

        if b == b'"' || b == b'\'' {
          state = State::InString(b);
          out.push(b);
          i += 1;
          continue;
        }

        // Detect the start of a `url(` token (case-insensitive). It must
        // not be preceded by an ident-continuation byte, otherwise it's
        // just the suffix of some other identifier (e.g. `myurl(`).
        if (b == b'u' || b == b'U')
          && i + 3 < len
          && (bytes[i + 1] == b'r' || bytes[i + 1] == b'R')
          && (bytes[i + 2] == b'l' || bytes[i + 2] == b'L')
          && bytes[i + 3] == b'('
          && (i == 0 || !is_ident_continuation(bytes[i - 1]))
        {
          state = State::InUrl;
          out.extend_from_slice(&bytes[i..i + 4]);
          i += 4;
          continue;
        }

        out.push(b);
        i += 1;
      }

      State::InString(quote) => {
        if b == b'\\' && i + 1 < len {
          out.push(b);
          out.push(bytes[i + 1]);
          i += 2;
          continue;
        }
        if b == quote || b == b'\n' {
          state = State::Normal;
        }
        out.push(b);
        i += 1;
      }

      State::BlockComment => {
        if b == b'*' && i + 1 < len && bytes[i + 1] == b'/' {
          out.push(b);
          out.push(bytes[i + 1]);
          i += 2;
          state = State::Normal;
          continue;
        }
        out.push(b);
        i += 1;
      }

      State::InUrl => {
        if b == b'\\' && i + 1 < len {
          out.push(b);
          out.push(bytes[i + 1]);
          i += 2;
          continue;
        }
        if b == b'"' || b == b'\'' {
          state = State::InString(b);
          out.push(b);
          i += 1;
          continue;
        }
        if b == b')' {
          state = State::Normal;
        }
        out.push(b);
        i += 1;
      }
    }
  }

  // The scanner only manipulates ASCII-range bytes. Any byte >= 0x80 (i.e.
  // a UTF-8 continuation or leading byte) is copied unchanged, so the
  // resulting buffer is still valid UTF-8.
  String::from_utf8(out).expect("scanner preserves UTF-8")
}

#[derive(Clone, Copy)]
enum State {
  Normal,
  InString(u8),
  BlockComment,
  InUrl,
}

fn is_ident_continuation(b: u8) -> bool {
  b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
}

#[cfg(test)]
mod tests {
  use super::strip_line_comments;

  #[test]
  fn strips_trailing_line_comment() {
    let src = "color: red; // trailing\nfont-size: 12px;\n";
    let out = strip_line_comments(src);
    assert_eq!(
      out, "color: red;            \nfont-size: 12px;\n",
      "comment must be replaced with spaces of equal length"
    );
    assert_eq!(out.len(), src.len());
  }

  #[test]
  fn strips_full_line_comment() {
    let src = "// header line\ncolor: red;\n";
    let out = strip_line_comments(src);
    assert_eq!(out, "              \ncolor: red;\n");
  }

  #[test]
  fn strips_comment_at_eof_without_newline() {
    let src = "color: red; // tail";
    let out = strip_line_comments(src);
    assert_eq!(out, "color: red;        ");
    assert_eq!(out.len(), src.len());
  }

  #[test]
  fn preserves_double_slash_inside_double_quoted_string() {
    let src = "content: \"foo // bar\";";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn preserves_double_slash_inside_single_quoted_string() {
    let src = "content: 'foo // bar';";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn preserves_double_slash_inside_unquoted_url() {
    let src = "background: url(http://example.com/a.png);";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn preserves_double_slash_inside_quoted_url() {
    let src = "background: url(\"http://example.com/a.png\");";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn url_detection_is_case_insensitive() {
    let src = "background: URL(http://x);";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn url_detection_requires_token_boundary() {
    let src = "color: myurl(a);";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn escape_prevents_line_comment() {
    let src = "content: \\/\\/ not-a-comment;";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn escape_in_string_does_not_terminate_string() {
    let src = "content: \"a\\\"b // still string\";";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn block_comment_passthrough() {
    let src = "/* // not a line comment */ color: red;";
    let out = strip_line_comments(src);
    assert_eq!(out, src);
  }

  #[test]
  fn line_comment_does_not_consume_block_comment_close() {
    let src = "/* normal */ // trailing\nnext;";
    let out = strip_line_comments(src);
    assert_eq!(out, "/* normal */            \nnext;");
  }

  #[test]
  fn preserves_line_and_column_positions() {
    let src = "a {\n  // comment line\n  color: red;\n}\n";
    let out = strip_line_comments(src);
    let original_lines: Vec<&str> = src.lines().collect();
    let stripped_lines: Vec<&str> = out.lines().collect();
    assert_eq!(original_lines.len(), stripped_lines.len());
    for (orig, stripped) in original_lines.iter().zip(stripped_lines.iter()) {
      assert_eq!(orig.len(), stripped.len(), "line widths must match");
    }
  }

  #[test]
  fn multibyte_utf8_passthrough() {
    let src = "/* кириллица */ color: red; // комментарий\nfoo;";
    let out = strip_line_comments(src);
    assert!(out.starts_with("/* кириллица */ color: red;"));
    assert!(out.ends_with("\nfoo;"));
    assert_eq!(out.len(), src.len());
  }

  #[test]
  fn unterminated_string_falls_back_at_newline() {
    // Newline terminates the (invalid) string, so the `//` on the next line
    // is still recognised as a comment. cssparser will report the bad
    // string separately.
    let src = "content: \"oops\n// comment\nnext;";
    let out = strip_line_comments(src);
    assert_eq!(out, "content: \"oops\n          \nnext;");
  }
}
