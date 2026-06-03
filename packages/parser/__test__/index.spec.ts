/**
 * Integration tests for the ECSS parser.
 *
 * NOTE: These tests import the compiled native addon. Run `npm run build:debug`
 * before running the test suite.
 *
 * Until the addon is built, we use a JS mock that exercises the same
 * contract, so the test file itself is verified for type-correctness.
 */

import { describe, it, expect } from 'vitest';

// ---------------------------------------------------------------------------
// Types mirroring the generated index.d.ts (kept in sync manually until
// napi build is run and index.d.ts is generated).
// ---------------------------------------------------------------------------

interface Span {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

interface LiteralValue {
  kind: 'string' | 'number' | 'unit' | 'boolean' | 'null';
  string?: string;
  number?: number;
  unitSuffix?: string;
  boolean?: boolean;
}

interface ParamDecl {
  name: string;
  paramType: 'string' | 'number' | 'unit' | 'boolean' | 'null' | 'enum';
  enumName?: string;
  optional: boolean;
  defaultValue?: LiteralValue;
  span: Span;
}

interface ConstDecl {
  name: string;
  valueType: 'string' | 'number' | 'unit' | 'boolean' | 'null' | 'enum';
  enumName?: string;
  value: LiteralValue;
  span: Span;
}

interface DeclValueToken {
  kind: 'ecss-var' | 'raw';
  name?: string;
  text?: string;
}

interface CssDeclaration {
  property: string;
  valueTokens: DeclValueToken[];
  important: boolean;
  span: Span;
}

interface CssQualifiedRule {
  selector: string;
  body: BlockItem[];
  span: Span;
}

interface CssRawAtRule {
  name: string;
  prelude: string;
  block: string | null;
  span: Span;
}

interface IfClause {
  condition: unknown;
  body: BlockItem[];
  span: Span;
}

interface IfChain {
  ifClause: IfClause;
  elseIfClauses: IfClause[];
  elseBody?: BlockItem[];
  span: Span;
}

interface DebugArg {
  kind: 'literal' | 'var';
  literal?: LiteralValue;
  varName?: string;
  span: Span;
}

interface DebugStmt {
  args: DebugArg[];
  span: Span;
}

interface ElementDecl {
  name: string;
  body: BlockItem[];
  span: Span;
}

interface ExternalTarget {
  blockName: string;
  elementName?: string;
  span: Span;
}

interface ExternalDecl {
  targets: ExternalTarget[];
  body: BlockItem[];
  span: Span;
}

interface BlockItem {
  kind:
    | 'declaration'
    | 'qualified-rule'
    | 'if-chain'
    | 'at-rule'
    | 'const'
    | 'debug'
    | 'element'
    | 'external';
  declaration?: CssDeclaration;
  qualifiedRule?: CssQualifiedRule;
  ifChain?: IfChain;
  atRule?: CssRawAtRule;
  constDecl?: ConstDecl;
  debug?: DebugStmt;
  element?: ElementDecl;
  external?: ExternalDecl;
}

interface BlockDecl {
  name: string;
  extends?: string;
  params: ParamDecl[];
  body: BlockItem[];
  span: Span;
}

interface EnumDecl {
  name: string;
  extends?: string;
  values: string[];
  span: Span;
}

interface EcssRule {
  kind: 'block' | 'enum' | 'const' | 'qualified-rule' | 'at-rule';
  block?: BlockDecl;
  enumDecl?: EnumDecl;
  constDecl?: ConstDecl;
  qualifiedRule?: CssQualifiedRule;
  atRule?: CssRawAtRule;
}

interface EcssStylesheet {
  rules: EcssRule[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function expectEnum(rule: EcssRule): EnumDecl {
  expect(rule.kind).toBe('enum');
  return rule.enumDecl!;
}

function expectBlock(rule: EcssRule): BlockDecl {
  expect(rule.kind).toBe('block');
  return rule.block!;
}

function expectConst(rule: EcssRule): ConstDecl {
  expect(rule.kind).toBe('const');
  return rule.constDecl!;
}

function expectIfChain(item: BlockItem): IfChain {
  expect(item.kind).toBe('if-chain');
  return item.ifChain!;
}

function expectDeclaration(item: BlockItem): CssDeclaration {
  expect(item.kind).toBe('declaration');
  return item.declaration!;
}

// ---------------------------------------------------------------------------
// Parser import — lazy so tests still collect when native addon isn't built.
// ---------------------------------------------------------------------------

async function loadParser(): Promise<(src: string) => EcssStylesheet> {
  try {
    const mod = await import('../dist/index.js');
    return mod.parseEcss as unknown as (src: string) => EcssStylesheet;
  } catch {
    throw new Error(
      'Native addon not found. Run `npm run build:debug` before the test suite.',
    );
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('@enum', () => {
  it('parses basic enum with quoted values', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @enum Theme {
        values: "light", "dark";
      }
    `);
    expect(ast.rules).toHaveLength(1);
    const enumDecl = expectEnum(ast.rules[0]);
    expect(enumDecl.name).toBe('Theme');
    expect(enumDecl.values).toEqual(['light', 'dark']);
  });

  it('rejects unquoted enum values', async () => {
    const parse = await loadParser();
    expect(() => parse(`@enum Theme { values: light, dark; }`)).toThrow();
  });

  it('rejects lowercase enum names', async () => {
    const parse = await loadParser();
    expect(() => parse(`@enum theme { values: "x"; }`)).toThrow();
  });

  it('parses enum with extends clause', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @enum A { values: "one", "two"; }
      @enum B extends A { values: "three", "four"; }
    `);
    expect(ast.rules).toHaveLength(2);
    const enumA = expectEnum(ast.rules[0]);
    expect(enumA.extends).toBeUndefined();
    const enumB = expectEnum(ast.rules[1]);
    expect(enumB.extends).toBe('A');
    expect(enumB.values).toEqual(['three', 'four']);
  });

  it('rejects extends with non-PascalCase parent name', async () => {
    const parse = await loadParser();
    expect(() => parse(`@enum B extends parent { values: "x"; }`)).toThrow();
  });
});

describe('@block + @param', () => {
  it('parses a block without params', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        background: red;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.name).toBe('Card');
    expect(blk.params).toHaveLength(0);
    const decl = expectDeclaration(blk.body[0]);
    expect(decl.property).toBe('background');
    expect(decl.valueTokens).toHaveLength(1);
    expect(decl.valueTokens[0].kind).toBe('raw');
    expect(decl.valueTokens[0].text).toBe('red');
  });

  it('parses typed params with defaults and optional flag', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --is-active boolean: true;
        @param --theme Theme: "light";
        @param --size number: 16;
        @param --radius unit: 6px;
        @param --label? string;
        background: white;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.params).toHaveLength(5);
    expect(blk.params[0].paramType).toBe('boolean');
    expect(blk.params[0].defaultValue?.boolean).toBe(true);
    expect(blk.params[1].paramType).toBe('enum');
    expect(blk.params[1].enumName).toBe('Theme');
    expect(blk.params[1].defaultValue?.string).toBe('light');
    expect(blk.params[2].paramType).toBe('number');
    expect(blk.params[2].defaultValue?.number).toBe(16);
    expect(blk.params[3].paramType).toBe('unit');
    expect(blk.params[3].defaultValue?.number).toBe(6);
    expect(blk.params[3].defaultValue?.unitSuffix).toBe('px');
    expect(blk.params[4].optional).toBe(true);
    expect(blk.params[4].defaultValue).toBeUndefined();
  });

