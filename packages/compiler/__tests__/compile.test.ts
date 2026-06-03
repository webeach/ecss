import { generateDts, compile } from '../src';
import {
  block,
  blockRule,
  clause,
  cmp,
  constDecl,
  constItem,
  constRule,
  decl,
  elementItem,
  enumRule,
  ifChain,
  litBool,
  litNumber,
  litString,
  litUnit,
  nested,
  notExpr,
  opLit,
  param,
  rawDecl,
  sheet,
  tokVar,
  varRef,
} from './ast-helpers';

function makeButtonAst() {
  return sheet([
    enumRule('Theme', ['light', 'dark']),
    blockRule(
      block({
        name: 'Button',
        params: [
          param({
            name: '--theme',
            type: 'enum',
            enumName: 'Theme',
            default: litString('light'),
          }),
          param({
            name: '--is-disabled',
            type: 'boolean',
            default: litBool(false),
          }),
        ],
        body: [
          rawDecl('border-radius', '6px'),
          ifChain(clause(varRef('--is-disabled'), [rawDecl('opacity', '0.4')])),
          ifChain(
            clause(cmp('--theme', '==', opLit(litString('light'))), [
              rawDecl('background', '#fff'),
            ]),
            [],
            [rawDecl('background', '#1e1e1e')],
          ),
        ],
      }),
    ),
  ]);
}

describe('transform — full pipeline', () => {
  const ast = makeButtonAst();
  const config = {
    filePath: 'test/Button.ecss',
    runtimeImport: '@ecss/compiler/runtime',
  };

  it('generates CSS with base class, scoped param vars, and data attributes', () => {
    const result = compile(ast, config);
    expect(result.css).toMatch(/\.Button-[a-zA-Z0-9_-]+\s*\{/);
    expect(result.css).toContain('border-radius: 6px;');
    // String/enum default is wrapped in CSS quotes.
    expect(result.css).toMatch(/--e-[a-zA-Z0-9_-]+-theme: "light";/);
    expect(result.css).toMatch(/--e-[a-zA-Z0-9_-]+-is-disabled: false;/);
    expect(result.css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-is-disabled\]/);
    expect(result.css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-theme="light"\]/);
    expect(result.css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-theme="dark"\]/);
    expect(result.css).toContain('opacity: 0.4;');
    expect(result.css).toContain('background: #fff;');
    expect(result.css).toContain('background: #1e1e1e;');
  });

  it('generates JS with createBlock({ ... }) object descriptor', () => {
    const result = compile(ast, config);
    expect(result.js).toContain(
      "import { createBlock } from '@ecss/compiler/runtime';",
    );
    expect(result.js).toContain('const Button = createBlock({');
    expect(result.js).toContain("className: 'Button-");
    expect(result.js).not.toContain('fields:');
    // The CSS variable shipped to the runtime is the block-scoped form.
    expect(result.js).toMatch(
      /\['data-e-[a-zA-Z0-9_-]+-theme', 'theme', '--e-[a-zA-Z0-9_-]+-theme', 'light', true, 'enum'/,
    );
    expect(result.js).toMatch(
      /\['data-e-[a-zA-Z0-9_-]+-is-disabled', 'isDisabled', '--e-[a-zA-Z0-9_-]+-is-disabled', false, true, 'boolean'/,
    );
    expect(result.js).toContain('export const blocks = { Button };');
  });

  it('generates d.ts with Theme type, Params/Result interfaces', () => {
    const result = compile(ast, config);
    expect(result.dts).toContain("type _EnumTheme = 'light' | 'dark';");
    expect(result.dts).toContain(
      'interface ButtonResult extends _EcssResult {}',
    );
    expect(result.dts).toContain('class: string;');
    expect(result.dts).toContain('cssVariables: Record<string, string>;');
    expect(result.dts).toContain(
      'dataAttributes: Record<string, string | boolean>;',
    );
    expect(result.dts).not.toContain('className: string;');
    expect(result.dts).toContain('interface ButtonParams {');
    expect(result.dts).toContain('theme?: _EnumTheme | null;');
    expect(result.dts).toContain('isDisabled?: boolean | null;');
    expect(result.dts).toContain('declare const blocks: {');
    expect(result.dts).toContain('export { blocks };');
  });

  it('is deterministic', () => {
    const r1 = compile(ast, config);
    const r2 = compile(ast, config);
    expect(r1.css).toBe(r2.css);
    expect(r1.js).toBe(r2.js);
    expect(r1.dts).toBe(r2.dts);
  });
});

