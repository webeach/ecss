//! Core ECSS parser.

use cssparser::{
  AtRuleParser, BasicParseErrorKind, CowRcStr, DeclarationParser,
  ParseError as CssParseError, ParseErrorKind, Parser, ParserInput,
  QualifiedRuleParser, RuleBodyItemParser, RuleBodyParser, StyleSheetParser,
  Token,
};

use crate::ast::{
  BlockDecl, BlockItem, ConstDecl, CssDeclaration, CssQualifiedRule,
  CssRawAtRule, DebugArg, DebugStmt, DeclValueToken, EcssRule, EcssStylesheet,
  ElementDecl, EnumDecl, ExternalDecl, ExternalTarget, IfChain, IfClause,
  LiteralValue, ParamDecl, Span,
};
use crate::at_rules::{is_allowed_in_body, is_allowed_top_level};
use crate::comments::strip_line_comments;
use crate::condition::{parse_condition, parse_literal};
use crate::doc_comments::{DocComment, attach_doc, extract_doc_comments};
use crate::error::{EcssError, ParseError};
use crate::import::extract_ecss_imports;
use crate::literal::{is_pascal_case, is_primitive_type};

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

pub fn parse(source: &str) -> Result<EcssStylesheet, ParseError> {
  // Collect every leading-comment range BEFORE stripping line comments —
  // otherwise `// ...` would already be replaced with spaces. The collected
  // (line, column, text) records are later attached to `@block`/`@enum`/
  // `@param` declarations as `doc_comment`.
  let doc_comments = extract_doc_comments(source);

  // Strip ECSS line comments (`// ...`) before handing the buffer to
  // cssparser. The pre-processor preserves byte length, line breaks, and
  // column offsets so every `cssparser::SourceLocation` we surface still
  // points at the right spot in the *original* source.
  let comment_stripped = strip_line_comments(source);

  // Extract ECSS module imports (`@import { ... } from '...'` and
  // `@import * from '...'`) BEFORE passing to cssparser.  The import regions
  // are replaced with spaces so all other source locations stay valid.
  let (preprocessed, extracted_imports) =
    extract_ecss_imports(&comment_stripped)?;

  let mut input = ParserInput::new(&preprocessed);
  let mut parser = Parser::new(&mut input);
  let mut top_level = TopLevelParser {
    docs: &doc_comments,
    source,
  };
  let iter = StyleSheetParser::new(&mut parser, &mut top_level);

  let mut rules = Vec::new();
  for result in iter {
    match result {
      Ok(rule) => rules.push(rule),
      Err((err, _)) => {
        let loc = err.location;
        return Err(ParseError::new(
          format_error(&err.kind),
          // cssparser reports `line` as 0-based; we surface 1-based positions
          // to JS so editor / overlay link integrations work as expected.
          loc.line + 1,
          loc.column,
        ));
      }
    }
  }

  // Prepend extracted ECSS imports (in source order) to the rules list.
  // Imports appear before any block/enum/const so they're always resolved
  // first when the transformer walks the AST.
  let import_rules: Vec<EcssRule> = extracted_imports
    .into_iter()
    .map(EcssRule::import_decl)
    .collect();

  let mut all_rules = import_rules;
  all_rules.extend(rules);

  Ok(EcssStylesheet { rules: all_rules })
}

fn format_error(kind: &ParseErrorKind<EcssError>) -> String {
  match kind {
    ParseErrorKind::Basic(b) => match b {
      BasicParseErrorKind::UnexpectedToken(t) => {
        format!("Unexpected token: {t:?}")
      }
      BasicParseErrorKind::EndOfInput => "Unexpected end of input".into(),
      BasicParseErrorKind::AtRuleBodyInvalid => "Invalid at-rule body".into(),
      BasicParseErrorKind::AtRuleInvalid(n) => format!("Unknown at-rule: @{n}"),
      BasicParseErrorKind::QualifiedRuleInvalid => {
        "Invalid qualified rule".into()
      }
    },
    ParseErrorKind::Custom(e) => e.to_string(),
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn make_span(
  start: cssparser::SourceLocation,
  end: cssparser::SourceLocation,
) -> Span {
  // cssparser uses 0-based line numbers and 1-based column numbers for
  // `SourceLocation`. We normalise everything to 1-based on the JS side so
  // that editor links (`file:line:column`) and the Vite error overlay land on
  // the right line.
  Span {
    line: start.line + 1,
    column: start.column,
    end_line: end.line + 1,
    end_column: end.column,
  }
}

/// Collect remaining tokens as a raw string (for selectors, native at-rule
/// preludes and bodies). Recurses into block tokens (`(...)`, `[...]`,
/// `{...}`, `func(...)`) via `parse_nested_block` so the inner content is
/// preserved verbatim — without recursion `cssparser` silently skips over
/// the block contents and we end up with stray `(` / `{` in the output.
fn collect_raw(input: &mut Parser<'_, '_>) -> String {
  let mut out = String::new();
  while let Ok(tok) = input.next_including_whitespace_and_comments() {
    let tok = tok.clone();
    append_token(&mut out, &tok);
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
            Ok(collect_raw(i))
          },
        )
        .unwrap_or_default();
      out.push_str(&nested);
      out.push(close_char);
    }
  }
  out.trim().to_owned()
}