  it('rejects @param after body', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`@block Card { background: red; @param --x string: "a"; }`),
    ).toThrow();
  });
});

describe('@const', () => {
  it('parses @const at the top level', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @const --gap unit: 4px;
      @const --label string: "Hello";
    `);
    expect(ast.rules).toHaveLength(2);
    const c0 = expectConst(ast.rules[0]);
    expect(c0.name).toBe('--gap');
    expect(c0.valueType).toBe('unit');
    expect(c0.value.number).toBe(4);
    expect(c0.value.unitSuffix).toBe('px');

    const c1 = expectConst(ast.rules[1]);
    expect(c1.value.string).toBe('Hello');
  });

  it('parses @const inside a block', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @const --bg string: "red";
        background: --bg;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.body[0].kind).toBe('const');
    expect(blk.body[0].constDecl?.name).toBe('--bg');
  });
});

describe('declaration values', () => {
  it('tokenises --var refs separately from raw text', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --gap unit: 4px;
        padding: --gap 10px;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    const decl = expectDeclaration(blk.body[0]);
    expect(decl.valueTokens.length).toBeGreaterThanOrEqual(2);
    expect(decl.valueTokens[0].kind).toBe('ecss-var');
    expect(decl.valueTokens[0].name).toBe('--gap');
    const lastRaw = decl.valueTokens[decl.valueTokens.length - 1];
    expect(lastRaw.kind).toBe('raw');
    expect(lastRaw.text).toContain('10px');
  });

  it('passes native var(--x) through as raw', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card { border: 1px solid var(--external); }
    `);
    const decl = expectDeclaration(expectBlock(ast.rules[0]).body[0]);
    const txt = decl.valueTokens.map((tok) => tok.text ?? '').join('');
    expect(txt).toContain('var(--external)');
  });
});

