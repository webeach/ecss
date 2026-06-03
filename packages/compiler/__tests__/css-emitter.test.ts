import { emitCss } from '../src/css-emitter';
import type { EcssStylesheet, EnumMap, ResolvedBlock } from '../src/types';
import {
  SPAN,
  clause,
  cmp,
  decl,
  ifChain,
  litString,
  nested,
  opLit,
  rawDecl,
  tokRaw,
  tokVar,
  varRef,
} from './ast-helpers';

function makeBlock(over: Partial<ResolvedBlock>): ResolvedBlock {
  return {
    name: 'Test',
    className: 'Test-abc123',
    hash: 'abc123',
    span: SPAN,
    params: [],
    synthetics: [],
    body: [],
    elements: [],
    inheritedClassNames: [],
    ownParamNames: new Set(),
    inheritedElementNames: new Set(),
    ...over,
  };
}

const EMPTY_AST: EcssStylesheet = { rules: [] };

describe('emitCss — base rule', () => {
  it('emits base class with unconditional declarations', () => {
    const block = makeBlock({
      body: [rawDecl('border-radius', '6px'), rawDecl('color', 'red', true)],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('.Test-abc123 {');
    expect(css).toContain('  border-radius: 6px;');
    expect(css).toContain('  color: red !important;');
  });

  it('injects param default as block-scoped CSS variable in base rule', () => {
    const block = makeBlock({
      params: [
        {
          originalName: '--size',
          cssVarName: '--e-abc123-size',
          camelName: 'size',
          type: 'unit',
          optional: false,
          defaultValue: { kind: 'unit', number: 16, unitSuffix: 'px' },
          attrName: null,
          ownerHash: 'abc123',
          span: SPAN,
        },
      ],
      body: [rawDecl('font-size', '16px')],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('.Test-abc123 {');
    expect(css).toContain('  --e-abc123-size: 16px;');
    expect(css).toContain('  font-size: 16px;');
  });

  it('rewrites ecss-var token to block-scoped var() and quotes string defaults', () => {
    const block = makeBlock({
      params: [
        {
          originalName: '--bg',
          cssVarName: '--e-abc123-bg',
          camelName: 'bg',
          type: 'string',
          optional: false,
          defaultValue: litString('#fff'),
          attrName: null,
          ownerHash: 'abc123',
          span: SPAN,
        },
      ],
      body: [decl('background-color', [tokVar('--bg')])],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('--e-abc123-bg: "#fff";');
    expect(css).toContain('background-color: var(--e-abc123-bg);');
  });

  it('preserves native var() as raw text', () => {
    const block = makeBlock({
      body: [decl('color', [tokRaw('var(--foo)')])],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('color: var(--foo);');
  });
});

describe('emitCss — @if chains', () => {
  it('emits presence selector for bare var', () => {
    const block = makeBlock({
      params: [
        {
          originalName: '--disabled',
          cssVarName: '--e-abc123-disabled',
          camelName: 'disabled',
          type: 'boolean',
          optional: false,
          defaultValue: { kind: 'boolean', boolean: false },
          attrName: 'data-e-abc123-disabled',
          ownerHash: 'abc123',
          span: SPAN,
        },
      ],
      body: [
        ifChain(clause(varRef('--disabled'), [rawDecl('opacity', '0.4')])),
      ],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('.Test-abc123[data-e-abc123-disabled]');
    expect(css).toContain('opacity: 0.4');
  });

  it('emits @else with remaining enum values', () => {
    const enums: EnumMap = { Size: ['sm', 'md', 'lg'] };

    const block = makeBlock({
      params: [
        {
          originalName: '--size',
          cssVarName: '--e-abc123-size',
          camelName: 'size',
          type: 'enum',
          enumName: 'Size',
          enumValues: ['sm', 'md', 'lg'],
          optional: false,
          defaultValue: litString('md'),
          attrName: 'data-e-abc123-size',
          ownerHash: 'abc123',
          span: SPAN,
        },
      ],
      body: [
        ifChain(
          clause(cmp('--size', '==', opLit(litString('sm'))), [
            rawDecl('padding', '4px'),
          ]),
          [
            clause(cmp('--size', '==', opLit(litString('md'))), [
              rawDecl('padding', '8px'),
            ]),
          ],
          [rawDecl('padding', '12px')],
        ),
      ],
    });

    const css = emitCss(EMPTY_AST, [block], enums, new Map());
    expect(css).toContain('[data-e-abc123-size="sm"]');
    expect(css).toContain('[data-e-abc123-size="md"]');
    expect(css).toContain('[data-e-abc123-size="lg"]');
  });

  it('emits nested selectors with condition on root', () => {
    const block = makeBlock({
      params: [
        {
          originalName: '--active',
          cssVarName: '--e-abc123-active',
          camelName: 'active',
          type: 'boolean',
          optional: false,
          defaultValue: { kind: 'boolean', boolean: false },
          attrName: 'data-e-abc123-active',
          ownerHash: 'abc123',
          span: SPAN,
        },
      ],
      body: [
        ifChain(
          clause(varRef('--active'), [
            nested('& > span', [rawDecl('color', 'red')]),
          ]),
        ),
      ],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('.Test-abc123[data-e-abc123-active] > span');
  });

  it('handles qualified rule followed by nested @if', () => {
    const block = makeBlock({
      params: [
        {
          originalName: '--active',
          cssVarName: '--e-abc123-active',
          camelName: 'active',
          type: 'boolean',
          optional: false,
          defaultValue: { kind: 'boolean', boolean: false },
          attrName: 'data-e-abc123-active',
          ownerHash: 'abc123',
          span: SPAN,
        },
      ],
      body: [
        nested('&:hover .child', [
          ifChain(clause(varRef('--active'), [rawDecl('color', 'red')])),
        ]),
      ],
    });

    const css = emitCss(EMPTY_AST, [block], {}, new Map());
    expect(css).toContain('.Test-abc123[data-e-abc123-active]:hover .child');
  });
});

describe('emitCss — top-level pass-through', () => {
  it('passes through plain CSS rules', () => {
    const ast: EcssStylesheet = {
      rules: [
        {
          kind: 'qualified-rule',
          qualifiedRule: {
            selector: '*, *::before, *::after',
            body: [rawDecl('box-sizing', 'border-box')],
            span: { line: 1, column: 1, endLine: 1, endColumn: 1 },
          },
        },
      ],
    };

    const css = emitCss(ast, [], {}, new Map());
    expect(css).toContain('*, *::before, *::after {');
    expect(css).toContain('box-sizing: border-box;');
  });
});
