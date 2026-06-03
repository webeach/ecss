//! Recursive-descent parser for ECSS @if conditions.
//!
//! Grammar:
//! ```text
//!   expression   = or_expr
//!   or_expr      = and_expr ("||" and_expr)*
//!   and_expr     = unary    ("&&" unary)*
//!   unary        = "!" unary | compare_expr
//!   compare_expr = "(" expression ")"
//!                | operand (("==" | "!=") operand)?
//!   operand      = literal | variable
//!   variable     = "--" ident      (bare → implicit truthiness check)
//!   literal      = quoted_string | number | unit | "true" | "false" | "null"
//!
//! Bare operands (no comparison operator) follow JS-style truthiness rules:
//! a bare variable becomes a presence/runtime truthiness check, and a bare
//! literal is folded to a static boolean by the transformer's
//! const-substitution pass.
//! ```

use cssparser::{
  BasicParseErrorKind, ParseError as CssParseError, Parser, Token,
};

use crate::ast::{ConditionExpr, LiteralValue, Operand};
use crate::colors::{
  build_color_function, is_known_color_function, is_valid_hex_body,
  normalize_hex,
};
use crate::error::EcssError;
use crate::literal::{is_known_unit, validate_unit_suffix};

type CondResult<'i, T> = std::result::Result<T, CssParseError<'i, EcssError>>;

pub fn parse_condition<'i>(
  input: &mut Parser<'i, '_>,
) -> CondResult<'i, ConditionExpr> {
  parse_or_expr(input)
}

fn parse_or_expr<'i>(
  input: &mut Parser<'i, '_>,
) -> CondResult<'i, ConditionExpr> {
  let mut left = parse_and_expr(input)?;

  loop {
    let checkpoint = input.state();
    if try_consume_double_delim(input, '|', '|') {
      let right = parse_and_expr(input)?;
      left = ConditionExpr::or(left, right);
    } else {
      input.reset(&checkpoint);
      break;
    }
  }

  Ok(left)
}

fn parse_and_expr<'i>(
  input: &mut Parser<'i, '_>,
) -> CondResult<'i, ConditionExpr> {
  let mut left = parse_unary(input)?;

  loop {
    let checkpoint = input.state();
    if try_consume_double_delim(input, '&', '&') {
      let right = parse_unary(input)?;
      left = ConditionExpr::and(left, right);
    } else {
      input.reset(&checkpoint);
      break;
    }
  }

  Ok(left)
}

fn parse_unary<'i>(
  input: &mut Parser<'i, '_>,
) -> CondResult<'i, ConditionExpr> {
  // Optional leading `!` for negation.
  let checkpoint = input.state();
  let bang = input.try_parse(|i| -> CondResult<'_, ()> {
    let tok = i.next()?.clone();
    match tok {
      Token::Delim('!') => Ok(()),
      other => {
        Err(i.new_error(cssparser::BasicParseErrorKind::UnexpectedToken(other)))
      }
    }
  });

  if bang.is_ok() {
    let inner = parse_unary(input)?;
    return Ok(ConditionExpr::not(inner));
  }
  input.reset(&checkpoint);

  parse_compare_expr(input)
}

fn parse_compare_expr<'i>(
  input: &mut Parser<'i, '_>,
) -> CondResult<'i, ConditionExpr> {
  // Grouped sub-expression: `( expr )`.
  let checkpoint = input.state();
  let grouped = input.try_parse(|i| {
    i.expect_parenthesis_block()?;
    i.parse_nested_block(parse_or_expr)
  });
  if let Ok(expr) = grouped {
    return Ok(expr);
  }
  input.reset(&checkpoint);

  // Read the left operand (variable or literal).
  let left = parse_operand(input)?;

  // Optional comparison operator.
  let op_checkpoint = input.state();
  let op_result = input.try_parse(|i| -> CondResult<'_, String> {
    let first = i.next()?.clone();
    let second = i.next()?.clone();
    match (&first, &second) {
      (Token::Delim('='), Token::Delim('=')) => Ok("==".to_string()),
      (Token::Delim('!'), Token::Delim('=')) => Ok("!=".to_string()),
      _ => Err(i.new_custom_error(EcssError::InvalidCondition(
        "expected == or !=".into(),
      ))),
    }
  });

  if let Ok(op_str) = op_result {
    let right = parse_operand(input)?;
    Ok(ConditionExpr::comparison(left, op_str, right))
  } else {
    input.reset(&op_checkpoint);
    // Bare operand on its own — JS-style implicit truthiness check.
    // A bare variable defers truthiness to the runtime (or the
    // const-substitution pass for `@const` references); a bare literal is
    // folded to a static boolean during compilation.
    match left {
      Operand::Var { var } => Ok(ConditionExpr::var(var)),
      Operand::Literal { value } => Ok(ConditionExpr::literal(value)),
    }
  }
}