describe('@if / @elseif / @else', () => {
  it('parses bare var condition', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --is-active boolean: false;
        @if (--is-active) { color: red; }
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    const chain = expectIfChain(blk.body[0]);
    const cond = chain.ifClause.condition as Record<string, unknown>;
    expect(cond.kind).toBe('var');
    expect(cond.var).toBe('--is-active');
  });

  it('parses negation with !', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --is-active boolean: false;
        @if (!--is-active) { color: red; }
      }
    `);
    const chain = expectIfChain(expectBlock(ast.rules[0]).body[0]);
    const cond = chain.ifClause.condition as Record<string, unknown>;
    expect(cond.kind).toBe('not');
    expect((cond.expr as Record<string, unknown>).kind).toBe('var');
  });

  it('parses comparison with literal', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @enum Theme { values: "dark"; }
      @block Card {
        @param --theme Theme: "dark";
        @if (--theme == "dark") { color: black; }
      }
    `);
    const chain = expectIfChain(expectBlock(ast.rules[1]).body[0]);
    const cond = chain.ifClause.condition as Record<string, unknown>;
    expect(cond.kind).toBe('comparison');
    const left = cond.left as Record<string, unknown>;
    expect(left.kind).toBe('var');
    expect(left.var).toBe('--theme');
    const right = cond.right as Record<string, unknown>;
    expect(right.kind).toBe('literal');
    expect((right.value as Record<string, unknown>).kind).toBe('string');
  });

  it('parses comparison with another --var', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --a string: "x";
        @param --b string: "x";
        @if (--a == --b) { color: red; }
      }
    `);
    const chain = expectIfChain(expectBlock(ast.rules[0]).body[0]);
    const cond = chain.ifClause.condition as Record<string, unknown>;
    const right = cond.right as Record<string, unknown>;
    expect(right.kind).toBe('var');
    expect(right.var).toBe('--b');
  });

  it('parses elseif/else chain', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @enum Theme { values: "light", "dark", "auto"; }
      @block Card {
        @param --theme Theme: "light";
        @if (--theme == "light") { background: white; }
        @elseif (--theme == "dark") { background: black; }
        @else { background: gray; }
      }
    `);
    const chain = expectIfChain(expectBlock(ast.rules[1]).body[0]);
    expect(chain.elseIfClauses).toHaveLength(1);
    expect(chain.elseBody).toBeDefined();
  });
});

describe('error handling', () => {
  it('throws on missing @enum name', async () => {
    const parse = await loadParser();
    expect(() => parse(`@enum { values: "a"; }`)).toThrow();
  });
});

describe('@debug', () => {
  it('parses literal arguments', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @debug 1, "x", 2px, true, null;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    const item = blk.body[0];
    expect(item.kind).toBe('debug');
    const dbg = item.debug!;
    expect(dbg.args).toHaveLength(5);
    expect(dbg.args[0].kind).toBe('literal');
    expect(dbg.args[0].literal?.kind).toBe('number');
    expect(dbg.args[0].literal?.number).toBe(1);
    expect(dbg.args[1].literal?.string).toBe('x');
    expect(dbg.args[2].literal?.kind).toBe('unit');
    expect(dbg.args[2].literal?.unitSuffix).toBe('px');
    expect(dbg.args[3].literal?.boolean).toBe(true);
    expect(dbg.args[4].literal?.kind).toBe('null');
  });

  it('parses variable references', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --variant string: "primary";
        @debug --variant, "label";
      }
    `);
    const dbg = expectBlock(ast.rules[0]).body[0].debug!;
    expect(dbg.args[0].kind).toBe('var');
    expect(dbg.args[0].varName).toBe('--variant');
    expect(dbg.args[1].kind).toBe('literal');
  });

  it('parses @debug inside an @if branch', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        @param --is-active boolean: false;
        @if (--is-active) {
          @debug "active", --is-active;
        }
      }
    `);
    const chain = expectIfChain(expectBlock(ast.rules[0]).body[0]);
    expect(chain.ifClause.body[0].kind).toBe('debug');
  });

  it('rejects @debug at top level', async () => {
    const parse = await loadParser();
    expect(() => parse(`@debug "hi";`)).toThrow();
  });

  it('rejects @debug with empty arguments', async () => {
    const parse = await loadParser();
    expect(() => parse(`@block Card { @debug; }`)).toThrow();
  });
});