describe('generateDts', () => {
  it('returns only d.ts', () => {
    const dts = generateDts(makeButtonAst(), { filePath: 'test/Button.ecss' });
    expect(dts).toContain("type _EnumTheme = 'light' | 'dark';");
    expect(dts).toContain('interface ButtonResult extends _EcssResult {}');
    expect(dts).toContain('export { blocks };');
  });
});

describe('transform — no-param block', () => {
  it('generates simple class-only output without style field', () => {
    const ast = sheet([
      blockRule(block({ name: 'Card', body: [rawDecl('padding', '24px')] })),
    ]);

    const result = compile(ast, { filePath: 'test/Card.ecss' });
    expect(result.css).toContain('padding: 24px;');
    expect(result.js).toContain('const Card = createBlock({');
    expect(result.js).toContain('export const blocks = { Card };');
    expect(result.dts).toContain('interface CardResult extends _EcssResult {}');
    expect(result.dts).toContain('cssVariables: Record<string, string>;');
    expect(result.dts).toContain('Card: () => CardResult;');
  });
});

describe('transform — unit / number / string params', () => {
  it('emits unit param with UnitValue type', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Box',
          params: [
            param({ name: '--size', type: 'unit', default: litUnit(16, 'px') }),
          ],
          body: [decl('padding', [tokVar('--size')])],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: 'test/Box.ecss' });
    expect(result.css).toMatch(/--e-[a-zA-Z0-9_-]+-size: 16px;/);
    expect(result.css).toMatch(/padding: var\(--e-[a-zA-Z0-9_-]+-size\);/);
    expect(result.dts).toContain('type _UnitValue = `${number}${_Unit}`;');
    expect(result.dts).toContain('size?: _UnitValue | null;');
    expect(result.js).toMatch(
      /null, 'size', '--e-[a-zA-Z0-9_-]+-size', '16px', true, 'unit'/,
    );
  });

  it('emits number param', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Layer',
          params: [
            param({ name: '--z', type: 'number', default: litNumber(10) }),
          ],
          body: [],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: 'test/Layer.ecss' });
    expect(result.css).toMatch(/--e-[a-zA-Z0-9_-]+-z: 10;/);
    expect(result.dts).toContain('z?: number | null;');
  });

  it('handles optional param (defaults to null, accepts null)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Opt',
          params: [param({ name: '--bg', type: 'string', optional: true })],
          body: [decl('background', [tokVar('--bg')])],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: 'test/Opt.ecss' });
    // Optional params with no default don't emit a default in the base rule.
    expect(result.css).not.toMatch(/--e-[a-zA-Z0-9_-]+-bg:\s/);
    expect(result.css).toMatch(/background: var\(--e-[a-zA-Z0-9_-]+-bg\);/);
    expect(result.dts).toContain('bg?: string | null;');
    expect(result.js).toMatch(
      /null, 'bg', '--e-[a-zA-Z0-9_-]+-bg', null, true, 'string'/,
    );
  });
});