fn append_token(out: &mut String, tok: &Token<'_>) {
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

// ---------------------------------------------------------------------------
// Prelude types (no lifetimes — all data owned)
// ---------------------------------------------------------------------------

enum AtPrelude {
  Enum {
    name: String,
    /// `extends ParentName` clause, if present.
    parent: Option<String>,
    loc: cssparser::SourceLocation,
  },
  Block {
    name: String,
    /// `extends ParentName` clause, if present.
    parent: Option<String>,
    loc: cssparser::SourceLocation,
  },
  Const {
    decl: ConstDecl,
    _loc: cssparser::SourceLocation,
  },
  Unknown {
    name: String,
    prelude: String,
    loc: cssparser::SourceLocation,
  },
}

enum BodyAtPrelude {
  If {
    condition: crate::ast::ConditionExpr,
    loc: cssparser::SourceLocation,
  },
  ElseIf {
    condition: crate::ast::ConditionExpr,
    loc: cssparser::SourceLocation,
  },
  Else {
    _loc: cssparser::SourceLocation,
  },
  Const {
    decl: ConstDecl,
    _loc: cssparser::SourceLocation,
  },
  Debug {
    args: Vec<DebugArg>,
    loc: cssparser::SourceLocation,
  },
  Element {
    names: Vec<String>,
    loc: cssparser::SourceLocation,
  },
  External {
    targets: Vec<ExternalTarget>,
    loc: cssparser::SourceLocation,
  },
  Unknown {
    name: String,
    prelude: String,
    loc: cssparser::SourceLocation,
  },
}

// ---------------------------------------------------------------------------
// Top-level parser
// ---------------------------------------------------------------------------

struct TopLevelParser<'a> {
  docs: &'a [DocComment],
  source: &'a str,
}

impl<'i> AtRuleParser<'i> for TopLevelParser<'_> {
  type Prelude = AtPrelude;
  type AtRule = EcssRule;
  type Error = EcssError;

  fn parse_prelude<'t>(
    &mut self,
    name: CowRcStr<'i>,
    input: &mut Parser<'i, 't>,
  ) -> Result<AtPrelude, CssParseError<'i, EcssError>> {
    let loc = input.current_source_location();
    match name.as_ref() {
      "enum" => {
        let n = parse_pascal_ident(input)?;
        // Optional `extends ParentName` clause between the enum name and `{`.
        let parent = input
          .try_parse(|i| -> Result<String, CssParseError<'_, EcssError>> {
            i.expect_ident_matching("extends")?;
            parse_pascal_ident(i)
          })
          .ok();
        Ok(AtPrelude::Enum {
          name: n,
          parent,
          loc,
        })
      }
      "block" => {
        let n = parse_pascal_ident(input)?;
        // Optional `extends ParentName` clause between the block name and `{`.
        let parent = input
          .try_parse(|i| -> Result<String, CssParseError<'_, EcssError>> {
            i.expect_ident_matching("extends")?;
            parse_pascal_ident(i)
          })
          .ok();
        Ok(AtPrelude::Block {
          name: n,
          parent,
          loc,
        })
      }
      "const" => {
        let decl = parse_const_decl_inline(input, loc)?;
        Ok(AtPrelude::Const { decl, _loc: loc })
      }
      "debug" => Err(input.new_custom_error(EcssError::DebugAtTopLevel)),
      "element" => Err(input.new_custom_error(EcssError::ElementOutsideBlock)),
      "external" => {
        Err(input.new_custom_error(EcssError::ExternalOutsideBlock))
      }
      other => {
        if !is_allowed_top_level(other) {
          return Err(input.new_custom_error(EcssError::UnknownAtRule {
            name: other.to_string(),
            in_body: false,
          }));
        }
        let prelude = collect_raw(input);
        Ok(AtPrelude::Unknown {
          name: name.to_string(),
          prelude,
          loc,
        })
      }
    }
  }

  fn parse_block<'t>(
    &mut self,
    prelude: AtPrelude,
    start: &cssparser::ParserState,
    input: &mut Parser<'i, 't>,
  ) -> Result<EcssRule, CssParseError<'i, EcssError>> {
    // `start.source_location()` points at the `@` of the at-keyword (before
    // cssparser consumed the prelude). The `loc` inside each prelude variant
    // points right *after* the keyword (e.g. between `@block` and the block
    // name). We use `start` for doc-comment attach because comments precede
    // the `@`, not the keyword name.
    let at_loc = start.source_location();
    match prelude {
      AtPrelude::Enum { name, parent, loc } => {
        let values = parse_enum_block(input)?;
        let end = input.current_source_location();
        let doc_comment =
          attach_doc(self.docs, at_loc.line + 1, at_loc.column, self.source);
        Ok(EcssRule::enum_decl(EnumDecl {
          name,
          extends: parent,
          values,
          doc_comment,
          span: make_span(loc, end),
        }))
      }
      AtPrelude::Block { name, parent, loc } => {
        let (params, body) = parse_block_body(input, self.docs, self.source)?;
        let end = input.current_source_location();
        let doc_comment =
          attach_doc(self.docs, at_loc.line + 1, at_loc.column, self.source);
        Ok(EcssRule::block(BlockDecl {
          name,
          extends: parent,
          params,
          body,
          doc_comment,
          span: make_span(loc, end),
        }))
      }
      AtPrelude::Const { .. } => Err(input.new_custom_error(
        EcssError::Custom("@const must end with `;`, not a block".into()),
      )),
      AtPrelude::Unknown { name, prelude, loc } => {
        let block = collect_raw(input);
        let end = input.current_source_location();
        Ok(EcssRule::at_rule(CssRawAtRule {
          name,
          prelude,
          block: Some(block),
          span: make_span(loc, end),
        }))
      }
    }
  }

  fn rule_without_block(
    &mut self,
    prelude: AtPrelude,
    _start: &cssparser::ParserState,
  ) -> Result<EcssRule, ()> {
    match prelude {
      AtPrelude::Const { decl, .. } => Ok(EcssRule::const_decl(decl)),
      AtPrelude::Unknown { name, prelude, loc } => {
        Ok(EcssRule::at_rule(CssRawAtRule {
          name,
          prelude,
          block: None,
          span: make_span(loc, loc),
        }))
      }
      _ => Err(()),
    }
  }
}