describe('line comments (`//`)', () => {
  it('strips trailing line comments after declarations', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        background: red; // brand colour
        color: blue;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.body).toHaveLength(2);
    expect(expectDeclaration(blk.body[0]).property).toBe('background');
    expect(expectDeclaration(blk.body[1]).property).toBe('color');
  });

  it('strips standalone line comments at the top level', async () => {
    const parse = await loadParser();
    const ast = parse(`
      // top-level note
      @block Card {
        // inside note
        background: red;
      }
    `);
    expect(ast.rules).toHaveLength(1);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.body).toHaveLength(1);
  });

  it('does not strip `//` inside string literals', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        content: "foo // not-a-comment bar";
        color: red;
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.body).toHaveLength(2);
    const decl = expectDeclaration(blk.body[0]);
    const text = decl.valueTokens.map((tok) => tok.text ?? '').join('');
    expect(text).toContain('foo // not-a-comment bar');
  });

  it('does not strip `//` inside url(...)', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Card {
        background: url(http://example.com/a.png);
      }
    `);
    const decl = expectDeclaration(expectBlock(ast.rules[0]).body[0]);
    const text = decl.valueTokens.map((tok) => tok.text ?? '').join('');
    expect(text).toContain('http://example.com/a.png');
  });

  it('preserves source line numbers in errors after a comment', async () => {
    const parse = await loadParser();
    const src =
      '@block Card {\n' +
      '  // line-2 comment\n' +
      '  background: red;\n' +
      '}\n' +
      '@enum bad { values: "x"; }\n';
    let caught: unknown;
    try {
      parse(src);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeDefined();
    // napi surfaces the Rust error message as `[line:column] description`.
    expect(String(caught)).toContain('[5:');
  });
});

// ---------------------------------------------------------------------------
// @element
// ---------------------------------------------------------------------------

describe('@element', () => {
  it('parses @element with body as kind="element" BlockItem', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Button {
        @element Text {
          color: red;
        }
        @element Icon {
          display: flex;
        }
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.body).toHaveLength(2);

    const item0 = blk.body[0];
    expect(item0.kind).toBe('element');
    const el0 = item0.element!;
    expect(el0.name).toBe('Text');
    expect(el0.body).toHaveLength(1);
    expect(expectDeclaration(el0.body[0]).property).toBe('color');

    const item1 = blk.body[1];
    expect(item1.kind).toBe('element');
    expect(item1.element!.name).toBe('Icon');
  });

  it('parses @element inside &:hover', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Button {
        &:hover {
          @element Text { color: blue; }
        }
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.body[0].kind).toBe('qualified-rule');
    const qr = blk.body[0].qualifiedRule!;
    expect(qr.body[0].kind).toBe('element');
    expect(qr.body[0].element!.name).toBe('Text');
  });

  it('parses @element inside @if branch', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Button {
        @param --active boolean;
        @if (--active) {
          @element Text { font-weight: bold; }
        }
      }
    `);
    const blk = expectBlock(ast.rules[0]);
    const chain = blk.body[0].ifChain!;
    expect(chain.ifClause.body[0].kind).toBe('element');
    expect(chain.ifClause.body[0].element!.name).toBe('Text');
  });

  it('rejects @element at top level', async () => {
    const parse = await loadParser();
    expect(() => parse('@element Text { color: red; }')).toThrow();
  });

  it('rejects @element nested inside another @element', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`
        @block Button {
          @element Text {
            @element Inner { color: red; }
          }
        }
      `),
    ).toThrow();
  });

  it('rejects @param inside @element', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`
        @block Button {
          @element Text {
            @param --foo boolean;
            color: red;
          }
        }
      `),
    ).toThrow();
  });
});

// ---------------------------------------------------------------------------
// @block extends
// ---------------------------------------------------------------------------