describe('transform — @const substitution', () => {
  it('inlines top-level @const into declaration values', () => {
    const ast = sheet([
      constRule(
        constDecl({
          name: '--brand',
          type: 'string',
          value: litString('#0af'),
        }),
      ),
      blockRule(
        block({
          name: 'Chip',
          body: [decl('color', [tokVar('--brand')])],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: 'test/Chip.ecss' });
    // String-typed @const values are wrapped in CSS quotes when inlined.
    expect(result.css).toContain('color: "#0af";');
    expect(result.css).not.toContain('var(--brand)');
  });

  it('scopes block-local @const correctly', () => {
    const ast = sheet([
      constRule(
        constDecl({ name: '--brand', type: 'string', value: litString('red') }),
      ),
      blockRule(
        block({
          name: 'Chip',
          body: [
            constItem(
              constDecl({
                name: '--local',
                type: 'string',
                value: litString('blue'),
              }),
            ),
            decl('color', [tokVar('--brand')]),
            decl('border-color', [tokVar('--local')]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: 'test/Chip.ecss' });
    expect(result.css).toContain('color: "red";');
    expect(result.css).toContain('border-color: "blue";');
  });
});

describe('transform — static folding & swap of @if comparisons', () => {
  it('folds literal == literal at compile time (true → unconditional emission)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause(cmp(opLit(litNumber(1)), '==', opLit(litNumber(1))), [
                rawDecl('color', 'red'),
              ]),
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).toContain('color: red;');
    // No conditional data-attr selector is emitted because the condition is
    // statically true.
    expect(result.css).not.toMatch(/\[data-e-[a-zA-Z0-9_-]+-/);
  });

  it('folds literal == literal at compile time (false → branch dropped)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause(cmp(opLit(litNumber(1)), '==', opLit(litNumber(2))), [
                rawDecl('color', 'red'),
              ]),
              [],
              [rawDecl('color', 'green')],
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).not.toContain('color: red;');
    expect(result.css).toContain('color: green;');
  });

  it('folds bare literal `@if (1)` to static-true', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause({ kind: 'literal', value: litNumber(1) }, [
                rawDecl('color', 'red'),
              ]),
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).toContain('color: red;');
    expect(result.css).not.toMatch(/\[data-e-/);
  });

  it('folds bare literal `@if (0)` to static-false', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause({ kind: 'literal', value: litNumber(0) }, [
                rawDecl('color', 'red'),
              ]),
              [],
              [rawDecl('color', 'green')],
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).not.toContain('color: red;');
    expect(result.css).toContain('color: green;');
  });

  it('drops the data-attr when an OR branch is statically true', () => {
    // `@if (--variant == "primary" || 1 == 1)` — the right side is a static
    // tautology, so the whole `@if` collapses to unconditional emission and
    // no `[data-e-*]` selector is generated.
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({
              name: '--variant',
              type: 'string',
              default: litString('x'),
            }),
          ],
          body: [
            ifChain(
              clause(
                {
                  kind: 'or',
                  left: cmp('--variant', '==', opLit(litString('primary'))),
                  right: cmp(opLit(litNumber(1)), '==', opLit(litNumber(1))),
                },
                [rawDecl('color', 'red')],
              ),
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).toContain('color: red;');
    expect(result.css).not.toMatch(/\[data-e-/);
  });

  it('keeps the param branch when an AND has a static-true side', () => {
    // `@if (--variant == "primary" && true)` — the static side disappears,
    // leaving only the param comparison and its data-attr selector.
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({
              name: '--variant',
              type: 'string',
              default: litString('x'),
            }),
          ],
          body: [
            ifChain(
              clause(
                {
                  kind: 'and',
                  left: cmp('--variant', '==', opLit(litString('primary'))),
                  right: { kind: 'literal', value: litBool(true) },
                },
                [rawDecl('color', 'red')],
              ),
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-variant="primary"\]/);
    expect(result.css).toContain('color: red;');
  });

  it('drops the entire branch when an AND has a static-false side', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({
              name: '--variant',
              type: 'string',
              default: litString('x'),
            }),
          ],
          body: [
            ifChain(
              clause(
                {
                  kind: 'and',
                  left: cmp('--variant', '==', opLit(litString('primary'))),
                  right: { kind: 'literal', value: litBool(false) },
                },
                [rawDecl('color', 'red')],
              ),
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).not.toContain('color: red;');
    expect(result.css).not.toMatch(/\[data-e-/);
  });

  it('swaps `@const == --param` so the param ends up on the data-attr selector', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({
              name: '--width',
              type: 'unit',
              default: litUnit(100, 'px'),
            }),
          ],
          body: [
            constItem(
              constDecl({
                name: '--target',
                type: 'unit',
                value: litUnit(200, 'px'),
              }),
            ),
            ifChain(
              clause(cmp('--target', '==', { kind: 'var', var: '--width' }), [
                rawDecl('color', 'black'),
              ]),
            ),
          ],
        }),
      ),
    ]);
    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-width="200px"\]/);
    expect(result.css).toContain('color: black;');
  });
});