impl<'i> QualifiedRuleParser<'i> for TopLevelParser<'_> {
  type Prelude = (String, cssparser::SourceLocation);
  type QualifiedRule = EcssRule;
  type Error = EcssError;

  fn parse_prelude<'t>(
    &mut self,
    input: &mut Parser<'i, 't>,
  ) -> Result<(String, cssparser::SourceLocation), CssParseError<'i, EcssError>>
  {
    let loc = input.current_source_location();
    Ok((collect_raw(input), loc))
  }

  fn parse_block<'t>(
    &mut self,
    prelude: (String, cssparser::SourceLocation),
    _start: &cssparser::ParserState,
    input: &mut Parser<'i, 't>,
  ) -> Result<EcssRule, CssParseError<'i, EcssError>> {
    let (selector, loc) = prelude;
    let body = parse_rule_body(input)?;
    let end = input.current_source_location();
    Ok(EcssRule::qualified(CssQualifiedRule {
      selector,
      body,
      span: make_span(loc, end),
    }))
  }
}

// ---------------------------------------------------------------------------
// Identifier helpers
// ---------------------------------------------------------------------------

fn parse_pascal_ident<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<String, CssParseError<'i, EcssError>> {
  let tok = input.next()?.clone();
  match tok {
    Token::Ident(s) => {
      let owned = s.to_string();
      if !is_pascal_case(&owned) {
        return Err(
          input.new_custom_error(EcssError::ExpectedPascalCase(owned)),
        );
      }
      Ok(owned)
    }
    other => Err(input.new_error(BasicParseErrorKind::UnexpectedToken(other))),
  }
}

fn parse_var_name<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<String, CssParseError<'i, EcssError>> {
  let tok = input.next()?.clone();
  match tok {
    Token::Ident(s) if s.starts_with("--") => Ok(s.to_string()),
    other => Err(input.new_custom_error(EcssError::Custom(format!(
      "Expected variable name starting with `--`, got {other:?}"
    )))),
  }
}

// ---------------------------------------------------------------------------
// @enum block parser
// ---------------------------------------------------------------------------

fn parse_enum_block<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<Vec<String>, CssParseError<'i, EcssError>> {
  let kw_tok = input.next()?.clone();
  let kw = match kw_tok {
    Token::Ident(s) => s.to_string(),
    other => {
      return Err(input.new_error(BasicParseErrorKind::UnexpectedToken(other)));
    }
  };
  if kw != "values" {
    return Err(input.new_custom_error(EcssError::ExpectedValues));
  }
  input
    .expect_colon()
    .map_err(|_| input.new_custom_error(EcssError::ExpectedValues))?;

  let mut values = Vec::new();
  loop {
    input.skip_whitespace();
    if input.is_exhausted() {
      break;
    }
    if input.try_parse(Parser::expect_semicolon).is_ok() {
      break;
    }
    let tok = input.next()?.clone();
    let val = match tok {
      Token::QuotedString(s) => s.to_string(),
      _ => {
        return Err(input.new_custom_error(EcssError::ExpectedQuotedString));
      }
    };
    values.push(val);
    input.skip_whitespace();
    let _ = input.try_parse(Parser::expect_comma);
  }

  Ok(values)
}

