import { describe, expect, it } from 'vitest';

import { compile } from '../src';
import { substituteConsts } from '../src/const-substitution';
import { createBlock as _h } from '../src/runtime';
import { analyze, SemanticError } from '../src/semantic';
import {
  block,
  blockRule,
  clause,
  cmp,
  decl,
  ifChain,
  litColor,
  litString,
  opLit,
  param,
  rawDecl,
  sheet,
  tokVar,
} from './ast-helpers';

const baseConfig = { filePath: 'test/Card.ecss' };

function colorBlockAst(defaultValue = litColor('#ffffff')) {
  return sheet([
    blockRule(
      block({
        name: 'Card',
        params: [param({ name: '--bg', type: 'color', default: defaultValue })],
        body: [
          decl('background', [tokVar('--bg')]),
          ifChain(
            clause(cmp('--bg', '==', opLit(litColor('#ffffff'))), [
              rawDecl('color', 'black'),
            ]),
          ),
        ],
      }),
    ),
  ]);
}

describe('color literal pipeline', () => {
  it('emits the canonical color value as the CSS variable default', () => {
    const result = compile(colorBlockAst(), baseConfig);
    expect(result.css).toMatch(/--e-[a-zA-Z0-9_-]+-bg: #ffffff;/);
    expect(result.css).toMatch(/background: var\(--e-[a-zA-Z0-9_-]+-bg\);/);
  });

  it('uses the canonical form in attribute selectors for @if comparisons', () => {
    const result = compile(colorBlockAst(), baseConfig);
    expect(result.css).toMatch(
      /\[data-e-[a-zA-Z0-9_-]+-bg="#ffffff"\] \{[^}]*color: black;/,
    );
  });

  it('exposes the color param as `string` in the generated d.ts', () => {
    const result = compile(colorBlockAst(), baseConfig);
    expect(result.dts).toContain('bg?: string | null;');
  });

  it('emits color descriptor with type code "c" and stringified default', () => {
    const result = compile(colorBlockAst(), baseConfig);
    expect(result.js).toMatch(
      /\['data-e-[a-zA-Z0-9_-]+-bg', 'bg', '--e-[a-zA-Z0-9_-]+-bg', '#ffffff', true, 'color'/,
    );
  });

  it('rejects type-mismatched default literal (string vs color)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          params: [
            param({ name: '--bg', type: 'color', default: litString('#fff') }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(SemanticError);
  });

  it('folds @if (color == color) to a static condition when both sides are literals', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [
            ifChain(
              clause(
                {
                  kind: 'comparison',
                  left: opLit(litColor('#ffffff')),
                  op: '==',
                  right: opLit(litColor('#ffffff')),
                },
                [rawDecl('color', 'red')],
              ),
            ),
          ],
        }),
      ),
    ]);
    const folded = substituteConsts(ast);
    const rule0 = folded.rules[0];
    if (rule0.kind !== 'block') {
      throw new Error('expected block rule');
    }
    const blockAst = rule0.block;
    const item0 = blockAst.body[0];
    if (item0.kind !== 'if-chain') {
      throw new Error('expected if-chain');
    }
    const chain = item0.ifChain;
    expect(chain.ifClause.condition.kind).toBe('static');
    expect((chain.ifClause.condition as { value: boolean }).value).toBe(true);
  });
});

describe('runtime color normalisation', () => {
  function makeCard() {
    return _h({
      className: 'Card-abc',
      params: [['data-e-abc-bg', 'bg', '--e-abc-bg', '#ffffff', true, 'color']],
      synths: [],
    });
  }

  it('lower-cases caller-supplied hex colors and collapses ff alpha', () => {
    const Card = makeCard();
    expect(Card({ bg: '#FF0000' })).toEqual({
      class: 'Card-abc',
      cssVariables: { '--e-abc-bg': '#ff0000' },
      dataAttributes: { 'data-e-abc-bg': '#ff0000' },
    });
    expect(Card({ bg: '#FFFFFFFF' })).toEqual({
      class: 'Card-abc',
      cssVariables: { '--e-abc-bg': '#ffffff' },
      dataAttributes: { 'data-e-abc-bg': '#ffffff' },
    });
  });

  it('expands short-form hex (#fff -> #ffffff)', () => {
    const Card = makeCard();
    expect(Card({ bg: '#fff' }).cssVariables).toEqual({
      '--e-abc-bg': '#ffffff',
    });
  });

  it('lower-cases color function names and preserves arguments verbatim', () => {
    const Card = makeCard();
    expect(Card({ bg: 'RGB(0, 0, 0)' }).cssVariables).toEqual({
      '--e-abc-bg': 'rgb(0, 0, 0)',
    });
  });

  it('emits the unquoted color value (no double-quote wrapping)', () => {
    const Card = makeCard();
    expect(Card({ bg: '#fff' }).cssVariables['--e-abc-bg']).not.toMatch(/"/);
  });

  it('ignores invalid color values — emits nothing to CSS or data attributes', () => {
    const Card = makeCard();
    // Invalid: bare named color — not accepted
    expect(Card({ bg: 'red' })).toEqual({
      class: 'Card-abc',
      cssVariables: {},
      dataAttributes: {},
    });
    // Invalid: malformed hex (5 digits)
    expect(Card({ bg: '#fffff' })).toEqual({
      class: 'Card-abc',
      cssVariables: {},
      dataAttributes: {},
    });
    // Invalid: unknown function
    expect(Card({ bg: 'calc(1 + 1)' })).toEqual({
      class: 'Card-abc',
      cssVariables: {},
      dataAttributes: {},
    });
  });
});