// ─── @element tests ───────────────────────────────────────────────────────────

describe('transform — @element basic', () => {
  const ast = sheet([
    blockRule(
      block({
        name: 'Button',
        body: [
          rawDecl('display', 'flex'),
          elementItem('Text', [rawDecl('color', 'red')]),
          elementItem('Icon', [rawDecl('display', 'inline')]),
        ],
      }),
    ),
  ]);
  const config = {
    filePath: 'test/Button.ecss',
    runtimeImport: '@ecss/compiler/runtime',
  };

  it('emits CSS with descendant selectors for each element', () => {
    const { css } = compile(ast, config);
    // Base block rule
    expect(css).toContain('display: flex;');
    // Element rules: .Button-hash .Text-hash { color: red; }
    expect(css).toMatch(/\.Button-[a-zA-Z0-9_-]+\s+\.Text-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toContain('color: red;');
    expect(css).toMatch(/\.Button-[a-zA-Z0-9_-]+\s+\.Icon-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toContain('display: inline;');
  });

  it('emits JS with element helpers attached to block', () => {
    const { js } = compile(ast, config);
    expect(js).toContain('const Button = createBlock({');
    expect(js).toMatch(
      /Button\.Text = createBlock\(\{ className: 'Text-[a-zA-Z0-9_-]+', params: \[\], synths: \[\] \}\);/,
    );
    expect(js).toMatch(
      /Button\.Icon = createBlock\(\{ className: 'Icon-[a-zA-Z0-9_-]+', params: \[\], synths: \[\] \}\);/,
    );
  });

  it('emits d.ts with element result interfaces and intersection type', () => {
    const { dts } = compile(ast, config);
    expect(dts).toContain('interface ButtonTextResult extends _EcssResult {}');
    expect(dts).toContain('interface ButtonIconResult extends _EcssResult {}');
    // Intersection: ((...) => ButtonResult) & { Text: ...; Icon: ...; }
    expect(dts).toContain('Button: (() => ButtonResult) & {');
    expect(dts).toContain('Text: () => ButtonTextResult;');
    expect(dts).toContain('Icon: () => ButtonIconResult;');
  });

  it('uses different class names for elements in different blocks', () => {
    const ast2 = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [elementItem('Text', [rawDecl('font-size', '14px')])],
        }),
      ),
      blockRule(
        block({
          name: 'Button',
          body: [elementItem('Text', [rawDecl('font-weight', 'bold')])],
        }),
      ),
    ]);
    const { css } = compile(ast2, { filePath: 'test/Multi.ecss' });
    // Two distinct .Text-xxx selectors
    const matches = [...css.matchAll(/\.Text-([a-zA-Z0-9_-]+)/g)].map(
      (match) => match[1],
    );
    expect(new Set(matches).size).toBe(2);
  });
});

describe('transform — @element inside qualified rule', () => {
  it('emits .Block:hover .Element selector', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          body: [
            nested('&:hover', [
              elementItem('Text', [rawDecl('color', 'blue')]),
            ]),
          ],
        }),
      ),
    ]);
    const { css } = compile(ast, { filePath: 'test/Button.ecss' });
    // Selector should be .Button-hash:hover .Text-hash
    expect(css).toMatch(
      /\.Button-[a-zA-Z0-9_-]+:hover\s+\.Text-[a-zA-Z0-9_-]+\s*\{/,
    );
    expect(css).toContain('color: blue;');
  });
});

describe('transform — @element inside @if', () => {
  it('emits .Block[condition] .Element selector', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({
              name: '--with-icon',
              type: 'boolean',
              default: litBool(true),
            }),
          ],
          body: [
            elementItem('Icon', [rawDecl('display', 'flex')]),
            ifChain(
              clause(notExpr(varRef('--with-icon')), [
                elementItem('Icon', [rawDecl('display', 'none')]),
              ]),
            ),
          ],
        }),
      ),
    ]);
    const { css } = compile(ast, { filePath: 'test/Button.ecss' });
    // Unconditional element
    expect(css).toMatch(/\.Button-[a-zA-Z0-9_-]+\s+\.Icon-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toContain('display: flex;');
    // Conditional element (when NOT --with-icon)
    expect(css).toMatch(/:not\(\[data-e-[a-zA-Z0-9_-]+-with-icon\]/);
    expect(css).toContain('display: none;');
  });
});