// ---------------------------------------------------------------------------
// @block body parser
// ---------------------------------------------------------------------------

fn parse_block_body<'i>(
  input: &mut Parser<'i, '_>,
  docs: &[DocComment],
  source: &str,
) -> Result<(Vec<ParamDecl>, Vec<BlockItem>), CssParseError<'i, EcssError>> {
  // Phase 1: greedy collect of @param at the start of the block.
  let mut params: Vec<ParamDecl> = Vec::new();
  loop {
    let checkpoint = input.state();
    input.skip_whitespace();
    if input.is_exhausted() {
      return Ok((params, Vec::new()));
    }

    // Capture the position of the `@param` *before* we consume it, so that
    // attach_doc can find any leading comment that precedes the at-keyword.
    let loc_at_param = input.current_source_location();

    let lookahead =
      input.try_parse(|i| -> Result<bool, CssParseError<'_, EcssError>> {
        let tok = i.next()?.clone();
        match tok {
          Token::AtKeyword(name) => Ok(name.as_ref() == "param"),
          _ => Ok(false),
        }
      });

    if let Ok(true) = lookahead {
      // Cursor is now positioned right after `@param`; parse the rest.
      let p = parse_param_decl(input, loc_at_param, docs, source)?;
      params.push(p);
    } else {
      input.reset(&checkpoint);
      break;
    }
  }

  // Phase 2: regular body via RuleBodyParser. Stray `@param` after the head
  // is rejected by `BodyParser::parse_prelude` directly with
  // `EcssError::ParamAfterBody`.
  let body = parse_rule_body(input)?;
  Ok((params, body))
}

fn parse_param_decl<'i>(
  input: &mut Parser<'i, '_>,
  loc_at_param: cssparser::SourceLocation,
  docs: &[DocComment],
  source: &str,
) -> Result<ParamDecl, CssParseError<'i, EcssError>> {
  let loc = input.current_source_location();
  input.skip_whitespace();

  let name = parse_var_name(input)?;

  // Optional `?`
  let optional: bool = {
    let checkpoint = input.state();
    input.skip_whitespace();
    let q = input.try_parse(|i| -> Result<(), CssParseError<'_, EcssError>> {
      let tok = i.next()?.clone();
      match tok {
        Token::Delim('?') => Ok(()),
        other => Err(i.new_error(BasicParseErrorKind::UnexpectedToken(other))),
      }
    });
    if q.is_ok() {
      true
    } else {
      input.reset(&checkpoint);
      false
    }
  };

  // Required type
  input.skip_whitespace();
  let (param_type, enum_name) = parse_type_annotation(input)?;

  // Optional default value: `:` literal
  let default_value: Option<LiteralValue> = {
    let checkpoint = input.state();
    input.skip_whitespace();
    let result = input.try_parse(
      |i| -> Result<LiteralValue, CssParseError<'_, EcssError>> {
        let tok = i.next()?.clone();
        match tok {
          Token::Colon => {}
          other => {
            return Err(
              i.new_error(BasicParseErrorKind::UnexpectedToken(other)),
            );
          }
        }
        i.skip_whitespace();
        parse_literal(i)
      },
    );
    if let Ok(lit) = result {
      Some(lit)
    } else {
      input.reset(&checkpoint);
      None
    }
  };

  input.skip_whitespace();
  input.expect_semicolon().map_err(|_| {
    input.new_custom_error(EcssError::Custom(
      "expected `;` after @param declaration".into(),
    ))
  })?;

  let end = input.current_source_location();

  let doc_comment =
    attach_doc(docs, loc_at_param.line + 1, loc_at_param.column, source);

  Ok(ParamDecl {
    name,
    param_type,
    enum_name,
    optional,
    default_value,
    doc_comment,
    span: make_span(loc, end),
  })
}

/// Consumes one ident representing the type annotation and returns
/// `(param_type, enum_name)`.
fn parse_type_annotation<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<(String, Option<String>), CssParseError<'i, EcssError>> {
  let tok = input.next()?.clone();
  match tok {
    Token::Ident(s) => {
      let name = s.to_string();
      if is_primitive_type(&name) {
        return Ok((name, None));
      }
      if is_pascal_case(&name) {
        return Ok(("enum".to_string(), Some(name)));
      }
      Err(input.new_custom_error(EcssError::UnknownType(name)))
    }
    other => Err(input.new_error(BasicParseErrorKind::UnexpectedToken(other))),
  }
}

// ---------------------------------------------------------------------------
// @const declaration parser (used both at top level and inside any body)
// ---------------------------------------------------------------------------