/// Right-hand side of comparison: literal value or variable reference.
fn parse_operand<'i>(input: &mut Parser<'i, '_>) -> CondResult<'i, Operand> {
  // Try variable reference first: a single ident starting with "--".
  let checkpoint = input.state();
  let var = input.try_parse(|i| -> CondResult<'_, String> {
    let tok = i.next()?.clone();
    match tok {
      Token::Ident(ref s) if s.starts_with("--") => Ok(s.to_string()),
      other => {
        Err(i.new_error(cssparser::BasicParseErrorKind::UnexpectedToken(other)))
      }
    }
  });
  if let Ok(name) = var {
    return Ok(Operand::variable(name));
  }
  input.reset(&checkpoint);

  let lit = parse_literal(input)?;
  Ok(Operand::literal(lit))
}

/// Parse one literal token: quoted string, number, dimension (unit),
/// or one of the keywords `true` / `false` / `null`.
///
/// The returned [`LiteralValue`] carries a `span` that points at the literal
/// token itself — used by the semantic analyser to highlight the offending
/// value (rather than the surrounding declaration) in error messages.
pub fn parse_literal<'i>(
  input: &mut Parser<'i, '_>,
) -> CondResult<'i, LiteralValue> {
  let start = input.current_source_location();
  let tok = input.next()?.clone();
  let end = input.current_source_location();
  // 1-based normalisation kept in sync with `parser::make_span`.
  let span = crate::ast::Span {
    line: start.line + 1,
    column: start.column,
    end_line: end.line + 1,
    end_column: end.column,
  };

  let lit = match tok {
    Token::QuotedString(s) => LiteralValue::string(s.to_string()),
    Token::Number { value, .. } => LiteralValue::number(f64::from(value)),
    Token::Dimension { value, unit, .. } => {
      let suffix = unit.as_ref();
      validate_unit_suffix(input, suffix)?;
      if !is_known_unit(suffix) {
        return Err(
          input.new_custom_error(EcssError::UnknownUnit(suffix.to_string())),
        );
      }
      LiteralValue::unit(f64::from(value), suffix.to_string())
    }
    Token::Hash(s) | Token::IDHash(s) => {
      let body = s.as_ref();
      if !is_valid_hex_body(body) {
        return Err(
          input.new_custom_error(EcssError::InvalidHexColor(body.to_string())),
        );
      }
      LiteralValue::color(normalize_hex(body))
    }
    Token::Function(name) => {
      let fn_name = name.to_string();
      if !is_known_color_function(&fn_name) {
        return Err(
          input.new_custom_error(EcssError::UnknownColorFunction(fn_name)),
        );
      }
      let inner = input.parse_nested_block(|i| -> CondResult<'_, String> {
        Ok(collect_function_args(i))
      })?;
      LiteralValue::color(build_color_function(&fn_name, &inner))
    }
    Token::Ident(s) => match s.as_ref() {
      "true" => LiteralValue::boolean(true),
      "false" => LiteralValue::boolean(false),
      "null" => LiteralValue::null(),
      other => {
        return Err(input.new_custom_error(EcssError::InvalidLiteral(
          format!(
            "unexpected identifier `{other}` (string literals must be quoted; named CSS colors are not allowed — use a hex or color function literal)"
          ),
        )));
      }
    },
    other => {
      return Err(input.new_error(BasicParseErrorKind::UnexpectedToken(other)));
    }
  };

  Ok(lit.with_span(span))
}

