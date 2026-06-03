import { compile } from '../src';
import { SemanticError } from '../src/semantic';
import {
  block,
  blockRule,
  clause,
  cmp,
  elementItem,
  externalItem,
  externalTarget,
  ifChain,
  litString,
  nested,
  opLit,
  param,
  rawDecl,
  sheet,
  varRef,
} from './ast-helpers';

const CONFIG = {
  filePath: 'test/External.ecss',
  runtimeImport: '@ecss/transformer/runtime',
};

describe('@external — CSS emission', () => {
  it('emits descendant selector for a basic @external target', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [rawDecl('background', 'red')] })),
      blockRule(
        block({
          name: 'Bar',
          body: [
            externalItem(
              [externalTarget('Foo')],
              [rawDecl('background', 'yellow')],
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    // Should emit `.Bar-hash .Foo-hash { background: yellow; }`
    expect(css).toMatch(/\.Bar-[a-zA-Z0-9_-]+\s+\.Foo-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toContain('background: yellow;');
  });

  it('emits Block + Element descendant selector for @external Foo.Text', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Foo',
          body: [elementItem('Text', [rawDecl('color', 'white')])],
        }),
      ),
      blockRule(
        block({
          name: 'Bar',
          body: [
            externalItem(
              [externalTarget('Foo', 'Text')],
              [rawDecl('color', 'black')],
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    // Should emit `.Bar-hash .Foo-hash .Text-hash { color: black; }`
    expect(css).toMatch(
      /\.Bar-[a-zA-Z0-9_-]+\s+\.Foo-[a-zA-Z0-9_-]+\s+\.Text-[a-zA-Z0-9_-]+\s*\{/,
    );
    expect(css).toContain('color: black;');
  });

  it('emits comma-separated selector for multiple targets', () => {
    const ast = sheet([
      blockRule(block({ name: 'A', body: [] })),
      blockRule(
        block({
          name: 'B',
          body: [elementItem('Icon', [rawDecl('display', 'block')])],
        }),
      ),
      blockRule(
        block({
          name: 'C',
          body: [
            externalItem(
              [externalTarget('A'), externalTarget('B', 'Icon')],
              [rawDecl('color', 'red')],
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    // Two target prefixes joined with `, `
    expect(css).toMatch(
      /\.C-[a-zA-Z0-9_-]+\s+\.A-[a-zA-Z0-9_-]+,\s*\.C-[a-zA-Z0-9_-]+\s+\.B-[a-zA-Z0-9_-]+\s+\.Icon-[a-zA-Z0-9_-]+/,
    );
    expect(css).toContain('color: red;');
  });

  it('respects qualified-rule nesting (&:hover) around @external', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [] })),
      blockRule(
        block({
          name: 'Bar',
          body: [
            nested('&:hover', [
              externalItem(
                [externalTarget('Foo')],
                [rawDecl('background', 'yellow')],
              ),
            ]),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    // Should emit `.Bar-hash:hover .Foo-hash { background: yellow; }`
    expect(css).toMatch(
      /\.Bar-[a-zA-Z0-9_-]+:hover\s+\.Foo-[a-zA-Z0-9_-]+\s*\{/,
    );
    expect(css).toContain('background: yellow;');
  });

  it('respects @if condition context around @external', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [] })),
      blockRule(
        block({
          name: 'Bar',
          params: [param({ name: '--active', type: 'boolean' })],
          body: [
            ifChain(
              clause(varRef('--active'), [
                externalItem(
                  [externalTarget('Foo')],
                  [rawDecl('opacity', '1')],
                ),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    // Should emit `.Bar-hash[data-e-hash-active] .Foo-hash { opacity: 1; }`
    expect(css).toMatch(
      /\.Bar-[a-zA-Z0-9_-]+\[data-e-[a-zA-Z0-9_-]+-active\]\s+\.Foo-[a-zA-Z0-9_-]+/,
    );
    expect(css).toContain('opacity: 1;');
  });

  it('creates @element inside @external as an element of the current block', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [] })),
      blockRule(
        block({
          name: 'Bar',
          body: [
            externalItem(
              [externalTarget('Foo')],
              [elementItem('Label', [rawDecl('font-size', '12px')])],
            ),
          ],
        }),
      ),
    ]);

    const { css, js, dts } = compile(ast, CONFIG);

    // The @element Label is declared inside @external Foo, but it belongs to
    // Bar. The CSS selector should be .Bar-hash .Foo-hash .Label-hash.
    expect(css).toMatch(
      /\.Bar-[a-zA-Z0-9_-]+\s+\.Foo-[a-zA-Z0-9_-]+\s+\.Label-[a-zA-Z0-9_-]+\s*\{/,
    );
    expect(css).toContain('font-size: 12px;');

    // JS should export Bar.Label as a block helper.
    expect(js).toContain('Bar.Label');

    // DTS should have a Label property on Bar.
    expect(dts).toContain('Label');
  });

  it('allows self-reference (@external Foo inside @block Foo)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Foo',
          body: [
            externalItem([externalTarget('Foo')], [rawDecl('color', 'red')]),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    // `.Foo-hash .Foo-hash { color: red; }`
    expect(css).toMatch(/\.Foo-[a-zA-Z0-9_-]+\s+\.Foo-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toContain('color: red;');
  });
});

describe('@external — semantic validation', () => {
  it('throws on @external referencing an unknown block', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Bar',
          body: [
            externalItem(
              [externalTarget('NonExistent')],
              [rawDecl('color', 'red')],
            ),
          ],
        }),
      ),
    ]);

    expect(() => compile(ast, CONFIG)).toThrow(SemanticError);
    expect(() => compile(ast, CONFIG)).toThrow(/unknown @block 'NonExistent'/);
  });

  it('throws on @external referencing an unknown element', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [] })),
      blockRule(
        block({
          name: 'Bar',
          body: [
            externalItem(
              [externalTarget('Foo', 'Ghost')],
              [rawDecl('color', 'red')],
            ),
          ],
        }),
      ),
    ]);

    expect(() => compile(ast, CONFIG)).toThrow(SemanticError);
    expect(() => compile(ast, CONFIG)).toThrow(
      /@external 'Foo' has no @element 'Ghost'/,
    );
  });

  it('validates @const references inside @external body', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [] })),
      blockRule(
        block({
          name: 'Bar',
          body: [
            externalItem(
              [externalTarget('Foo')],
              // references an unknown variable — semantic error
              [
                {
                  kind: 'declaration',
                  declaration: {
                    property: 'color',
                    valueTokens: [
                      { kind: 'ecss-var', name: '--undefined-var' },
                    ],
                    important: false,
                    span: { line: 1, column: 1, endLine: 1, endColumn: 1 },
                  },
                },
              ],
            ),
          ],
        }),
      ),
    ]);

    expect(() => compile(ast, CONFIG)).toThrow(SemanticError);
  });

  it('allows @external after @element in the same block body', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [elementItem('Text', [])] })),
      blockRule(
        block({
          name: 'Bar',
          body: [
            elementItem('Label', []),
            externalItem(
              [externalTarget('Foo', 'Text')],
              [rawDecl('color', 'red')],
            ),
          ],
        }),
      ),
    ]);

    // Should not throw
    expect(() => compile(ast, CONFIG)).not.toThrow();
  });
});

describe('@external — @if enum variant', () => {
  it('emits conditional external selector with enum param condition', () => {
    const ast = sheet([
      blockRule(block({ name: 'Foo', body: [] })),
      blockRule(
        block({
          name: 'Bar',
          params: [param({ name: '--size', type: 'string' })],
          body: [
            ifChain(
              clause(cmp('--size', '==', opLit(litString('lg'))), [
                externalItem(
                  [externalTarget('Foo')],
                  [rawDecl('padding', '16px')],
                ),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, CONFIG);
    expect(css).toMatch(
      /\.Bar-[a-zA-Z0-9_-]+\[data-e-[a-zA-Z0-9_-]+-size="lg"\]\s+\.Foo-[a-zA-Z0-9_-]+/,
    );
    expect(css).toContain('padding: 16px;');
  });
});