fn parse_const_decl_inline<'i>(
  input: &mut Parser<'i, '_>,
  loc: cssparser::SourceLocation,
) -> Result<ConstDecl, CssParseError<'i, EcssError>> {
  input.skip_whitespace();
  let name = parse_var_name(input)?;

  input.skip_whitespace();
  let (value_type, enum_name) = parse_type_annotation(input)?;

  input.skip_whitespace();
  input.expect_colon().map_err(|_| {
    input.new_custom_error(EcssError::Custom(
      "expected `:` after @const type".into(),
    ))
  })?;

  input.skip_whitespace();
  let value = parse_literal(input)?;

  // Note: the `;` after @const is consumed by cssparser's top-level rule
  // dispatcher (via `rule_without_block`). At nested scope it's consumed by
  // BodyParser (also via rule_without_block).
  let end = input.current_source_location();
  Ok(ConstDecl {
    name,
    value_type,
    enum_name,
    value,
    span: make_span(loc, end),
  })
}

// ---------------------------------------------------------------------------
// @debug arguments parser
// ---------------------------------------------------------------------------

/// Parses the prelude of a `@debug` statement: a comma-separated list of
/// arguments (each either a typed literal or a `--ident` variable reference)
/// terminated by `;`. Returns the collected arguments (without consuming the
/// trailing `;` — that's handled by cssparser's statement-rule dispatch via
/// `rule_without_block`).
///
/// Errors with [`EcssError::EmptyDebugArgs`] when the prelude is empty.
fn parse_debug_args<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<Vec<DebugArg>, CssParseError<'i, EcssError>> {
  let mut args: Vec<DebugArg> = Vec::new();

  loop {
    input.skip_whitespace();
    if input.is_exhausted() {
      break;
    }

    let arg = parse_debug_arg(input)?;
    args.push(arg);

    input.skip_whitespace();
    if input.is_exhausted() {
      break;
    }
    // Consume an optional comma between arguments. Trailing commas are
    // accepted (next iteration's `is_exhausted` check breaks out cleanly).
    let _ = input.try_parse(Parser::expect_comma);
  }

  if args.is_empty() {
    return Err(input.new_custom_error(EcssError::EmptyDebugArgs));
  }
  Ok(args)
}

fn parse_debug_arg<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<DebugArg, CssParseError<'i, EcssError>> {
  // Try variable reference first: a single ident starting with "--".
  let checkpoint = input.state();
  let var = input.try_parse(
    |i| -> Result<(String, Span), CssParseError<'_, EcssError>> {
      let start = i.current_source_location();
      let tok = i.next()?.clone();
      let end = i.current_source_location();
      match tok {
        Token::Ident(s) if s.starts_with("--") => {
          Ok((s.to_string(), make_span(start, end)))
        }
        other => Err(i.new_error(BasicParseErrorKind::UnexpectedToken(other))),
      }
    },
  );
  if let Ok((name, span)) = var {
    return Ok(DebugArg::var(name, span));
  }
  input.reset(&checkpoint);

  let lit = parse_literal(input)?;
  let span = lit.span.clone().unwrap_or(Span {
    line: 1,
    column: 1,
    end_line: 1,
    end_column: 1,
  });
  Ok(DebugArg::literal(lit, span))
}

// ---------------------------------------------------------------------------
// Rule body parser
// ---------------------------------------------------------------------------

fn parse_rule_body<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<Vec<BlockItem>, CssParseError<'i, EcssError>> {
  parse_rule_body_ctx(input, false, false)
}

fn parse_rule_body_ctx<'i>(
  input: &mut Parser<'i, '_>,
  in_element: bool,
  in_external: bool,
) -> Result<Vec<BlockItem>, CssParseError<'i, EcssError>> {
  let mut items: Vec<BlockItem> = Vec::new();
  {
    let mut body_parser = BodyParser {
      items: &mut items,
      in_element,
      in_external,
    };
    let rule_parser = RuleBodyParser::new(input, &mut body_parser);
    for result in rule_parser {
      match result {
        Ok(()) => {}
        Err((err, _)) => return Err(err),
      }
    }
  }
  Ok(items)
}

// ---------------------------------------------------------------------------
// BodyParser
// ---------------------------------------------------------------------------

struct BodyParser<'a> {
  items: &'a mut Vec<BlockItem>,
  /// `true` when parsing inside an `@element` body. Forbids nested `@element`
  /// and `@param` in this context.
  in_element: bool,
  /// `true` when parsing inside an `@external` body. Forbids `@param`.
  in_external: bool,
}