/// Collects the contents of a function call (the part between the opening
/// `(` and the matching `)`) as a single raw string. Recurses into nested
/// blocks so the result preserves the original textual form.
///
/// Used by [`parse_literal`] to capture the arguments of CSS color
/// functions verbatim into a `color` literal value.
fn collect_function_args(input: &mut Parser<'_, '_>) -> String {
  let mut out = String::new();
  while let Ok(tok) = input.next_including_whitespace_and_comments() {
    let tok = tok.clone();
    append_function_token(&mut out, &tok);
    let close = match &tok {
      Token::Function(_) | Token::ParenthesisBlock => Some(')'),
      Token::SquareBracketBlock => Some(']'),
      Token::CurlyBracketBlock => Some('}'),
      _ => None,
    };
    if let Some(close_char) = close {
      let nested = input
        .parse_nested_block(
          |i| -> Result<String, CssParseError<'_, EcssError>> {
            Ok(collect_function_args(i))
          },
        )
        .unwrap_or_default();
      out.push_str(&nested);
      out.push(close_char);
    }
  }
  out.trim().to_owned()
}

fn append_function_token(out: &mut String, tok: &Token<'_>) {
  match tok {
    Token::Ident(s) => out.push_str(s),
    Token::AtKeyword(s) => {
      out.push('@');
      out.push_str(s);
    }
    Token::Hash(s) | Token::IDHash(s) => {
      out.push('#');
      out.push_str(s);
    }
    Token::QuotedString(s) => {
      out.push('"');
      out.push_str(s);
      out.push('"');
    }
    Token::UnquotedUrl(s) => {
      out.push_str("url(");
      out.push_str(s);
      out.push(')');
    }
    Token::Delim(c) => out.push(*c),
    Token::Number { value, .. } => out.push_str(&value.to_string()),
    Token::Percentage { unit_value, .. } => {
      out.push_str(&(unit_value * 100.0).to_string());
      out.push('%');
    }
    Token::Dimension { value, unit, .. } => {
      out.push_str(&value.to_string());
      out.push_str(unit);
    }
    Token::WhiteSpace(_) => out.push(' '),
    Token::Comment(_) | Token::BadString(_) | Token::BadUrl(_) => {}
    Token::Colon => out.push(':'),
    Token::Semicolon => out.push(';'),
    Token::Comma => out.push(','),
    Token::IncludeMatch => out.push_str("~="),
    Token::DashMatch => out.push_str("|="),
    Token::PrefixMatch => out.push_str("^="),
    Token::SuffixMatch => out.push_str("$="),
    Token::SubstringMatch => out.push_str("*="),
    Token::CDO => out.push_str("<!--"),
    Token::CDC => out.push_str("-->"),
    Token::Function(name) => {
      out.push_str(name);
      out.push('(');
    }
    Token::ParenthesisBlock => out.push('('),
    Token::SquareBracketBlock => out.push('['),
    Token::CurlyBracketBlock => out.push('{'),
    Token::CloseParenthesis => out.push(')'),
    Token::CloseSquareBracket => out.push(']'),
    Token::CloseCurlyBracket => out.push('}'),
  }
}

/// Try to consume two consecutive `Delim` tokens. Returns true on success,
/// false if not matched (caller must reset the parser state).
fn try_consume_double_delim(
  input: &mut Parser<'_, '_>,
  a: char,
  b: char,
) -> bool {
  let checkpoint = input.state();
  let ok = input
    .try_parse(|i| -> CondResult<'_, ()> {
      let first = i.next()?.clone();
      match &first {
        Token::Delim(c) if *c == a => {}
        other => {
          return Err(i.new_error(
            cssparser::BasicParseErrorKind::UnexpectedToken(other.clone()),
          ));
        }
      }
      let second = i.next()?.clone();
      match &second {
        Token::Delim(c) if *c == b => {}
        other => {
          return Err(i.new_error(
            cssparser::BasicParseErrorKind::UnexpectedToken(other.clone()),
          ));
        }
      }
      Ok(())
    })
    .is_ok();

  if !ok {
    input.reset(&checkpoint);
  }
  ok
}