describe('@block extends', () => {
  it('parses block without extends — extends is undefined', async () => {
    const parse = await loadParser();
    const ast = parse(`@block Card { background: red; }`);
    const blk = expectBlock(ast.rules[0]);
    expect(blk.extends).toBeUndefined();
  });

  it('parses block with extends clause', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block BaseButton {
        @param --is-active boolean;
      }
      @block Button extends BaseButton {
        @param --extra string;
      }
    `);
    expect(ast.rules.length).toBe(2);
    const base = expectBlock(ast.rules[0]);
    expect(base.name).toBe('BaseButton');
    expect(base.extends).toBeUndefined();
    const child = expectBlock(ast.rules[1]);
    expect(child.name).toBe('Button');
    expect(child.extends).toBe('BaseButton');
    expect(child.params.length).toBe(1);
    expect(child.params[0].name).toBe('--extra');
  });

  it('parses extends with body and no params', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Base {}
      @block Child extends Base { color: red; }
    `);
    const child = expectBlock(ast.rules[1]);
    expect(child.extends).toBe('Base');
    expect(child.body.length).toBe(1);
  });

  it('rejects extends with lowercase parent name', async () => {
    const parse = await loadParser();
    expect(() => parse(`@block Child extends base { color: red; }`)).toThrow();
  });

  it('rejects extends with missing parent name', async () => {
    const parse = await loadParser();
    expect(() => parse(`@block Child extends { color: red; }`)).toThrow();
  });
});

describe('@external', () => {
  it('parses basic @external with a single block target', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Bar {
        @external Foo {
          color: red;
        }
      }
    `);
    const bar = ast.rules[0].block!;
    expect(bar.body).toHaveLength(1);
    const ext = bar.body[0];
    expect(ext.kind).toBe('external');
    const extDecl = ext.external!;
    expect(extDecl.targets).toHaveLength(1);
    expect(extDecl.targets[0].blockName).toBe('Foo');
    expect(extDecl.targets[0].elementName).toBeUndefined();
    expect(extDecl.body).toHaveLength(1);
    expect(extDecl.body[0].kind).toBe('declaration');
  });

  it('parses @external with Block.Element syntax', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Bar {
        @external Foo.Text {
          color: blue;
        }
      }
    `);
    const ext = ast.rules[0].block!.body[0].external!;
    expect(ext.targets).toHaveLength(1);
    expect(ext.targets[0].blockName).toBe('Foo');
    expect(ext.targets[0].elementName).toBe('Text');
  });

  it('parses @external with a comma-separated list of targets', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Bar {
        @external Foo, Baz.Icon {
          color: green;
        }
      }
    `);
    const ext = ast.rules[0].block!.body[0].external!;
    expect(ext.targets).toHaveLength(2);
    expect(ext.targets[0].blockName).toBe('Foo');
    expect(ext.targets[0].elementName).toBeUndefined();
    expect(ext.targets[1].blockName).toBe('Baz');
    expect(ext.targets[1].elementName).toBe('Icon');
  });

  it('allows @external inside a qualified rule (&:hover)', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Bar {
        &:hover {
          @external Foo {
            background: yellow;
          }
        }
      }
    `);
    const qr = ast.rules[0].block!.body[0];
    expect(qr.kind).toBe('qualified-rule');
    const nested = qr.qualifiedRule!.body[0];
    expect(nested.kind).toBe('external');
    expect(nested.external!.targets[0].blockName).toBe('Foo');
  });

  it('allows nested @external inside @external', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Bar {
        @external Foo {
          @external Baz {
            color: red;
          }
        }
      }
    `);
    const outer = ast.rules[0].block!.body[0].external!;
    expect(outer.body[0].kind).toBe('external');
    expect(outer.body[0].external!.targets[0].blockName).toBe('Baz');
  });

  it('allows @element inside @external body', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Bar {
        @external Foo {
          @element Text {
            color: white;
          }
        }
      }
    `);
    const ext = ast.rules[0].block!.body[0].external!;
    expect(ext.body[0].kind).toBe('element');
    expect(ext.body[0].element!.name).toBe('Text');
  });

  it('rejects @external at top level', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`
        @external Foo {
          color: red;
        }
      `),
    ).toThrow();
  });

  it('rejects @param inside @external body', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`
        @block Bar {
          @external Foo {
            @param --x string;
          }
        }
      `),
    ).toThrow();
  });

  it('rejects duplicate targets in @external list', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`
        @block Bar {
          @external Foo, Foo {
            color: red;
          }
        }
      `),
    ).toThrow(/duplicate target/i);
  });

  it('rejects trailing comma in @external list', async () => {
    const parse = await loadParser();
    expect(() =>
      parse(`
        @block Bar {
          @external Foo, {
            color: red;
          }
        }
      `),
    ).toThrow();
  });

  it('allows self-reference (@external with same block name)', async () => {
    const parse = await loadParser();
    const ast = parse(`
      @block Foo {
        @external Foo {
          color: red;
        }
      }
    `);
    const ext = ast.rules[0].block!.body[0].external!;
    expect(ext.targets[0].blockName).toBe('Foo');
  });
});