impl<'i> DeclarationParser<'i> for BodyParser<'_> {
  type Declaration = ();
  type Error = EcssError;

  fn parse_value<'t>(
    &mut self,
    name: CowRcStr<'i>,
    input: &mut Parser<'i, 't>,
    _state: &cssparser::ParserState,
  ) -> Result<(), CssParseError<'i, EcssError>> {
    let loc = input.current_source_location();

    // Tokenise the declaration value into Vec<DeclValueToken>, distinguishing
    // bare `--ident` (ECSS variable references) from any other CSS tokens.
    let (mut value_tokens, important) = parse_declaration_value(input)?;

    // Trim trailing whitespace from the final Raw token, if any.
    if let Some(DeclValueToken {
      kind,
      text: Some(t),
      ..
    }) = value_tokens.last_mut()
      && kind == "raw"
    {
      *t = t.trim_end().to_string();
      if t.is_empty() {
        value_tokens.pop();
      }
    }
    // Trim leading whitespace from the first Raw token.
    if let Some(DeclValueToken {
      kind,
      text: Some(t),
      ..
    }) = value_tokens.first_mut()
      && kind == "raw"
    {
      *t = t.trim_start().to_string();
    }
    if let Some(DeclValueToken {
      kind,
      text: Some(t),
      ..
    }) = value_tokens.first()
      && kind == "raw"
      && t.is_empty()
    {
      value_tokens.remove(0);
    }

    let end = input.current_source_location();

    self.items.push(BlockItem::declaration(CssDeclaration {
      property: name.to_string(),
      value_tokens,
      important,
      span: make_span(loc, end),
    }));
    Ok(())
  }
}

/// Tokenise the value of a CSS declaration into [`DeclValueToken`]s.
///
/// `--ident` tokens become [`DeclValueToken::EcssVar`] (no `var()` wrapping).
/// Everything else is concatenated into adjacent [`DeclValueToken::Raw`]
/// fragments preserving original whitespace, function calls, and native `var()`.
fn parse_declaration_value<'i>(
  input: &mut Parser<'i, '_>,
) -> Result<(Vec<DeclValueToken>, bool), CssParseError<'i, EcssError>> {
  let mut tokens: Vec<DeclValueToken> = Vec::new();
  let mut raw_buf = String::new();

  let flush = |tokens: &mut Vec<DeclValueToken>, raw_buf: &mut String| {
    if !raw_buf.is_empty() {
      tokens.push(DeclValueToken::raw(std::mem::take(raw_buf)));
    }
  };

  while !input.is_exhausted() {
    let tok = match input.next_including_whitespace() {
      Ok(t) => t.clone(),
      Err(_) => break,
    };

    match &tok {
      Token::Ident(s) if s.starts_with("--") => {
        flush(&mut tokens, &mut raw_buf);
        tokens.push(DeclValueToken::ecss_var(s.to_string()));
      }
      Token::Function(_)
      | Token::ParenthesisBlock
      | Token::SquareBracketBlock
      | Token::CurlyBracketBlock => {
        // For nested blocks, keep raw text via a dedicated nested visitor.
        append_token(&mut raw_buf, &tok);
        let close_char = match &tok {
          Token::Function(_) | Token::ParenthesisBlock => ')',
          Token::SquareBracketBlock => ']',
          Token::CurlyBracketBlock => '}',
          _ => unreachable!(),
        };
        // Recurse into the nested block, still tokenising as a raw text.
        let nested = input.parse_nested_block(
          |i| -> Result<String, CssParseError<'_, EcssError>> {
            let mut s = String::new();
            while !i.is_exhausted() {
              match i.next_including_whitespace_and_comments() {
                Ok(t) => append_token(&mut s, t),
                Err(_) => break,
              }
            }
            Ok(s)
          },
        )?;
        raw_buf.push_str(&nested);
        raw_buf.push(close_char);
      }
      _ => append_token(&mut raw_buf, &tok),
    }
  }

  // Detect trailing `!important`.
  let mut important = false;
  flush(&mut tokens, &mut raw_buf);

  if let Some(last) = tokens.last_mut()
    && last.kind == "raw"
    && let Some(text) = &mut last.text
  {
    let lower = text.to_lowercase();
    if let Some(stripped) = strip_important_suffix(text, &lower) {
      *text = stripped;
      important = true;
    }
  }

  Ok((tokens, important))
}

fn strip_important_suffix(_raw: &str, raw_lower: &str) -> Option<String> {
  // Handles: "red !important" or "red!important"
  if let Some(rest) = raw_lower.strip_suffix("important") {
    let rest = rest.trim_end();
    if let Some(rest2) = rest.strip_suffix('!') {
      return Some(rest2.trim_end().to_owned());
    }
  }
  None
}

impl<'i> QualifiedRuleParser<'i> for BodyParser<'_> {
  type Prelude = (String, cssparser::SourceLocation);
  type QualifiedRule = ();
  type Error = EcssError;

  fn parse_prelude<'t>(
    &mut self,
    input: &mut Parser<'i, 't>,
  ) -> Result<(String, cssparser::SourceLocation), CssParseError<'i, EcssError>>
  {
    let loc = input.current_source_location();
    Ok((collect_raw(input), loc))
  }

  fn parse_block<'t>(
    &mut self,
    prelude: (String, cssparser::SourceLocation),
    _start: &cssparser::ParserState,
    input: &mut Parser<'i, 't>,
  ) -> Result<(), CssParseError<'i, EcssError>> {
    let (selector, loc) = prelude;
    let body = parse_rule_body_ctx(input, self.in_element, self.in_external)?;
    let end = input.current_source_location();
    self.items.push(BlockItem::qualified(CssQualifiedRule {
      selector,
      body,
      span: make_span(loc, end),
    }));
    Ok(())
  }
}