describe('transform — @element repeated (same name multiple times)', () => {
  it('uses the same class name for all occurrences', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          body: [
            elementItem('Text', [rawDecl('color', 'red')]),
            elementItem('Text', [rawDecl('font-size', '14px')]),
          ],
        }),
      ),
    ]);
    const { js, dts } = compile(ast, { filePath: 'test/Button.ecss' });
    // JS: only one Text element helper
    const textAssignments = [...js.matchAll(/Button\.Text\s*=/g)].length;
    expect(textAssignments).toBe(1);
    // DTS: only one ButtonTextResult interface
    const textInterfaces = [...dts.matchAll(/interface ButtonTextResult/g)]
      .length;
    expect(textInterfaces).toBe(1);
  });
});

describe('transform — @element with nested &:hover in body', () => {
  it('emits .Block .Element:hover selector', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          body: [
            elementItem('Text', [
              rawDecl('color', 'red'),
              nested('&:hover', [rawDecl('color', 'blue')]),
            ]),
          ],
        }),
      ),
    ]);
    const { css } = compile(ast, { filePath: 'test/Button.ecss' });
    // Base element rule
    expect(css).toMatch(/\.Button-[a-zA-Z0-9_-]+\s+\.Text-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toContain('color: red;');
    // Hover rule: .Button-hash .Text-hash:hover
    expect(css).toMatch(
      /\.Button-[a-zA-Z0-9_-]+\s+\.Text-[a-zA-Z0-9_-]+:hover\s*\{/,
    );
    expect(css).toContain('color: blue;');
  });
});

describe('transform — @element dts normalised result', () => {
  it('emits normalised BlockResult fields for element result interface', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [elementItem('Body', [rawDecl('padding', '8px')])],
        }),
      ),
    ]);
    const { dts } = compile(ast, { filePath: 'test/Card.ecss' });
    expect(dts).toContain('interface CardBodyResult extends _EcssResult {}');
    expect(dts).toContain('class: string;');
    expect(dts).toContain('cssVariables: Record<string, string>;');
    expect(dts).toContain('dataAttributes: Record<string, string | boolean>;');
    expect(dts).not.toContain('className: string;');
  });
});

