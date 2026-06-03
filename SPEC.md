# ECSS Language Specification

> Document version: 0.2
> Matches the `@ecss/parser` package

ECSS (Extended CSS) is a superset of CSS that extends it with typed
params, enums, consts, conditional compilation, and a block/element
system. ECSS files compile to plain CSS at build time; the language has
no runtime, apart from targeted support for dynamic `@if` branches.

This document describes only the syntax and static semantics of ECSS, as
seen by the parser. The behavior of the transformer (block expansion, CSS
generation, `@const` substitution, class-name sources) is specified
separately.

---

## Contents

1. [General conventions](#1-general-conventions)
2. [Lexical structure](#2-lexical-structure)
3. [File structure](#3-file-structure)
4. [Data types and literals](#4-data-types-and-literals)
5. [Identifiers](#5-identifiers)
6. [Modules and imports](#6-modules-and-imports)
7. [Enums `@enum`](#7-enums-enum)
8. [Consts `@const`](#8-consts-const)
9. [Blocks `@block`](#9-blocks-block)
10. [Params `@param`](#10-params-param)
11. [Elements `@element`](#11-elements-element)
12. [External selectors `@external`](#12-external-selectors-external)
13. [Conditional compilation `@if` / `@elseif` / `@else`](#13-conditional-compilation-if--elseif--else)
14. [Debugging `@debug`](#14-debugging-debug)
15. [CSS declarations](#15-css-declarations)
16. [Qualified rules and nesting](#16-qualified-rules-and-nesting)
17. [Native at-rules](#17-native-at-rules)
18. [Doc comments (JSDoc)](#18-doc-comments-jsdoc)
19. [Grammar (consolidated EBNF)](#19-grammar-consolidated-ebnf)
20. [Error summary](#20-error-summary)

---

## 1. General conventions

### 1.1. Encoding

An ECSS source file is UTF-8 text. Multibyte characters are allowed in
string literals, in enum and block identifiers (only if they are ASCII
letters/digits; see §5), in comments, and in the values of CSS
declarations.

### 1.2. Case

- All ECSS keywords (`@enum`, `@block`, `@const`, `@param`,
  `@element`, `@external`, `@import`, `@if`, `@elseif`, `@else`,
  `@debug`, `extends`, `from`, `as`, `values`, `true`, `false`, `null`)
  are **case-sensitive** and written in lowercase.
- Block, element, and enum names are written in `PascalCase`.
- Param and const names are CSS custom properties that start with the
  `--` prefix and consist of ASCII letters, digits, and hyphens.
- Unit suffixes (`px`, `rem`, `vh`, …) must be in lowercase. Any
  uppercase letter in a suffix is an `InvalidUnitCase` error.

### 1.3. Positions and diagnostics

For every AST node the parser records a position in the source (`Span`):
1-based line number, 1-based start and end columns. Parse errors are
thrown in the format `[line:column] description` and are suitable for
highlighting in an editor.

---

## 2. Lexical structure

### 2.1. Whitespace

Whitespace characters are `' '`, `'\t'`, `'\n'`, `'\r'`. Between tokens
they are ignored (except where they act as separators inside CSS
declaration values and are preserved in the output).

### 2.2. Comments

Two forms are supported:

```ecss
// line comment — up to the end of the line
/* block comment, may span
   several lines */
/** JSDoc style:
 *  supported on @block / @enum / @param.
 */
```

Semantics:

- `//` begins a comment if it is not inside a string, not inside a block
  comment, not inside `url(...)` (unquoted), and not escaped with a
  backslash.
- Block comments do not nest.
- A line break inside a string literal terminates the string (see §4).

Comments do not produce AST nodes; however, leading comments before
`@block`, `@enum`, `@param` declarations are preserved in the
`docComment` field of those declarations (see §18).

### 2.3. String literals

Strings are `"..."` or `'...'`. Backslash escaping is supported: the byte
after `\` is always treated literally. A line break inside a string
literal is not allowed and terminates the (malformed) string.

### 2.4. Numeric literals

Recognized as in CSS:

- `<number>` — `42`, `-3.14`, `1e5`.
- `<dimension>` = `<number>` + lexical suffix (`16px`, `1.5rem`, `90deg`).
- A percentage `<percentage>` (`50%`) is allowed only in the CSS `value`
  context and in literals of type `unit` (see §4.4).

### 2.5. CSS tokens

The syntactic input conforms to the CSS Syntax Level 3 token family
(identifiers, hash, at-keyword, delta tokens, bracketed groups, etc.).
ECSS does not introduce its own tokens — it only interprets existing ones
in new contexts.

---

## 3. File structure

An ECSS file is a sequence of top-level rules:

```ebnf
stylesheet      = top_level_rule* ;
top_level_rule  = import_decl
                | enum_decl
                | block_decl
                | const_decl
                | qualified_rule
                | native_at_rule ;
```

Additional constraints:

- `@param`, `@element`, `@external`, `@debug`, `@if` / `@elseif` / `@else`
  are **forbidden** at the top level and result in errors.
- `@import` (the ECSS form) is allowed only before any `{ ... }` is
  opened, but its order relative to `@enum`/`@block` in the source does
  not matter — when building the AST the parser moves all imports to the
  beginning.

---

## 4. Data types and literals

ECSS operates on a strictly typed system of literals with 6 built-in
types and one user-defined type — the enum. Any of them is allowed as a
`@param` type, a `@const` type, and as a comparison operand in `@if`.

| Type         | Literals                             |
| ------------ | ------------------------------------ |
| `string`     | `"text"`, `'text'`                   |
| `number`     | `42`, `-1.5`                         |
| `unit`       | `16px`, `1.5rem`, `50%`              |
| `boolean`    | `true`, `false`                      |
| `null`       | `null`                               |
| `color`      | `#fff`, `rgb(...)`, `oklch(...)`, …  |
| `<EnumName>` | a string literal from an `@enum` set |

### 4.1. `string`

Strings are enclosed in single or double quotes. The type of a value
obtained from an `@enum` behaves as `string` in comparisons.

### 4.2. `number`

A dimensionless number. Integers and decimal fractions are allowed, as
well as the exponential form `1e5`. A minus sign before a literal is part
of the number (`-3`).

### 4.3. `boolean`

Only two literals: `true` and `false`. There are no other "truthy"
values in the syntax (see §13.4 about implicit truthiness).

### 4.4. `unit`

A literal = number + one of the allowed suffixes. The full list of units
supported by ECSS:

- **Absolute:** `px`, `cm`, `mm`, `q`, `in`, `pt`, `pc`.
- **Font-relative:** `em`, `rem`, `ex`, `rex`, `cap`, `rcap`, `ch`, `rch`,
  `ic`, `ric`, `lh`, `rlh`.
- **Viewport:** `vw`, `vh`, `vmin`, `vmax`, `vi`, `vb`, `svw`, `svh`,
  `lvw`, `lvh`, `dvw`, `dvh`.
- **Container query units:** `cqw`, `cqh`, `cqi`, `cqb`, `cqmin`, `cqmax`.
- **Angles:** `deg`, `grad`, `rad`, `turn`.
- **Time:** `s`, `ms`.
- **Frequency:** `hz`, `khz`.
- **Resolution:** `dpi`, `dpcm`, `dppx`, `x`.
- **Grid:** `fr`.
- **Percentage:** `%`.

Any other suffix is rejected (`UnknownUnit`). Any uppercase letter in a
suffix is rejected (`InvalidUnitCase`).

### 4.5. `null`

The only literal is `null`. It is treated as the "absence of a value". In
comparisons it equals only itself.

### 4.6. `color`

A color literal in one of two forms:

- **Hex:** `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` (case-insensitive).
  Values with alpha `ff` are normalized to the 6-digit form. All hex
  values are lowercased in their canonical representation.
- **Color function:** one of `rgb`, `rgba`, `hsl`, `hsla`, `hwb`,
  `lab`, `lch`, `oklab`, `oklch`, `color`, `color-mix`. The contents of
  the parentheses are passed through as raw text (formal-argument
  validation is not performed at the parsing level).

> **Note.** Named CSS colors (`red`, `blue`, …) are **not** ECSS
> literals — at the `@param` / `@const` / `@if` level they are rejected.
> Inside raw CSS declaration values they are allowed.

### 4.7. User-defined types — enums

The name of an `@enum` (for example, `Theme`) serves as a param or const
type. A value of such a type is a string literal belonging to the
`values: …` set of the corresponding `@enum` (taking inheritance via
`extends` into account).

---

## 5. Identifiers

ECSS uses two classes of identifiers:

### 5.1. PascalCase identifiers

The names of `@enum`, `@block`, `@element`, `@external` target blocks,
and `extends` parent names. Rules:

- Must start with an uppercase ASCII letter `A`–`Z`.
- Only ASCII letters and digits are allowed.
- Underscores and hyphens are forbidden.

A violation → an `ExpectedPascalCase(<name>)` error.

### 5.2. CSS custom-property names

The names of `@param`, `@const`, and the variables referenced in
conditions and values are CSS custom properties. Rules:

- The `--` prefix is mandatory.
- The body is `[A-Za-z_-]` and decimal digits.
- Case is preserved as is.

The `--` prefix is written with no space before the variable name in all
positions (`--my-name`, `--variant`).

---

## 6. Modules and imports

ECSS supports its own import syntax, more expressive than the native CSS
`@import url(...)`. Both forms are separate rules.

### 6.1. Named import

```ecss
@import { Foo, Bar as Baz } from './tokens.ecss';
@import { --my-color, --bg as --page-bg } from './theme.ecss';
```

- A name in curly braces is either a PascalCase identifier (a block/enum
  import) or `--name` (a const import).
- The `as` construct renames the local binding. By default the name
  matches the imported one.
- Duplicating local bindings within a single `@import` is forbidden
  (`Duplicate import binding ...`).
- A trailing comma is allowed.
- An empty list (`@import {} from ...`) is an error.

### 6.2. Namespace import

```ecss
@import * from './tokens.ecss';
```

Imports all exported entities from a file. The exact semantics of
"exportability" is defined by the transformer — the parser merely records
the fact `kind: "namespace"`.

### 6.3. Constraints

- An ECSS-form `@import` is allowed only at the top level; inside a rule
  body it is an `ImportInBody` error.
- The source (`'./...'`) is a mandatory single- or double-quoted string
  literal.
- The parser does not interpret the path and does not perform I/O — that
  is the transformer's job.

### 6.4. Native CSS `@import`

The native form (`@import "...";` or `@import url(...);`) is recognized
as a standard at-rule (see §17) and passes through the AST without
transformations.

---

## 7. Enums `@enum`

An enum declaration:

```ecss
@enum Theme {
  values: "light", "dark";
}
```

With inheritance:

```ecss
@enum BaseSize {
  values: "sm", "md", "lg";
}

@enum ButtonSize extends BaseSize {
  values: "xl";
}
```

Rules:

- The name is PascalCase.
- The body contains **exactly one** `values: <strings>;` section.
- Values are string literals (`"..."` or `'...'`). Using identifiers
  (`light`, `dark`) is an `ExpectedQuotedString` error.
- Commas between values are allowed, as is a trailing comma.
- `extends ParentName` is optional; if present, the parent must be
  PascalCase. The semantics of inheritance (merging sets, overriding) is
  defined by the transformer.
- A JSDoc comment may precede an `@enum` (see §18).

---

## 8. Consts `@const`

Syntax:

```ecss
@const --gap unit: 4px;
@const --label string: "Hello";
@const --primary color: #4a90e2;
@const --enabled boolean: true;
@const --variant Theme: "dark";
```

Rules:

- The name starts with `--`.
- The type is mandatory and comes immediately after the name (`string`,
  `number`, `unit`, `boolean`, `null`, `color`, or an `@enum` name).
- After the colon comes a literal of the corresponding type.
- The declaration ends with a semicolon `;`. A `{ … }` block after
  `@const` is forbidden (`@const must end with ';', not a block`).

`@const` is allowed:

- At the top level of a file.
- Inside the body of `@block`, `@element`, `@external`, an `@if` branch,
  a qualified rule.

The scope and substitution of `@const` are handled by the transformer.

---

## 9. Blocks `@block`

A block is the primary unit of composition in ECSS:

```ecss
@block Card {
  @param --is-active boolean: false;
  @param --theme Theme: "light";

  background: white;
  border-radius: 8px;

  &:hover {
    box-shadow: 0 0 0 2px var(--ring);
  }

  @element Title {
    font-weight: 700;
  }

  @if (--is-active) {
    border-color: var(--accent);
  }
}
```

Rules:

- The block name is PascalCase.
- An optional `extends ParentBlockName` (also PascalCase) enables
  inheritance. The parent must be declared in the same file or imported.
- The body starts with a **sequence** of `@param` declarations (see §10).
  They must come at the very beginning of the body; a `@param` placed
  after any other element is a `ParamAfterBody` error.
- After the params comes the main body — a sequence of `BlockItem`
  elements (see §9.1).

### 9.1. Block body elements

```
BlockItem =
    declaration              // CSS declaration: prop: value;
  | qualified_rule           // selector { ... }
  | if_chain                 // @if/@elseif/@else
  | const_decl               // @const --x ...
  | element_decl             // @element Name { ... }
  | external_decl            // @external Block, Block.Element { ... }
  | debug_stmt               // @debug ...;
  | native_at_rule           // @media, @supports, @container, ...
```

A `@param` after the first non-`@param` element is forbidden in any
branch (including `@if`, `@element`, `@external`, and ordinary
selectors).

---

## 10. Params `@param`

```ecss
@param --is-active boolean: true;
@param --theme    Theme: "light";
@param --size     number: 16;
@param --radius   unit: 6px;
@param --label?   string;
@param --tag?     string: "div";
```

Rules:

- They come only at the beginning of a `@block` body (see §9).
- The name starts with `--`.
- An optional `?` sign immediately after the name marks the param as
  optional.
- The type is mandatory. Allowed values:
  - primitives: `string`, `number`, `unit`, `boolean`, `null`, `color`;
  - an enum name — a PascalCase identifier (treated as
    `paramType: "enum"`, with the `enumName` field holding the name).
- After the colon comes a literal of the corresponding type.
- Ends with a semicolon `;`. A `{ … }` block is forbidden.
- Inside `@element` and `@external` a `@param` declaration is forbidden
  (`ParamInsideElement`, `ParamInsideExternal`).

A JSDoc comment before a `@param` is preserved in the `docComment` field.

---

## 11. Elements `@element`

```ecss
@block Button {
  @element Text { color: var(--fg); }
  @element Icon { display: inline-flex; }
}
```

Rules:

- The element name is PascalCase, unique within the block.
- A comma-separated **list** of names is allowed (without a trailing
  comma), in which case the body applies to each name separately:
  `@element Text, Caption { … }` is syntactic sugar that expands in the
  AST into N nodes with an identical body. Duplicating names in the list
  is an error.
- The body is `BlockItem*` (see §9.1) **with two restrictions**:
  - `@param` is forbidden;
  - a nested `@element` is forbidden.
- An `@element` at the top level of a file (`@element ... { ... }`
  without an enclosing `@block`) is an `ElementOutsideBlock` error.
- An `@element` may be placed in an arbitrary qualified rule
  (`&:hover`, a selector), inside `@if`, inside `@external`.

---

## 12. External selectors `@external`

`@external` applies styles to the specified external block (or its
element) while staying in the context of the current block:

```ecss
@block Sidebar {
  @external Button {
    margin-bottom: 8px;
  }

  @external Card.Title, Card.Caption {
    color: var(--fg-muted);
  }

  &:hover {
    @external Button { opacity: 0.8; }
  }
}
```

Target syntax:

- `BlockName` — all instances of the block.
- `BlockName.ElementName` — a specific element of the block.

Rules:

- Allowed only inside a `@block` (or nested inside `@if`, in a qualified
  rule, in another `@external`).
- At the top level it is an `ExternalOutsideBlock` error.
- The target list is comma-separated. A trailing comma is forbidden.
  Duplicate targets are forbidden (`@external: duplicate target`).
- At least one target is mandatory.
- Inside an `@external` body a `@param` is forbidden. `@element` and
  nested `@external` are allowed.

---

## 13. Conditional compilation `@if` / `@elseif` / `@else`

```ecss
@block Button {
  @param --variant Theme: "light";
  @param --disabled boolean: false;

  @if (--disabled) {
    opacity: 0.4;
    cursor: not-allowed;
  } @elseif (--variant == "dark") {
    background: black;
  } @else {
    background: white;
  }
}
```

### 13.1. Chain structure

- `@if (<condition>) { … }` — the mandatory branch.
- `@elseif (<condition>) { … }` — zero or more.
- `@else { … }` — an optional final branch.

An `@elseif` after `@else` is an error. A duplicate `@else` is an error.
An `@elseif`/`@else` without a preceding `@if` is an `UnexpectedElse`
error.

### 13.2. Context

An `@if` chain is allowed everywhere a `BlockItem` is allowed: in a block
body, in `@element`, in `@external`, in a qualified rule, in nested
`@if`. The body of each branch is `BlockItem*` with the same restrictions
of the inherited context.

### 13.3. Condition grammar

```ebnf
expression   = or_expr ;
or_expr      = and_expr ( "||" and_expr )* ;
and_expr     = unary    ( "&&" unary    )* ;
unary        = "!" unary | compare ;
compare      = "(" expression ")"
             | operand ( ( "==" | "!=" ) operand )? ;
operand      = literal | "--" ident ;
literal      = quoted_string
             | <number>
             | <dimension>
             | hex_color
             | color_function "(" raw ")"
             | "true" | "false" | "null" ;
```

### 13.4. Semantics

- The comparisons `==` / `!=` are defined for compatible types:
  - `string` ↔ `string` (including `@enum` values),
  - `number` ↔ `number`,
  - `unit` ↔ `unit` (equality by number and suffix),
  - `boolean` ↔ `boolean`,
  - `null` ↔ `null`,
  - `color` ↔ `color` (by canonical form).
- `&&` and `||` correspond to logical AND/OR. Associativity is
  left-to-right. Precedence: `!` > `&&` > `||`.
- A bare operand (without a comparison operator) is a **JS-style
  truthiness check**:
  - A bare variable `--name` → presence/"truthiness" at runtime (or
    static folding if the variable is a `@const`).
  - A bare literal → a static boolean value computed by the transformer.
- Parentheses are used for grouping.

Example of nested conditions:

```ecss
@if ((--a == "x" || --a == "y") && !--disabled) { … }
```

---

## 14. Debugging `@debug`

```ecss
@block Card {
  @param --variant string: "primary";

  @debug "rendering card", --variant, 16px, true, null;
}
```

Rules:

- Allowed only in a `@block` body or in any nested branch (`@if`,
  `@element`, `@external`, a selector). At the top level it is a
  `DebugAtTopLevel` error.
- Arguments are typed literals or variable references (`--name`).
- At least one argument. An empty `@debug;` is an `EmptyDebugArgs` error.
- Ends with a semicolon `;`. A `{ … }` block is forbidden.
- The runtime behavior is described by the transformer (typically, when
  the debug flag is enabled, a `console.log` is emitted with the passed
  arguments).

---

## 15. CSS declarations

Inside the body of a block, an element, an external selector, a qualified
rule, and `@if` branches, ordinary CSS declarations may appear:

```ecss
property-name: value;
property-name: value !important;
```

Specifics:

- The value is tokenized into a `valueTokens` array. ECSS variables
  (`--name`, without a `var()` wrapper) become a token of type
  `ecss-var`; everything else (including native `var(--x)`) is preserved
  as raw text in tokens of type `raw`.
- The `!important` literal is recognized in any case at the end of the
  value (with or without a space) and is lifted into the
  `important: true` flag.
- The property prefix is not validated; `-webkit-…`, `--custom`,
  `unicode-range`, etc. pass through as is.

Example:

```ecss
@block Foo {
  @param --gap unit: 8px;
  padding: --gap 12px;          // [ecss-var "--gap"][raw " 12px"]
  background: var(--external);  // [raw "var(--external)"]
  color: red !important;        // important = true
}
```

---

## 16. Qualified rules and nesting

ECSS supports **CSS Nesting** in full (as in modern CSS). The selector is
preserved as a raw string and passed to the output without
interpretation:

```ecss
@block Card {
  &:hover { … }
  & .badge { … }
  > * + * { … }
  [data-state="open"] { … }
}
```

Rules:

- The body of a qualified rule is `BlockItem*` with the usual
  restrictions (no `@param`).
- The selector may contain any CSS tokens, including functions
  (`:is(...)`, `:has(...)`), bracketed groups, strings, and numbers.
- At the top level of a file a qualified rule is also allowed (but
  styles are usually encapsulated in a `@block`).

---

## 17. Native at-rules

ECSS strictly restricts the set of at-rules. Any name `@xxx` that is not
an ECSS construct and is not in the list below is an `UnknownAtRule`
error.

### 17.1. Top level only

- `@charset`
- `@import` (the native form; ECSS imports are a separate case, see §6)
- `@namespace`

### 17.2. Can be nested

- `@media`
- `@supports`
- `@container`
- `@layer`
- `@scope`
- `@starting-style`
- `@page`
- `@font-face`
- `@keyframes`
- `@counter-style`
- `@font-feature-values`
- `@font-palette-values`
- `@property`
- `@view-transition`
- `@position-try`

### 17.3. Vendor prefixes

`@-webkit-...`, `@-moz-...`, `@-ms-...`, etc. are **not supported** by the
parser and result in an error. Cross-browser tricks must be expressed
through standard constructs or generated by an external PostCSS stage.

### 17.4. ECSS-specific

A consolidated list of ECSS at-rules:

- Top level: `@import`, `@enum`, `@block`, `@const`.
- Rule bodies: `@if`, `@elseif`, `@else`, `@const`, `@debug`, `@param`,
  `@element`, `@external`.

---

## 18. Doc comments (JSDoc)

The parser associates leading comments with three kinds of declarations:

- `@block`,
- `@enum`,
- `@param`.

Association occurs if the sequence of comments is contiguous:

- There are no empty lines between the end of the comment and the start
  of the declaration (only whitespace and at most one line break are
  allowed between them).
- A chain of several consecutive comments (`//` + `//`, `/* */` + `//`,
  etc.) is also attached, if there is at most one empty line between
  adjacent comments.

The comment text is normalized:

- The markers `//`, `/*`, `*/` are removed.
- In block comments, the leading `*` of each line is removed along with
  up to one space after it (as in JSDoc).
- Outer empty lines are trimmed.

Example:

```ecss
/**
 * The site button.
 * The dark theme is activated automatically.
 */
@block Button {
  /** Enables the hover animation. */
  @param --animated boolean: true;
}
```

In the AST `BlockDecl.docComment === "The site button.\nThe dark theme is
activated automatically."`, `ParamDecl.docComment === "Enables the hover
animation."`.

---

## 19. Grammar (consolidated EBNF)

Terminals are written in single quotes. Regular CSS Syntax elements
(`<ident>`, `<number>`, `<dimension>`, `<string>`, `<hash>`) are given in
angle brackets without expansion.

```ebnf
stylesheet        = top_level* ;

top_level         = import_decl
                  | enum_decl
                  | block_decl
                  | const_decl
                  | qualified_rule
                  | native_at_rule ;

(* === Imports ===================================================== *)

import_decl       = '@import' import_body ';' ;
import_body       = '{' specifier_list '}' 'from' <string>
                  | '*' 'from' <string> ;
specifier_list    = specifier ( ',' specifier )* ','? ;
specifier         = import_name ( 'as' import_name )? ;
import_name       = pascal_ident | custom_property_name ;

(* === Enum ======================================================== *)

enum_decl         = jsdoc? '@enum' pascal_ident extends_clause?
                    '{' 'values' ':' enum_values ';'? '}' ;
extends_clause    = 'extends' pascal_ident ;
enum_values       = <string> ( ','? <string> )* ;

(* === Const ======================================================= *)

const_decl        = '@const' custom_property_name type_annotation
                    ':' literal ';' ;

(* === Block ======================================================= *)

block_decl        = jsdoc? '@block' pascal_ident extends_clause?
                    '{' param_decl* block_item* '}' ;

param_decl        = jsdoc? '@param' custom_property_name '?'?
                    type_annotation ( ':' literal )? ';' ;

block_item        = declaration
                  | qualified_rule
                  | if_chain
                  | const_decl
                  | element_decl
                  | external_decl
                  | debug_stmt
                  | native_at_rule ;

(* === Element / External ========================================= *)

element_decl      = '@element' pascal_ident ( ',' pascal_ident )*
                    '{' element_body '}' ;
element_body      = element_item* ;
element_item      = block_item
                  /* except element_decl and param_decl */ ;

external_decl     = '@external' external_target
                    ( ',' external_target )*
                    '{' external_body '}' ;
external_target   = pascal_ident ( '.' pascal_ident )? ;
external_body     = external_item* ;
external_item     = block_item
                  /* except param_decl */ ;

(* === Conditional ================================================ *)

if_chain          = if_clause elseif_clause* else_clause? ;
if_clause         = '@if' '(' condition ')' '{' block_item* '}' ;
elseif_clause     = '@elseif' '(' condition ')' '{' block_item* '}' ;
else_clause       = '@else' '{' block_item* '}' ;

condition         = or_expr ;
or_expr           = and_expr ( '||' and_expr )* ;
and_expr          = unary    ( '&&' unary    )* ;
unary             = '!' unary | compare ;
compare           = '(' condition ')'
                  | operand ( ( '==' | '!=' ) operand )? ;
operand           = literal | custom_property_name ;

(* === Debug ====================================================== *)

debug_stmt        = '@debug' debug_arg ( ','? debug_arg )* ';' ;
debug_arg         = literal | custom_property_name ;

(* === CSS ======================================================== *)

declaration       = <ident> ':' value_tokens ( '!important' )? ';' ;
value_tokens      = ( ecss_var | raw_token )+ ;
ecss_var          = custom_property_name ;
raw_token         = /* any CSS tokens except a bare ECSS variable */ ;

qualified_rule    = selector_text '{' block_item* '}' ;
selector_text     = /* CSS selector as a raw string */ ;

native_at_rule    = '@' <ident> at_prelude ( '{' raw_block '}' | ';' ) ;

(* === Lexicals =================================================== *)

type_annotation   = primitive_type | pascal_ident ;
primitive_type    = 'string' | 'number' | 'unit'
                  | 'boolean' | 'null' | 'color' ;

literal           = <string>
                  | <number>
                  | <dimension>      (* unit literal *)
                  | hex_color
                  | color_function
                  | 'true' | 'false' | 'null' ;

hex_color         = <hash>           (* 3, 4, 6 or 8 hex characters *) ;
color_function    = color_fn_name '(' raw ')' ;
color_fn_name     = 'rgb' | 'rgba' | 'hsl' | 'hsla' | 'hwb'
                  | 'lab' | 'lch' | 'oklab' | 'oklch'
                  | 'color' | 'color-mix' ;

pascal_ident      = /^[A-Z][A-Za-z0-9]*$/ ;
custom_property_name
                  = '--' /[A-Za-z0-9_-]+/ ;
```

---

## 20. Error summary

All errors are thrown with a `[line:column]` position. The code names
below are variants of `EcssError` in the parser; when reading a message,
look at the text rather than the code.

| Code                   | When it occurs                                                            |
| ---------------------- | ------------------------------------------------------------------------- |
| `ExpectedPascalCase`   | The name of `@enum` / `@block` / `@element` / `extends` is not PascalCase |
| `ExpectedQuotedString` | An `@enum` value is not a string literal                                  |
| `ExpectedValues`       | No `values:` section found in an `@enum` body                             |
| `UnknownType`          | Unknown type in `@param` / `@const`                                       |
| `UnknownUnit`          | Unknown unit suffix                                                       |
| `InvalidUnitCase`      | A unit suffix contains uppercase letters                                  |
| `InvalidHexColor`      | A hex literal of length other than 3, 4, 6, or 8                          |
| `UnknownColorFunction` | A color function not in the whitelist                                     |
| `InvalidLiteral`       | An identifier where a literal is expected                                 |
| `ParamAfterBody`       | A `@param` after the first non-`@param` element                           |
| `ParamInsideElement`   | A `@param` inside `@element`                                              |
| `ParamInsideExternal`  | A `@param` inside `@external`                                             |
| `ElementOutsideBlock`  | An `@element` at the top level                                            |
| `ElementInsideElement` | An `@element` inside `@element`                                           |
| `ExternalOutsideBlock` | An `@external` at the top level                                           |
| `DebugAtTopLevel`      | A `@debug` outside a `@block`                                             |
| `EmptyDebugArgs`       | A `@debug` without arguments                                              |
| `UnexpectedElse`       | An `@else` / `@elseif` without a preceding `@if`                          |
| `InvalidCondition`     | A syntactically invalid condition in `@if`                                |
| `ImportInBody`         | An ECSS-form `@import` inside a rule body                                 |
| `UnknownAtRule`        | An unknown or vendor-prefixed at-rule                                     |
| `Custom("...")`        | Other specific errors (`@const` with a block, duplicates in lists, etc.)  |

---

## Appendix A. Full example

```ecss
// Imports
@import { Theme, BaseSize } from './tokens.ecss';
@import * from './reset.ecss';

// Enums
/**
 * Theme schemes supported by the application.
 */
@enum AppTheme extends Theme {
  values: "system";
}

// Global consts
@const --gutter unit: 16px;
@const --primary color: #4a90e2;

// A block with params and elements
/** A basic button. */
@block Button {
  /** Visual theme. */
  @param --theme AppTheme: "light";
  /** Disabled state. */
  @param --disabled boolean: false;
  /** Size; optional. */
  @param --size? BaseSize;

  display: inline-flex;
  gap: calc(--gutter / 2);
  padding: 8px 12px;
  border-radius: 6px;

  @if (--disabled) {
    opacity: 0.4;
    cursor: not-allowed;
  } @elseif (--theme == "dark") {
    background: #111;
    color: #fafafa;
  } @else {
    background: var(--primary);
    color: white;
  }

  &:hover {
    transform: translateY(-1px);

    @element Icon {
      transform: rotate(2deg);
    }
  }

  @element Icon {
    width: 1em;
    height: 1em;
  }
}

// Extending an existing block
@block PrimaryButton extends Button {
  @param --pulse boolean: false;

  @if (--pulse) {
    animation: pulse 1.6s infinite;
  }

  @external Button.Icon {
    color: currentColor;
  }
}

@keyframes pulse {
  0%   { transform: scale(1); }
  50%  { transform: scale(1.04); }
  100% { transform: scale(1); }
}
```