impl<'i> AtRuleParser<'i> for BodyParser<'_> {
  type Prelude = BodyAtPrelude;
  type AtRule = ();
  type Error = EcssError;

  #[allow(clippy::too_many_lines)]
  fn parse_prelude<'t>(
    &mut self,
    name: CowRcStr<'i>,
    input: &mut Parser<'i, 't>,
  ) -> Result<BodyAtPrelude, CssParseError<'i, EcssError>> {
    let loc = input.current_source_location();
    match name.as_ref() {
      "if" => {
        input.expect_parenthesis_block()?;
        let condition = input.parse_nested_block(parse_condition)?;
        Ok(BodyAtPrelude::If { condition, loc })
      }
      "elseif" => {
        input.expect_parenthesis_block()?;
        let condition = input.parse_nested_block(parse_condition)?;
        Ok(BodyAtPrelude::ElseIf { condition, loc })
      }
      "else" => Ok(BodyAtPrelude::Else { _loc: loc }),
      "const" => {
        let decl = parse_const_decl_inline(input, loc)?;
        Ok(BodyAtPrelude::Const { decl, _loc: loc })
      }
      "debug" => {
        let args = parse_debug_args(input)?;
        Ok(BodyAtPrelude::Debug { args, loc })
      }
      "import" => Err(input.new_custom_error(EcssError::ImportInBody)),
      "param" => {
        if self.in_element {
          Err(input.new_custom_error(EcssError::ParamInsideElement))
        } else if self.in_external {
          Err(input.new_custom_error(EcssError::ParamInsideExternal))
        } else {
          Err(input.new_custom_error(EcssError::ParamAfterBody))
        }
      }
      "element" => {
        if self.in_element {
          return Err(input.new_custom_error(EcssError::ElementInsideElement));
        }
        let mut names: Vec<String> = Vec::new();
        loop {
          let n = parse_pascal_ident(input)?;
          if names.iter().any(|existing| existing == &n) {
            return Err(input.new_custom_error(EcssError::Custom(format!(
              "@element: duplicate name '{n}' in list"
            ))));
          }
          names.push(n);
          if input.try_parse(Parser::expect_comma).is_err() {
            break;
          }
          // Trailing comma forbidden: next token must be a PascalCase ident;
          // parse_pascal_ident will produce an error on `{` naturally.
        }
        Ok(BodyAtPrelude::Element { names, loc })
      }
      "external" => {
        // Parse a comma-separated list of `BlockName` or `BlockName.ElementName` targets.
        let mut targets: Vec<ExternalTarget> = Vec::new();
        loop {
          let start = input.current_source_location();
          let block_name = parse_pascal_ident(input)?;

          // Optional `.ElementName` suffix.
          let element_name = input
            .try_parse(|i| -> Result<String, CssParseError<'_, EcssError>> {
              // Consume the `.` delimiter.
              let tok = i.next()?.clone();
              match tok {
                Token::Delim('.') => {}
                other => {
                  return Err(
                    i.new_error(BasicParseErrorKind::UnexpectedToken(other)),
                  );
                }
              }
              parse_pascal_ident(i)
            })
            .ok();

          let end = input.current_source_location();
          let target = ExternalTarget {
            block_name: block_name.clone(),
            element_name: element_name.clone(),
            span: make_span(start, end),
          };

          // Reject duplicate targets (same block_name + element_name pair).
          let is_dup = targets.iter().any(|t| {
            t.block_name == target.block_name
              && t.element_name == target.element_name
          });
          if is_dup {
            let label = match &target.element_name {
              Some(el) => format!("{}.{}", target.block_name, el),
              None => target.block_name.clone(),
            };
            return Err(input.new_custom_error(EcssError::Custom(format!(
              "@external: duplicate target '{label}' in list"
            ))));
          }

          targets.push(target);

          if input.try_parse(Parser::expect_comma).is_err() {
            break;
          }
          // After a comma there must be another target (trailing comma is
          // forbidden); `parse_pascal_ident` on the next iteration will
          // produce a natural error if it sees `{` instead.
        }

        if targets.is_empty() {
          return Err(input.new_custom_error(EcssError::Custom(
            "@external requires at least one target".into(),
          )));
        }

        Ok(BodyAtPrelude::External { targets, loc })
      }
      other => {
        if !is_allowed_in_body(other) {
          return Err(input.new_custom_error(EcssError::UnknownAtRule {
            name: other.to_string(),
            in_body: true,
          }));
        }
        let prelude = collect_raw(input);
        Ok(BodyAtPrelude::Unknown {
          name: name.to_string(),
          prelude,
          loc,
        })
      }
    }
  }

  #[allow(clippy::too_many_lines)]
  fn parse_block<'t>(
    &mut self,
    prelude: BodyAtPrelude,
    _start: &cssparser::ParserState,
    input: &mut Parser<'i, 't>,
  ) -> Result<(), CssParseError<'i, EcssError>> {
    match prelude {
      BodyAtPrelude::If { condition, loc } => {
        let body =
          parse_rule_body_ctx(input, self.in_element, self.in_external)?;
        let end = input.current_source_location();
        self.items.push(BlockItem::if_chain(IfChain {
          if_clause: IfClause {
            condition: condition.to_json(),
            body,
            span: make_span(loc, end),
          },
          else_if_clauses: Vec::new(),
          else_body: None,
          span: make_span(loc, end),
        }));
      }
      BodyAtPrelude::ElseIf { condition, loc } => {
        let body =
          parse_rule_body_ctx(input, self.in_element, self.in_external)?;
        let end = input.current_source_location();
        match self.items.last_mut().and_then(|i| i.if_chain.as_mut()) {
          Some(chain) if chain.else_body.is_none() => {
            chain.span.end_line = end.line;
            chain.span.end_column = end.column;
            chain.else_if_clauses.push(IfClause {
              condition: condition.to_json(),
              body,
              span: make_span(loc, end),
            });
          }
          Some(_) => {
            return Err(input.new_custom_error(EcssError::Custom(
              "@elseif after @else".into(),
            )));
          }
          None => {
            return Err(input.new_custom_error(EcssError::UnexpectedElse));
          }
        }
      }
      BodyAtPrelude::Else { _loc: _ } => {
        let body =
          parse_rule_body_ctx(input, self.in_element, self.in_external)?;
        let end = input.current_source_location();
        match self.items.last_mut().and_then(|i| i.if_chain.as_mut()) {
          Some(chain) if chain.else_body.is_none() => {
            chain.span.end_line = end.line;
            chain.span.end_column = end.column;
            chain.else_body = Some(body);
          }
          Some(_) => {
            return Err(
              input
                .new_custom_error(EcssError::Custom("Duplicate @else".into())),
            );
          }
          None => {
            return Err(input.new_custom_error(EcssError::UnexpectedElse));
          }
        }
      }
      BodyAtPrelude::Const { .. } => {
        return Err(input.new_custom_error(EcssError::Custom(
          "@const must end with `;`, not a block".into(),
        )));
      }
      BodyAtPrelude::Debug { .. } => {
        return Err(input.new_custom_error(EcssError::Custom(
          "@debug must end with `;`, not a block".into(),
        )));
      }
      BodyAtPrelude::Element { names, loc } => {
        // Parse element body in element context (forbids nested @element and @param)
        let body = parse_rule_body_ctx(input, true, self.in_external)?;
        let end = input.current_source_location();
        let span = make_span(loc, end);
        for name in names {
          self.items.push(BlockItem::element(ElementDecl {
            name,
            body: body.clone(),
            span: span.clone(),
          }));
        }
      }
      BodyAtPrelude::External { targets, loc } => {
        // Parse external body in external context (forbids @param; @element and @external are allowed).
        let body = parse_rule_body_ctx(input, self.in_element, true)?;
        let end = input.current_source_location();
        self.items.push(BlockItem::external(ExternalDecl {
          targets,
          body,
          span: make_span(loc, end),
        }));
      }
      BodyAtPrelude::Unknown { name, prelude, loc } => {
        let block = collect_raw(input);
        let end = input.current_source_location();
        self.items.push(BlockItem::at_rule(CssRawAtRule {
          name,
          prelude,
          block: Some(block),
          span: make_span(loc, end),
        }));
      }
    }
    Ok(())
  }

  fn rule_without_block(
    &mut self,
    prelude: BodyAtPrelude,
    _start: &cssparser::ParserState,
  ) -> Result<(), ()> {
    match prelude {
      BodyAtPrelude::Const { decl, .. } => {
        self.items.push(BlockItem::const_decl(decl));
        Ok(())
      }
      BodyAtPrelude::Debug { args, loc } => {
        self.items.push(BlockItem::debug(DebugStmt {
          args,
          span: make_span(loc, loc),
        }));
        Ok(())
      }
      BodyAtPrelude::Unknown { name, prelude, loc } => {
        self.items.push(BlockItem::at_rule(CssRawAtRule {
          name,
          prelude,
          block: None,
          span: make_span(loc, loc),
        }));
        Ok(())
      }
      _ => Err(()),
    }
  }
}

impl RuleBodyItemParser<'_, (), EcssError> for BodyParser<'_> {
  fn parse_qualified(&self) -> bool {
    true
  }
  fn parse_declarations(&self) -> bool {
    true
  }
}