describe('transform — @enum extends', () => {
  it('merges ancestor values and emits correct union type in .d.ts', () => {
    const ast = sheet([
      enumRule('Base', ['light', 'dark']),
      enumRule('Extended', ['contrast'], 'Base'),
      blockRule(
        block({
          name: 'Card',
          params: [
            param({
              name: '--theme',
              type: 'enum',
              enumName: 'Extended',
              default: litString('light'),
            }),
          ],
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);

    const { dts } = compile(ast, { filePath: 'test/Card.ecss' });
    // The union type for Extended should include all merged values
    expect(dts).toContain(
      "type _EnumExtended = 'light' | 'dark' | 'contrast';",
    );
  });

  it('generates CSS selectors covering all merged enum values', () => {
    const ast = sheet([
      enumRule('Base', ['sm', 'md']),
      enumRule('Size', ['lg'], 'Base'),
      blockRule(
        block({
          name: 'Box',
          params: [
            param({
              name: '--size',
              type: 'enum',
              enumName: 'Size',
              default: litString('sm'),
            }),
          ],
          body: [
            ifChain(
              clause(cmp('--size', '==', opLit(litString('sm'))), [
                rawDecl('width', '8px'),
              ]),
              [
                clause(cmp('--size', '==', opLit(litString('md'))), [
                  rawDecl('width', '16px'),
                ]),
              ],
              [rawDecl('width', '24px')],
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, { filePath: 'test/Box.ecss' });
    expect(css).toContain('width: 8px;');
    expect(css).toContain('width: 16px;');
    expect(css).toContain('width: 24px;');
  });
});

describe('transform — @element list (multi-name sugar)', () => {
  // The parser desugars `@element A, B { ... }` into two separate ElementDecl
  // nodes, so the transformer receives them as individual items.
  const ast = sheet([
    blockRule(
      block({
        name: 'Card',
        body: [
          // Shared body — desugared by parser into two ElementDecl items.
          elementItem('TextOne', [rawDecl('font-size', '16px')]),
          elementItem('TextTwo', [rawDecl('font-size', '16px')]),
          // Individual extra styles per element.
          elementItem('TextOne', [rawDecl('color', 'red')]),
          elementItem('TextTwo', [rawDecl('color', 'green')]),
        ],
      }),
    ),
  ]);
  const config = { filePath: 'test/Card.ecss' };

  it('emits CSS with a separate selector for each element', () => {
    const { css } = compile(ast, config);
    expect(css).toMatch(
      /\.Card-[a-zA-Z0-9_-]+\s+\.TextOne-[a-zA-Z0-9_-]+\s*\{/,
    );
    expect(css).toMatch(
      /\.Card-[a-zA-Z0-9_-]+\s+\.TextTwo-[a-zA-Z0-9_-]+\s*\{/,
    );
  });

  it('each element receives the shared font-size style', () => {
    const { css } = compile(ast, config);
    // font-size: 16px must appear at least twice (once per element class).
    const matches = [...css.matchAll(/font-size: 16px;/g)];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it('each element receives its own color', () => {
    const { css } = compile(ast, config);
    expect(css).toContain('color: red;');
    expect(css).toContain('color: green;');
  });

  it('emits JS helpers for both element names', () => {
    const { js } = compile(ast, config);
    expect(js).toMatch(/Card\.TextOne = createBlock\(/);
    expect(js).toMatch(/Card\.TextTwo = createBlock\(/);
  });

  it('emits d.ts interfaces for both element names', () => {
    const { dts } = compile(ast, config);
    expect(dts).toContain('interface CardTextOneResult extends _EcssResult {}');
    expect(dts).toContain('interface CardTextTwoResult extends _EcssResult {}');
    expect(dts).toContain('TextOne: () => CardTextOneResult;');
    expect(dts).toContain('TextTwo: () => CardTextTwoResult;');
  });

  it('assigns distinct class names to each element', () => {
    const { css } = compile(ast, config);
    const textOneMatch = css.match(/\.TextOne-([a-zA-Z0-9_-]+)/);
    const textTwoMatch = css.match(/\.TextTwo-([a-zA-Z0-9_-]+)/);
    expect(textOneMatch).not.toBeNull();
    expect(textTwoMatch).not.toBeNull();
    expect(textOneMatch![1]).not.toBe(textTwoMatch![1]);
  });
});

describe('transform — param == param synthetic', () => {
  it('registers a synthetic condition and emits [data-e-hash-c0]', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({ name: '--a', type: 'string', default: litString('x') }),
            param({ name: '--b', type: 'string', default: litString('x') }),
          ],
          body: [
            ifChain(
              clause(cmp('--a', '==', { kind: 'var', var: '--b' }), [
                rawDecl('color', 'red'),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: 'test/Cmp.ecss' });
    expect(result.css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-c0\]/);
    expect(result.js).toMatch(
      /s: \[\s*\['data-e-[a-zA-Z0-9_-]+-c0', 'a', '==', 'b'\]/,
    );
    expect(result.dts).toContain(
      'dataAttributes: Record<string, string | boolean>;',
    );
  });
});

describe('transform — minifyNames', () => {
  const ast = makeButtonAst();
  const config = {
    filePath: 'test/Button.ecss',
    runtimeImport: '@ecss/compiler/runtime',
    minifyNames: true,
  };

  it('generates minified CSS class name starting with _', () => {
    const { css } = compile(ast, config);
    // Minified class: _<hash:6> — no human-readable "Button" prefix
    expect(css).toMatch(/\._[a-f0-9]{6}\s*\{/);
    expect(css).not.toMatch(/\.Button-/);
  });

  it('generates minified data attributes using 4-char param hash', () => {
    const { css } = compile(ast, config);
    // data-e-<hash:6>-<hash:4> — no human-readable param names
    expect(css).toMatch(/\[data-e-[a-f0-9]{6}-[a-f0-9]{4}\]/);
    expect(css).not.toMatch(/\[data-e-[a-f0-9]+-is-disabled\]/);
    expect(css).not.toMatch(/\[data-e-[a-f0-9]+-theme/);
  });

  it('generates minified CSS variables using 4-char param hash', () => {
    const { css } = compile(ast, config);
    // --e-<hash:6>-<hash:4> — no human-readable param names
    expect(css).toMatch(/--e-[a-f0-9]{6}-[a-f0-9]{4}:/);
    expect(css).not.toMatch(/--e-[a-f0-9]+-is-disabled:/);
    expect(css).not.toMatch(/--e-[a-f0-9]+-theme:/);
  });

  it('generates minified class in JS descriptor', () => {
    const { js } = compile(ast, config);
    // className: '_<hash:6>' — no human-readable name
    expect(js).toMatch(/className: '_[a-f0-9]{6}'/);
    expect(js).not.toContain("className: 'Button-");
  });

  it('JS descriptor still includes minified CSS var names', () => {
    const { js } = compile(ast, config);
    expect(js).toMatch(/--e-[a-f0-9]{6}-[a-f0-9]{4}/);
    expect(js).not.toMatch(/--e-[a-f0-9]+-is-disabled/);
  });

  it('keeps synthetic condition attributes unchanged (c0, c1, ...)', () => {
    const synAst = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({ name: '--a', type: 'string', default: litString('x') }),
            param({ name: '--b', type: 'string', default: litString('x') }),
          ],
          body: [
            ifChain(
              clause(cmp('--a', '==', { kind: 'var', var: '--b' }), [
                rawDecl('color', 'red'),
              ]),
            ),
          ],
        }),
      ),
    ]);
    const { css } = compile(synAst, {
      filePath: 'test/Cmp.ecss',
      minifyNames: true,
    });
    expect(css).toMatch(/\[data-e-[a-f0-9]{6}-c0\]/);
  });

  it('is deterministic', () => {
    const r1 = compile(ast, config);
    const r2 = compile(ast, config);
    expect(r1.css).toBe(r2.css);
    expect(r1.js).toBe(r2.js);
  });
});

// ─── runtimeValidation ───────────────────────────────────────────────────────

describe('transform — runtimeValidation', () => {
  const ast = makeButtonAst();
  const config = {
    filePath: 'test/Button.ecss',
    runtimeImport: '@ecss/compiler/runtime',
    runtimeValidation: true,
  };

  it('imports createBlockWithValidation as createBlock when runtimeValidation is true', () => {
    const { js } = compile(ast, config);
    expect(js).toContain(
      "import { createBlockWithValidation as createBlock } from '@ecss/compiler/runtime';",
    );
    expect(js).not.toContain('import { createBlock }');
  });

  it('emits name field in descriptor', () => {
    const { js } = compile(ast, config);
    expect(js).toContain("name: 'Button',");
  });

  it('emits enumDefs for enum params', () => {
    const { js } = compile(ast, config);
    expect(js).toContain('enumDefs:');
    expect(js).toContain("'light'");
    expect(js).toContain("'dark'");
  });

  it('does not emit enumDefs when no enum params', () => {
    const noEnumAst = sheet([
      blockRule(
        block({
          name: 'Card',
          params: [
            param({
              name: '--active',
              type: 'boolean',
              default: litBool(false),
            }),
          ],
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);
    const { js } = compile(noEnumAst, {
      filePath: 'test/Card.ecss',
      runtimeValidation: true,
    });
    expect(js).toContain("name: 'Card',");
    expect(js).not.toContain('enumDefs:');
  });

  it('does not emit name/enumDefs when runtimeValidation is false (default)', () => {
    const { js } = compile(ast, {
      filePath: 'test/Button.ecss',
      runtimeImport: '@ecss/compiler/runtime',
    });
    expect(js).toContain(
      "import { createBlock } from '@ecss/compiler/runtime';",
    );
    expect(js).not.toContain("name: 'Button'");
    expect(js).not.toContain('enumDefs:');
  });
});
