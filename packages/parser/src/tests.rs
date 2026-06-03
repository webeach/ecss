//! Unit tests for the ECSS parser.

use crate::parser::parse;

// ---------------------------------------------------------------------------
// @enum
// ---------------------------------------------------------------------------

#[test]
fn parses_enum_basic() {
  let src = r#"
    @enum Theme {
      values: "light", "dark";
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
  let rule = &ast.rules[0];
  assert_eq!(rule.kind, "enum");
  let e = rule.enum_decl.as_ref().unwrap();
  assert_eq!(e.name, "Theme");
  assert_eq!(e.values, vec!["light", "dark"]);
}

#[test]
fn rejects_unquoted_enum_value() {
  let src = r#"
    @enum Theme { values: light, dark; }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_lowercase_enum_name() {
  let src = r#"
    @enum theme { values: "light"; }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn parses_enum_with_extends() {
  let src = r#"
    @enum A { values: "one", "two"; }
    @enum B extends A { values: "three", "four"; }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 2);
  // A has no extends
  let a = ast.rules[0].enum_decl.as_ref().unwrap();
  assert_eq!(a.name, "A");
  assert!(a.extends.is_none());
  // B extends A
  let b = ast.rules[1].enum_decl.as_ref().unwrap();
  assert_eq!(b.name, "B");
  assert_eq!(b.extends.as_deref(), Some("A"));
  assert_eq!(b.values, vec!["three", "four"]);
}

#[test]
fn rejects_extends_with_non_pascal_parent() {
  let src = r#"
    @enum B extends parent { values: "x"; }
  "#;
  assert!(parse(src).is_err());
}

// ---------------------------------------------------------------------------
// @block + @param
// ---------------------------------------------------------------------------

#[test]
fn parses_block_no_params() {
  let src = r#"
    @block Card {
      background: red;
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules[0].kind, "block");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.name, "Card");
  assert!(b.params.is_empty());
  assert_eq!(b.body.len(), 1);
  let decl = b.body[0].declaration.as_ref().unwrap();
  assert_eq!(decl.property, "background");
  // value_tokens contain a single Raw "red"
  assert_eq!(decl.value_tokens.len(), 1);
  assert_eq!(decl.value_tokens[0].kind, "raw");
  assert_eq!(decl.value_tokens[0].text.as_deref(), Some("red"));
  assert!(!decl.important);
}

#[test]
fn parses_block_with_typed_params() {
  let src = r#"
    @block Card {
      @param --is-active boolean: true;
      @param --theme Theme: "light";
      @param --size number: 16;
      @param --radius unit: 6px;
      @param --label? string;
      background: white;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.params.len(), 5);

  let p0 = &b.params[0];
  assert_eq!(p0.name, "--is-active");
  assert_eq!(p0.param_type, "boolean");
  assert!(!p0.optional);
  assert_eq!(p0.default_value.as_ref().unwrap().kind, "boolean");
  assert_eq!(p0.default_value.as_ref().unwrap().boolean, Some(true));

  let p1 = &b.params[1];
  assert_eq!(p1.param_type, "enum");
  assert_eq!(p1.enum_name.as_deref(), Some("Theme"));
  assert_eq!(p1.default_value.as_ref().unwrap().kind, "string");
  assert_eq!(
    p1.default_value.as_ref().unwrap().string.as_deref(),
    Some("light")
  );

  let p2 = &b.params[2];
  assert_eq!(p2.param_type, "number");
  let lit2 = p2.default_value.as_ref().unwrap();
  assert_eq!(lit2.kind, "number");
  assert_eq!(lit2.number, Some(16.0));

  let p3 = &b.params[3];
  assert_eq!(p3.param_type, "unit");
  let lit3 = p3.default_value.as_ref().unwrap();
  assert_eq!(lit3.kind, "unit");
  assert_eq!(lit3.number, Some(6.0));
  assert_eq!(lit3.unit_suffix.as_deref(), Some("px"));

  let p4 = &b.params[4];
  assert!(p4.optional);
  assert_eq!(p4.param_type, "string");
  assert!(p4.default_value.is_none());
}

#[test]
fn rejects_param_after_body() {
  let src = r#"
    @block Card {
      background: red;
      @param --x string: "x";
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_unquoted_string_default() {
  let src = r#"
    @block Card {
      @param --label string: hello;
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_uppercase_unit_suffix() {
  let src = r#"
    @block Card {
      @param --r unit: 10PX;
    }
  "#;
  assert!(parse(src).is_err());
}

// ---------------------------------------------------------------------------
// @const
// ---------------------------------------------------------------------------

#[test]
fn parses_const_at_top_level() {
  let src = r#"
    @const --primary string: "Arial";
    @const --gap unit: 4px;
    @const --count number: 3;
    @const --enabled boolean: false;
    @const --void null: null;
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 5);
  for r in &ast.rules {
    assert_eq!(r.kind, "const");
  }
  let c0 = ast.rules[0].const_decl.as_ref().unwrap();
  assert_eq!(c0.name, "--primary");
  assert_eq!(c0.value_type, "string");
  assert_eq!(c0.value.string.as_deref(), Some("Arial"));

  let c1 = ast.rules[1].const_decl.as_ref().unwrap();
  assert_eq!(c1.value_type, "unit");
  assert_eq!(c1.value.number, Some(4.0));
  assert_eq!(c1.value.unit_suffix.as_deref(), Some("px"));

  let c4 = ast.rules[4].const_decl.as_ref().unwrap();
  assert_eq!(c4.value_type, "null");
  assert_eq!(c4.value.kind, "null");
}

#[test]
fn parses_const_inside_block_body() {
  let src = r#"
    @block Card {
      @param --is-active boolean: true;
      @const --bg string: "red";
      background: --bg;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.body.len(), 2);
  assert_eq!(b.body[0].kind, "const");
  let c = b.body[0].const_decl.as_ref().unwrap();
  assert_eq!(c.name, "--bg");
  assert_eq!(b.body[1].kind, "declaration");
}

// ---------------------------------------------------------------------------
// color literals
// ---------------------------------------------------------------------------

#[test]
fn parses_color_param_hex_short() {
  let src = r#"
    @block Card {
      @param --bg color: #fff;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  assert_eq!(p.param_type, "color");
  let lit = p.default_value.as_ref().unwrap();
  assert_eq!(lit.kind, "color");
  assert_eq!(lit.color.as_deref(), Some("#ffffff"));
}

#[test]
fn parses_color_param_hex_with_alpha_collapse() {
  let src = r#"
    @block Card {
      @param --bg color: #FFFFFFFF;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  assert_eq!(
    p.default_value.as_ref().unwrap().color.as_deref(),
    Some("#ffffff")
  );
}

#[test]
fn parses_color_param_hex_with_partial_alpha() {
  let src = r#"
    @block Card {
      @param --bg color: #ABCD1280;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  assert_eq!(
    p.default_value.as_ref().unwrap().color.as_deref(),
    Some("#abcd1280")
  );
}

#[test]
fn parses_color_param_function() {
  let src = r#"
    @block Card {
      @param --bg color: RGB(0, 0, 0);
    }
  "#;
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  let lit = p.default_value.as_ref().unwrap();
  assert_eq!(lit.kind, "color");
  assert_eq!(lit.color.as_deref(), Some("rgb(0, 0, 0)"));
}

#[test]
fn parses_color_function_with_slash_alpha() {
  let src = r#"
    @block Card {
      @param --bg color: rgb(0 0 0 / 0.5);
    }
  "#;
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  assert_eq!(
    p.default_value.as_ref().unwrap().color.as_deref(),
    Some("rgb(0 0 0 / 0.5)")
  );
}

#[test]
fn parses_color_mix_function() {
  let src = r#"
    @block Card {
      @param --bg color: color-mix(in srgb, #ff0000 50%, #0000ff);
    }
  "#;
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  let raw = p.default_value.as_ref().unwrap().color.as_deref().unwrap();
  assert!(raw.starts_with("color-mix("), "got: {raw}");
}

#[test]
fn parses_const_color() {
  let src = r#"
    @const --primary color: #FF0000;
  "#;
  let ast = parse(src).expect("should parse");
  let c = ast.rules[0].const_decl.as_ref().unwrap();
  assert_eq!(c.value_type, "color");
  assert_eq!(c.value.kind, "color");
  assert_eq!(c.value.color.as_deref(), Some("#ff0000"));
}

#[test]
fn rejects_named_color_as_color_default() {
  let src = r#"
    @block Card {
      @param --bg color: red;
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_invalid_hex_length() {
  let src = r#"
    @block Card {
      @param --bg color: #ff;
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_unknown_color_function() {
  let src = r#"
    @block Card {
      @param --bg color: calc(1 + 1);
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn parses_color_in_if_comparison() {
  let src = r#"
    @block Card {
      @param --c color: #fff;
      @if (--c == #FFFFFF) {
        color: black;
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  let chain = b.body[0].if_chain.as_ref().unwrap();
  let cond = &chain.if_clause.condition;
  // serialised JSON ConditionExpr: { kind: "comparison", left, op, right }
  assert_eq!(cond["kind"], "comparison");
  assert_eq!(cond["right"]["kind"], "literal");
  assert_eq!(cond["right"]["value"]["kind"], "color");
  assert_eq!(cond["right"]["value"]["color"], "#ffffff");
}

// ---------------------------------------------------------------------------
// CSS declaration values: --var refs vs raw text vs native var()
// ---------------------------------------------------------------------------

#[test]
fn declaration_value_tokenises_var_refs_and_raw() {
  let src = r#"
    @block Card {
      @param --gap unit: 4px;
      padding: --gap 10px;
      border: 1px solid var(--external);
    }
  "#;
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();

  let padding = b.body[0].declaration.as_ref().unwrap();
  assert_eq!(padding.property, "padding");
  // Expect: EcssVar(--gap), Raw(" 10px")
  assert_eq!(padding.value_tokens.len(), 2);
  assert_eq!(padding.value_tokens[0].kind, "ecss-var");
  assert_eq!(padding.value_tokens[0].name.as_deref(), Some("--gap"));
  assert_eq!(padding.value_tokens[1].kind, "raw");
  assert!(
    padding.value_tokens[1]
      .text
      .as_deref()
      .unwrap()
      .contains("10px")
  );

  let border = b.body[1].declaration.as_ref().unwrap();
  // Native var(--external) stays as Raw including the parentheses.
  assert_eq!(border.value_tokens.len(), 1);
  assert_eq!(border.value_tokens[0].kind, "raw");
  let txt = border.value_tokens[0].text.as_deref().unwrap();
  assert!(txt.contains("var(--external)"), "got: {txt:?}");
}

#[test]
fn parses_important_declaration() {
  let src = r#"
    @block Card {
      background: red !important;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let decl = ast.rules[0].block.as_ref().unwrap().body[0]
    .declaration
    .as_ref()
    .unwrap();
  assert!(decl.important);
  let txt = decl.value_tokens[0].text.as_deref().unwrap();
  assert_eq!(txt.trim(), "red");
}

// ---------------------------------------------------------------------------
// @if / @elseif / @else
// ---------------------------------------------------------------------------

#[test]
fn parses_if_var_condition() {
  let src = r#"
    @block Card {
      @param --is-active boolean: false;
      @if (--is-active) { color: red; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body[0].kind, "if-chain");
  let chain = body[0].if_chain.as_ref().unwrap();
  let cond = &chain.if_clause.condition;
  assert_eq!(cond["kind"], "var");
  assert_eq!(cond["var"], "--is-active");
}

#[test]
fn parses_if_negation() {
  let src = r#"
    @block Card {
      @param --is-active boolean: false;
      @if (!--is-active) { color: red; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let chain = ast.rules[0].block.as_ref().unwrap().body[0]
    .if_chain
    .as_ref()
    .unwrap();
  let cond = &chain.if_clause.condition;
  assert_eq!(cond["kind"], "not");
  assert_eq!(cond["expr"]["kind"], "var");
  assert_eq!(cond["expr"]["var"], "--is-active");
}

#[test]
fn parses_if_comparison_with_literal() {
  let src = r#"
    @enum Theme { values: "dark"; }
    @block Card {
      @param --theme Theme: "dark";
      @if (--theme == "dark") { background: black; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let chain = ast.rules[1].block.as_ref().unwrap().body[0]
    .if_chain
    .as_ref()
    .unwrap();
  let cond = &chain.if_clause.condition;
  assert_eq!(cond["kind"], "comparison");
  assert_eq!(cond["left"]["kind"], "var");
  assert_eq!(cond["left"]["var"], "--theme");
  assert_eq!(cond["op"], "==");
  assert_eq!(cond["right"]["kind"], "literal");
  assert_eq!(cond["right"]["value"]["kind"], "string");
  assert_eq!(cond["right"]["value"]["string"], "dark");
}

#[test]
fn parses_if_comparison_with_var() {
  let src = r#"
    @block Card {
      @param --a string: "x";
      @param --b string: "x";
      @if (--a == --b) { color: red; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let chain = ast.rules[0].block.as_ref().unwrap().body[0]
    .if_chain
    .as_ref()
    .unwrap();
  let cond = &chain.if_clause.condition;
  assert_eq!(cond["kind"], "comparison");
  assert_eq!(cond["left"]["kind"], "var");
  assert_eq!(cond["left"]["var"], "--a");
  assert_eq!(cond["right"]["kind"], "var");
  assert_eq!(cond["right"]["var"], "--b");
}

#[test]
fn parses_if_comparison_with_literal_on_left() {
  // `1 == 1`, `200px == --width`, etc. — the parser no longer requires a
  // variable on the left, so fully-static comparisons can be folded later.
  let src = r#"
    @block Card {
      @param --width unit: 100px;
      @if (200px == --width) { color: black; }
      @if (1 == 1) { color: red; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;

  let c1 = &body[0].if_chain.as_ref().unwrap().if_clause.condition;
  assert_eq!(c1["kind"], "comparison");
  assert_eq!(c1["left"]["kind"], "literal");
  assert_eq!(c1["left"]["value"]["kind"], "unit");
  assert_eq!(c1["left"]["value"]["number"], 200.0);
  assert_eq!(c1["left"]["value"]["unitSuffix"], "px");
  assert_eq!(c1["right"]["kind"], "var");
  assert_eq!(c1["right"]["var"], "--width");

  let c2 = &body[1].if_chain.as_ref().unwrap().if_clause.condition;
  assert_eq!(c2["kind"], "comparison");
  assert_eq!(c2["left"]["kind"], "literal");
  assert_eq!(c2["left"]["value"]["kind"], "number");
  assert_eq!(c2["left"]["value"]["number"], 1.0);
  assert_eq!(c2["right"]["kind"], "literal");
  assert_eq!(c2["right"]["value"]["kind"], "number");
  assert_eq!(c2["right"]["value"]["number"], 1.0);
}

#[test]
fn parses_bare_literal_in_if_condition_as_truthiness() {
  // Bare literals are now allowed as JS-style truthiness checks. The
  // transformer's const-substitution pass folds them to a static boolean.
  let src = r#"
    @block Card {
      @if (1) { color: red; }
      @if (true) { color: blue; }
      @if (0) { color: green; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;

  let c1 = &body[0].if_chain.as_ref().unwrap().if_clause.condition;
  assert_eq!(c1["kind"], "literal");
  assert_eq!(c1["value"]["kind"], "number");
  assert_eq!(c1["value"]["number"], 1.0);

  let c2 = &body[1].if_chain.as_ref().unwrap().if_clause.condition;
  assert_eq!(c2["kind"], "literal");
  assert_eq!(c2["value"]["kind"], "boolean");
  assert_eq!(c2["value"]["boolean"], true);

  let c3 = &body[2].if_chain.as_ref().unwrap().if_clause.condition;
  assert_eq!(c3["kind"], "literal");
  assert_eq!(c3["value"]["kind"], "number");
  assert_eq!(c3["value"]["number"], 0.0);
}

#[test]
fn parses_if_comparison_with_null_and_boolean() {
  let src = r#"
    @block Card {
      @param --x? string;
      @param --y boolean: false;
      @if (--x == null) { color: red; }
      @if (--y == true) { color: blue; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  let c1 = body[0]
    .if_chain
    .as_ref()
    .unwrap()
    .if_clause
    .condition
    .clone();
  assert_eq!(c1["right"]["value"]["kind"], "null");
  let c2 = body[1]
    .if_chain
    .as_ref()
    .unwrap()
    .if_clause
    .condition
    .clone();
  assert_eq!(c2["right"]["value"]["kind"], "boolean");
  assert_eq!(c2["right"]["value"]["boolean"], true);
}

#[test]
fn parses_if_elseif_else_chain() {
  let src = r#"
    @enum Theme { values: "light", "dark", "auto"; }
    @block Card {
      @param --theme Theme: "light";
      @if (--theme == "light") { background: white; }
      @elseif (--theme == "dark") { background: black; }
      @else { background: gray; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let chain = ast.rules[1].block.as_ref().unwrap().body[0]
    .if_chain
    .as_ref()
    .unwrap();
  assert_eq!(chain.else_if_clauses.len(), 1);
  assert!(chain.else_body.is_some());
}

// ---------------------------------------------------------------------------
// Nested selectors and qualified rules
// ---------------------------------------------------------------------------

#[test]
fn parses_nested_selector_in_block() {
  let src = r#"
    @block Card {
      @param --is-active boolean: false;
      padding: 16px;
      &:hover {
        background: green;
        @if (--is-active) { background: yellow; }
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 2);
  assert_eq!(body[0].kind, "declaration");
  assert_eq!(body[1].kind, "qualified-rule");
  let nested = body[1].qualified_rule.as_ref().unwrap();
  assert!(nested.selector.contains("hover"));
  assert_eq!(nested.body.len(), 2);
  assert_eq!(nested.body[1].kind, "if-chain");
}

// ---------------------------------------------------------------------------
// Multiple top-level rules
// ---------------------------------------------------------------------------

#[test]
fn parses_multiple_top_level_rules() {
  let src = r#"
    @enum Theme { values: "light", "dark"; }
    @const --gap unit: 4px;
    @block Card {
      background: white;
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 3);
  assert_eq!(ast.rules[0].kind, "enum");
  assert_eq!(ast.rules[1].kind, "const");
  assert_eq!(ast.rules[2].kind, "block");
}

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

#[test]
fn returns_error_on_missing_enum_name() {
  let src = r#"
    @enum {
      values: "a", "b";
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn returns_error_on_lowercase_block_name() {
  let src = r#"@block card { background: red; }"#;
  assert!(parse(src).is_err());
}

// ---------------------------------------------------------------------------
// @debug
// ---------------------------------------------------------------------------

#[test]
fn parses_debug_with_literals() {
  let src = r#"
    @block Card {
      @debug 123, "hello", 10px, true, null;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 1);
  assert_eq!(body[0].kind, "debug");
  let dbg = body[0].debug.as_ref().unwrap();
  assert_eq!(dbg.args.len(), 5);

  assert_eq!(dbg.args[0].kind, "literal");
  assert_eq!(dbg.args[0].literal.as_ref().unwrap().kind, "number");
  assert_eq!(dbg.args[0].literal.as_ref().unwrap().number, Some(123.0));

  assert_eq!(dbg.args[1].literal.as_ref().unwrap().kind, "string");
  assert_eq!(
    dbg.args[1].literal.as_ref().unwrap().string.as_deref(),
    Some("hello")
  );

  assert_eq!(dbg.args[2].literal.as_ref().unwrap().kind, "unit");
  assert_eq!(
    dbg.args[2].literal.as_ref().unwrap().unit_suffix.as_deref(),
    Some("px")
  );

  assert_eq!(dbg.args[3].literal.as_ref().unwrap().kind, "boolean");
  assert_eq!(dbg.args[3].literal.as_ref().unwrap().boolean, Some(true));

  assert_eq!(dbg.args[4].literal.as_ref().unwrap().kind, "null");
}

#[test]
fn parses_debug_with_var_references() {
  let src = r#"
    @block Card {
      @param --variant string: "primary";
      @debug --variant, "static";
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  let dbg = body[0].debug.as_ref().unwrap();
  assert_eq!(dbg.args.len(), 2);
  assert_eq!(dbg.args[0].kind, "var");
  assert_eq!(dbg.args[0].var_name.as_deref(), Some("--variant"));
  assert_eq!(dbg.args[1].kind, "literal");
}

#[test]
fn parses_debug_inside_if_branch() {
  let src = r#"
    @block Card {
      @param --is-active boolean: false;
      @if (--is-active) {
        @debug "active branch", --is-active;
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  let chain = body[0].if_chain.as_ref().unwrap();
  let inner = &chain.if_clause.body;
  assert_eq!(inner[0].kind, "debug");
  let dbg = inner[0].debug.as_ref().unwrap();
  assert_eq!(dbg.args.len(), 2);
}

#[test]
fn parses_debug_inside_qualified_rule() {
  let src = r#"
    @block Card {
      &:hover {
        @debug "hover";
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  let qr = body[0].qualified_rule.as_ref().unwrap();
  assert_eq!(qr.body[0].kind, "debug");
}

#[test]
fn rejects_debug_at_top_level() {
  let src = r#"@debug "hello";"#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_empty_debug_arguments() {
  let src = r#"
    @block Card {
      @debug;
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn rejects_debug_with_block() {
  let src = r#"
    @block Card {
      @debug "x" { }
    }
  "#;
  assert!(parse(src).is_err());
}

// ---------------------------------------------------------------------------
// Line comments (`// ...`)
// ---------------------------------------------------------------------------

#[test]
fn parses_top_level_line_comment() {
  let src = r#"
    // top-level line comment
    @block Card {
      background: red;
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
  assert_eq!(ast.rules[0].kind, "block");
}

#[test]
fn parses_trailing_line_comment_after_declaration() {
  let src =
    "@block Card {\n  background: red; // brand colour\n  color: blue;\n}\n";
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 2);
  assert_eq!(body[0].declaration.as_ref().unwrap().property, "background");
  assert_eq!(body[1].declaration.as_ref().unwrap().property, "color");
}

#[test]
fn parses_line_comment_on_its_own_line_inside_block() {
  let src = r#"
    @block Card {
      // a comment
      background: red;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 1);
  assert_eq!(body[0].declaration.as_ref().unwrap().property, "background");
}

#[test]
fn parses_line_comment_inside_if_branch() {
  let src = r#"
    @block Card {
      @param --is-active boolean: false;
      @if (--is-active) {
        // active state
        background: green;
      } @else {
        background: gray; // inactive
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  let chain = body
    .iter()
    .find(|item| item.kind == "if-chain")
    .and_then(|item| item.if_chain.as_ref())
    .expect("should have @if chain");
  // One @if clause + an @else body (no @elseif).
  assert!(chain.else_if_clauses.is_empty());
  assert!(chain.else_body.is_some());
  assert!(!chain.if_clause.body.is_empty());
}

#[test]
fn parses_line_comment_at_eof_without_newline() {
  let src = "@block Card { background: red; } // tail";
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
}

#[test]
fn line_comment_does_not_strip_inside_string_literal() {
  let src = r#"
    @block Card {
      content: "foo // not-a-comment bar";
      color: red;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 2);
  let value = &body[0].declaration.as_ref().unwrap().value_tokens;
  let joined: String = value.iter().filter_map(|t| t.text.clone()).collect();
  assert!(
    joined.contains("foo // not-a-comment bar"),
    "string content must be preserved verbatim, got: {joined:?}"
  );
}

#[test]
fn line_comment_does_not_strip_inside_url() {
  let src = r#"
    @block Card {
      background: url(http://example.com/a.png);
    }
  "#;
  let ast = parse(src).expect("should parse");
  let value = &ast.rules[0].block.as_ref().unwrap().body[0]
    .declaration
    .as_ref()
    .unwrap()
    .value_tokens;
  let joined: String = value.iter().filter_map(|t| t.text.clone()).collect();
  assert!(
    joined.contains("http://example.com/a.png"),
    "URL must survive untouched, got: {joined:?}"
  );
}

// ---------------------------------------------------------------------------
// At-rule whitelist (strict mode)
// ---------------------------------------------------------------------------

#[test]
fn allows_native_media_at_top_level() {
  let src = r#"
    @media (min-width: 600px) {
      .x { color: red; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
  assert_eq!(ast.rules[0].kind, "at-rule");
  let at = ast.rules[0].at_rule.as_ref().unwrap();
  assert_eq!(at.name, "media");
  assert!(at.block.is_some());
}

#[test]
fn allows_keyframes_at_top_level() {
  let src = r#"
    @keyframes spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
  let at = ast.rules[0].at_rule.as_ref().unwrap();
  assert_eq!(at.name, "keyframes");
}

#[test]
fn allows_layer_statement_form() {
  let src = "@layer reset, base, components;";
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
  let at = ast.rules[0].at_rule.as_ref().unwrap();
  assert_eq!(at.name, "layer");
  assert!(at.block.is_none());
}

#[test]
fn allows_import_at_top_level() {
  let src = r#"@import "reset.css";"#;
  let ast = parse(src).expect("should parse");
  let at = ast.rules[0].at_rule.as_ref().unwrap();
  assert_eq!(at.name, "import");
}

#[test]
fn rejects_unknown_at_rule_at_top_level() {
  let src = "@foobar { color: red; }";
  let err = parse(src).expect_err("should reject @foobar");
  assert!(
    err.message.contains("Unknown at-rule: @foobar"),
    "got: {}",
    err.message
  );
  assert!(
    err.message.contains("@media"),
    "error should list allowed at-rules, got: {}",
    err.message
  );
}

#[test]
fn rejects_vendor_prefixed_keyframes() {
  let src = "@-webkit-keyframes spin { from { color: red; } }";
  let err = parse(src).expect_err("should reject vendor-prefixed at-rule");
  assert!(
    err.message.contains("Unknown at-rule: @-webkit-keyframes"),
    "got: {}",
    err.message
  );
}

#[test]
fn rejects_import_inside_qualified_rule() {
  let src = r#"
    .x {
      @import "x.css";
    }
  "#;
  let err = parse(src).expect_err("@import is top-level only");
  // @import inside a body is caught by the ImportInBody error handler
  assert!(
    err.message.to_lowercase().contains("import"),
    "got: {}",
    err.message
  );
}

#[test]
fn rejects_charset_inside_block() {
  let src = r#"
    @block Card {
      @charset "utf-8";
    }
  "#;
  let err = parse(src).expect_err("@charset is top-level only");
  assert!(err.message.contains("Unknown at-rule: @charset"));
}

#[test]
fn allows_native_media_inside_block() {
  let src = r#"
    @block Card {
      background: white;
      @media (min-width: 600px) {
        background: blue;
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 2);
  assert_eq!(body[1].kind, "at-rule");
  assert_eq!(body[1].at_rule.as_ref().unwrap().name, "media");
}

#[test]
fn rejects_unknown_at_rule_inside_block() {
  let src = r#"
    @block Card {
      @whatever { background: red; }
    }
  "#;
  let err = parse(src).expect_err("should reject @whatever in body");
  assert!(err.message.contains("Unknown at-rule: @whatever"));
  assert!(err.message.contains("in this scope"));
}

#[test]
fn preserves_media_prelude_and_body_verbatim() {
  // Regression: `collect_raw` must recurse into nested block tokens. Without
  // the recursion, cssparser silently skipped over `(min-width: 100px)` and
  // the inner `span { ... }` body, so the at-rule round-tripped to broken
  // CSS like "@media ( span {".
  let src = r#"
    @media (min-width: 100px) {
      span {
        color: initial;
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 1);
  let at = ast.rules[0].at_rule.as_ref().unwrap();
  assert_eq!(at.name, "media");
  assert!(
    at.prelude.contains("min-width: 100px"),
    "prelude must preserve nested () content, got: {:?}",
    at.prelude
  );
  let body = at.block.as_deref().expect("block at-rule must have a body");
  assert!(
    body.contains("color: initial"),
    "body must preserve nested {{}} content, got: {body:?}"
  );
  assert!(
    body.contains("span"),
    "body must contain `span`, got: {body:?}"
  );
}

#[test]
fn preserves_keyframes_body_verbatim() {
  let src = r#"
    @keyframes spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let at = ast.rules[0].at_rule.as_ref().unwrap();
  let body = at.block.as_deref().expect("keyframes must have a body");
  assert!(body.contains("rotate(0deg)"), "got: {body:?}");
  assert!(body.contains("rotate(360deg)"), "got: {body:?}");
}

#[test]
fn rejects_unknown_at_rule_inside_qualified_rule() {
  let src = r#"
    .x {
      @nope { color: red; }
    }
  "#;
  let err = parse(src).expect_err("should reject @nope in qualified rule");
  assert!(err.message.contains("Unknown at-rule: @nope"));
}

// ---------------------------------------------------------------------------
// @element
// ---------------------------------------------------------------------------

#[test]
fn parses_element_basic() {
  let src = r#"
    @block Button {
      @element Text {
        color: red;
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.body.len(), 1);
  let item = &b.body[0];
  assert_eq!(item.kind, "element");
  let el = item.element.as_ref().unwrap();
  assert_eq!(el.name, "Text");
  assert_eq!(el.body.len(), 1);
  let decl = el.body[0].declaration.as_ref().unwrap();
  assert_eq!(decl.property, "color");
}

#[test]
fn parses_multiple_elements() {
  let src = r#"
    @block Button {
      @element Text { color: red; }
      @element Icon { display: flex; }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 2);
  assert_eq!(body[0].kind, "element");
  assert_eq!(body[0].element.as_ref().unwrap().name, "Text");
  assert_eq!(body[1].kind, "element");
  assert_eq!(body[1].element.as_ref().unwrap().name, "Icon");
}

#[test]
fn parses_element_inside_qualified_rule() {
  let src = r#"
    @block Button {
      &:hover {
        @element Text {
          color: blue;
        }
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let block_body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(block_body.len(), 1);
  assert_eq!(block_body[0].kind, "qualified-rule");
  let qr = block_body[0].qualified_rule.as_ref().unwrap();
  assert_eq!(qr.body.len(), 1);
  assert_eq!(qr.body[0].kind, "element");
  let el = qr.body[0].element.as_ref().unwrap();
  assert_eq!(el.name, "Text");
}

#[test]
fn parses_element_inside_if_branch() {
  let src = r#"
    @block Button {
      @param --with-icon boolean;
      @if (!--with-icon) {
        @element Icon {
          display: none;
        }
      }
    }
  "#;
  let ast = parse(src).expect("should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body[0].kind, "if-chain");
  let chain = body[0].if_chain.as_ref().unwrap();
  let if_body = &chain.if_clause.body;
  assert_eq!(if_body.len(), 1);
  assert_eq!(if_body[0].kind, "element");
  assert_eq!(if_body[0].element.as_ref().unwrap().name, "Icon");
}

#[test]
fn parses_element_empty_body() {
  let src = r#"
    @block Button {
      @element Text {}
    }
  "#;
  let ast = parse(src).expect("empty @element body is valid");
  let el = ast.rules[0].block.as_ref().unwrap().body[0]
    .element
    .as_ref()
    .unwrap();
  assert_eq!(el.name, "Text");
  assert!(el.body.is_empty());
}

#[test]
fn parses_same_element_name_multiple_times() {
  let src = r#"
    @block Button {
      @element Text { color: red; }
      @element Text { font-size: 14px; }
    }
  "#;
  let ast = parse(src).expect("duplicate @element names are allowed");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 2);
  assert_eq!(body[0].element.as_ref().unwrap().name, "Text");
  assert_eq!(body[1].element.as_ref().unwrap().name, "Text");
}

#[test]
fn rejects_element_at_top_level() {
  let src = r#"
    @element Text { color: red; }
  "#;
  let err = parse(src).expect_err("@element at top level should fail");
  assert!(err.message.contains("@element"), "got: {}", err.message);
}

#[test]
fn rejects_element_inside_element() {
  let src = r#"
    @block Button {
      @element Text {
        @element Inner { color: red; }
      }
    }
  "#;
  let err = parse(src).expect_err("nested @element should fail");
  assert!(err.message.contains("@element"), "got: {}", err.message);
}

#[test]
fn rejects_param_inside_element() {
  let src = r#"
    @block Button {
      @element Text {
        @param --foo boolean;
        color: red;
      }
    }
  "#;
  let err = parse(src).expect_err("@param inside @element should fail");
  assert!(err.message.contains("@param"), "got: {}", err.message);
}

#[test]
fn rejects_lowercase_element_name() {
  let src = r#"
    @block Button {
      @element text { color: red; }
    }
  "#;
  assert!(parse(src).is_err());
}

#[test]
fn parses_element_list_two_names() {
  let src = r#"
    @block Card {
      @element TextOne, TextTwo { font-size: 16px; }
    }
  "#;
  let ast = parse(src).expect("list of two names should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  // Desugared into two separate ElementDecl nodes.
  assert_eq!(body.len(), 2);
  assert_eq!(body[0].kind, "element");
  assert_eq!(body[0].element.as_ref().unwrap().name, "TextOne");
  assert_eq!(body[1].kind, "element");
  assert_eq!(body[1].element.as_ref().unwrap().name, "TextTwo");
  // Both share the same body content.
  let decl0 = body[0].element.as_ref().unwrap().body[0]
    .declaration
    .as_ref()
    .unwrap();
  let decl1 = body[1].element.as_ref().unwrap().body[0]
    .declaration
    .as_ref()
    .unwrap();
  assert_eq!(decl0.property, "font-size");
  assert_eq!(decl1.property, "font-size");
}

#[test]
fn parses_element_list_three_names() {
  let src = r#"
    @block Card {
      @element LabelA, LabelB, LabelC { color: red; }
    }
  "#;
  let ast = parse(src).expect("list of three names should parse");
  let body = &ast.rules[0].block.as_ref().unwrap().body;
  assert_eq!(body.len(), 3);
  assert_eq!(body[0].element.as_ref().unwrap().name, "LabelA");
  assert_eq!(body[1].element.as_ref().unwrap().name, "LabelB");
  assert_eq!(body[2].element.as_ref().unwrap().name, "LabelC");
}

#[test]
fn rejects_element_list_duplicate_name() {
  let src = r#"
    @block Card {
      @element TextA, TextA { color: red; }
    }
  "#;
  let err =
    parse(src).expect_err("duplicate name in @element list should fail");
  assert!(
    err.message.contains("duplicate name 'TextA'"),
    "got: {}",
    err.message
  );
}

#[test]
fn rejects_element_list_trailing_comma() {
  let src = r#"
    @block Card {
      @element TextA, { color: red; }
    }
  "#;
  assert!(
    parse(src).is_err(),
    "trailing comma in @element list should fail"
  );
}

#[test]
fn rejects_element_list_double_comma() {
  let src = r#"
    @block Card {
      @element TextA,, TextB { color: red; }
    }
  "#;
  assert!(
    parse(src).is_err(),
    "double comma in @element list should fail"
  );
}

#[test]
fn rejects_element_list_lowercase_second_name() {
  let src = r#"
    @block Card {
      @element TextA, textB { color: red; }
    }
  "#;
  assert!(
    parse(src).is_err(),
    "lowercase name in @element list should fail with ExpectedPascalCase"
  );
}

#[test]
fn preserves_line_numbers_in_errors_after_comment() {
  // The `@enum` on line 4 is invalid (lowercase name). Line numbers in
  // error reports must still match the *original* source even though a
  // line comment was stripped on line 2.
  let src = "\
@block Card {\n\
  // line-2 comment\n\
  background: red;\n\
}\n\
@enum bad { values: \"x\"; }\n";
  let err = parse(src).expect_err("should fail on lowercase @enum name");
  // The lowercase ident sits on line 5 of the original source.
  assert_eq!(err.line, 5, "error line must match original source");
}

// ---------------------------------------------------------------------------
// @block extends
// ---------------------------------------------------------------------------

#[test]
fn parses_block_without_extends() {
  let src = r#"
    @block Card {
      background: red;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.name, "Card");
  assert!(b.extends.is_none(), "no extends clause");
}

#[test]
fn parses_block_with_extends() {
  let src = r#"
    @block BaseButton {
      @param --is-active boolean;
    }
    @block Button extends BaseButton {
      @param --extra string;
    }
  "#;
  let ast = parse(src).expect("should parse");
  assert_eq!(ast.rules.len(), 2);
  let base = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(base.name, "BaseButton");
  assert!(base.extends.is_none());
  let child = ast.rules[1].block.as_ref().unwrap();
  assert_eq!(child.name, "Button");
  assert_eq!(child.extends.as_deref(), Some("BaseButton"));
  assert_eq!(child.params.len(), 1);
  assert_eq!(child.params[0].name, "--extra");
}

#[test]
fn parses_block_extends_with_body() {
  let src = r#"
    @block Base {}
    @block Child extends Base {
      color: red;
    }
  "#;
  let ast = parse(src).expect("should parse");
  let child = ast.rules[1].block.as_ref().unwrap();
  assert_eq!(child.extends.as_deref(), Some("Base"));
  assert_eq!(child.body.len(), 1);
}

#[test]
fn rejects_block_extends_lowercase_parent() {
  let src = r#"
    @block Child extends base {
      color: red;
    }
  "#;
  assert!(parse(src).is_err(), "lowercase parent name should fail");
}

#[test]
fn rejects_block_extends_missing_parent_name() {
  let src = r#"
    @block Child extends {
      color: red;
    }
  "#;
  assert!(parse(src).is_err(), "missing parent name should fail");
}

// ─── ECSS @import tests ───────────────────────────────────────────────────────

#[test]
fn parses_namespace_import() {
  let src = r#"@import * from "./tokens.ecss";"#;
  let ast = parse(src).expect("should parse namespace import");
  assert_eq!(ast.rules.len(), 1);
  let rule = &ast.rules[0];
  assert_eq!(rule.kind, "import");
  let decl = rule
    .import_decl
    .as_ref()
    .expect("import_decl should be set");
  assert_eq!(decl.kind, "namespace");
  assert_eq!(decl.specifiers.len(), 0);
  assert_eq!(decl.source, "./tokens.ecss");
}

#[test]
fn parses_named_import() {
  let src = r#"@import { Button, Card } from "./components.ecss";"#;
  let ast = parse(src).expect("should parse named import");
  assert_eq!(ast.rules.len(), 1);
  let decl = ast.rules[0].import_decl.as_ref().unwrap();
  assert_eq!(decl.kind, "named");
  assert_eq!(decl.specifiers.len(), 2);
  assert_eq!(decl.specifiers[0].imported, "Button");
  assert_eq!(decl.specifiers[0].local, "Button");
  assert_eq!(decl.specifiers[1].imported, "Card");
  assert_eq!(decl.specifiers[1].local, "Card");
  assert_eq!(decl.source, "./components.ecss");
}

#[test]
fn parses_named_import_with_as() {
  let src =
    r#"@import { Button as Btn, --color as --myColor } from "./tokens.ecss";"#;
  let ast = parse(src).expect("should parse import with as");
  let decl = ast.rules[0].import_decl.as_ref().unwrap();
  assert_eq!(decl.specifiers[0].imported, "Button");
  assert_eq!(decl.specifiers[0].local, "Btn");
  assert_eq!(decl.specifiers[1].imported, "--color");
  assert_eq!(decl.specifiers[1].local, "--myColor");
}

#[test]
fn parses_const_named_import() {
  let src = r#"@import { --primary, --secondary } from "./colors.ecss";"#;
  let ast = parse(src).expect("should parse const import");
  let decl = ast.rules[0].import_decl.as_ref().unwrap();
  assert_eq!(decl.kind, "named");
  assert_eq!(decl.specifiers[0].imported, "--primary");
  assert_eq!(decl.specifiers[0].local, "--primary");
}

#[test]
fn native_css_import_is_not_ecss_import() {
  let src = r#"@import "./reset.css";"#;
  let ast = parse(src).expect("should parse native CSS import");
  assert_eq!(ast.rules.len(), 1);
  // Native @import → CssRawAtRule, not ImportDecl
  assert_eq!(ast.rules[0].kind, "at-rule");
  assert!(ast.rules[0].import_decl.is_none());
  assert!(ast.rules[0].at_rule.is_some());
  assert_eq!(ast.rules[0].at_rule.as_ref().unwrap().name, "import");
}

#[test]
fn native_url_import_is_not_ecss_import() {
  let src = r#"@import url("reset.css");"#;
  let ast = parse(src).expect("should parse native CSS url import");
  assert_eq!(ast.rules[0].kind, "at-rule");
  assert!(ast.rules[0].import_decl.is_none());
}

#[test]
fn rejects_ecss_import_inside_block_body() {
  let src = r#"
    @block Button {
      @import { Foo } from "./foo.ecss";
    }
  "#;
  let err = parse(src).expect_err("@import in body should fail");
  assert!(
    err.message.to_lowercase().contains("import"),
    "got: {}",
    err.message
  );
}

// ---------------------------------------------------------------------------
// doc_comment attachment (JSDoc-style leading comments)
// ---------------------------------------------------------------------------

#[test]
fn attaches_line_doc_to_block() {
  let src = "// Кнопка\n@block Button { color: red; }";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.doc_comment.as_deref(), Some("Кнопка"));
}

#[test]
fn attaches_block_doc_to_block() {
  let src = "/* Кнопка */\n@block Button { color: red; }";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.doc_comment.as_deref(), Some("Кнопка"));
}

#[test]
fn attaches_jsdoc_to_block() {
  let src = "/** Multi\n * line\n * doc\n */\n@block Foo { color: red; }";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.doc_comment.as_deref(), Some("Multi\nline\ndoc"));
}

#[test]
fn attaches_doc_to_enum() {
  let src = "// Variants\n@enum V { values: \"a\", \"b\"; }";
  let ast = parse(src).expect("should parse");
  let e = ast.rules[0].enum_decl.as_ref().unwrap();
  assert_eq!(e.doc_comment.as_deref(), Some("Variants"));
}

#[test]
fn attaches_doc_to_param() {
  let src =
    "@block Foo {\n  // colour variant\n  @param --variant string: \"a\";\n}";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  let p = &b.params[0];
  assert_eq!(p.doc_comment.as_deref(), Some("colour variant"));
}

#[test]
fn blank_line_breaks_doc_link_on_block() {
  let src = "// orphan\n\n@block Foo { color: red; }";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert!(b.doc_comment.is_none());
}

#[test]
fn concatenates_consecutive_line_comments_for_block() {
  let src = "// foo\n// bar\n@block X { color: red; }";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert_eq!(b.doc_comment.as_deref(), Some("foo\nbar"));
}

#[test]
fn doc_does_not_leak_across_declarations() {
  // The doc above Foo attaches to Foo only; Bar should have no doc.
  let src = "// for Foo\n@block Foo {}\n@block Bar {}";
  let ast = parse(src).expect("should parse");
  let foo = ast.rules[0].block.as_ref().unwrap();
  let bar = ast.rules[1].block.as_ref().unwrap();
  assert_eq!(foo.doc_comment.as_deref(), Some("for Foo"));
  assert!(bar.doc_comment.is_none());
}

#[test]
fn comment_inside_string_does_not_become_doc() {
  let src = "@block Foo { content: \"// fake\"; }";
  let ast = parse(src).expect("should parse");
  let b = ast.rules[0].block.as_ref().unwrap();
  assert!(b.doc_comment.is_none());
}

#[test]
fn doc_on_first_param_of_block() {
  let src = "@block Foo {\n  /** doc */\n  @param --x string: \"a\";\n}";
  let ast = parse(src).expect("should parse");
  let p = &ast.rules[0].block.as_ref().unwrap().params[0];
  assert_eq!(p.doc_comment.as_deref(), Some("doc"));
}
