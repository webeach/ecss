import { describe, expect, it } from 'vitest';

import { generateDtsWithSymbols } from '../src/compile';
import {
  block,
  blockRule,
  elementItem,
  enumRule,
  param,
  sheet,
} from './ast-helpers';

const FILE = '/project/src/Button.ecss';

describe('generateDtsWithSymbols — base symbols', () => {
  const ast = sheet([
    blockRule(
      block({
        name: 'Button',
        params: [
          param({ name: '--theme', type: 'string', optional: true }),
          param({ name: '--is-active', type: 'boolean', optional: true }),
        ],
        body: [],
      }),
    ),
  ]);

  const { symbols } = generateDtsWithSymbols(ast, { filePath: FILE });

  it('registers block name (blocks.Button property)', () => {
    expect(symbols.has('Button')).toBe(true);
    expect(symbols.get('Button')?.ecssFile).toBe(FILE);
  });

  it('does NOT register ButtonResult (navigates to .d.ts)', () => {
    expect(symbols.has('ButtonResult')).toBe(false);
  });

  it('does NOT register ButtonParams (navigates to .d.ts)', () => {
    expect(symbols.has('ButtonParams')).toBe(false);
  });

  it('registers param fields as ButtonParams.<camelName>', () => {
    expect(symbols.has('ButtonParams.theme')).toBe(true);
    expect(symbols.has('ButtonParams.isActive')).toBe(true);
  });

  it('all symbols point to FILE', () => {
    for (const [, loc] of symbols) {
      expect(loc.ecssFile).toBe(FILE);
    }
  });
});

describe('generateDtsWithSymbols — enum symbols', () => {
  const ast = sheet([
    enumRule('Theme', ['light', 'dark']),
    blockRule(
      block({
        name: 'Card',
        params: [
          param({
            name: '--theme',
            type: 'enum',
            enumName: 'Theme',
            optional: true,
          }),
        ],
        body: [],
      }),
    ),
  ]);

  const { symbols } = generateDtsWithSymbols(ast, { filePath: FILE });

  it('registers used enum type', () => {
    expect(symbols.has('Theme')).toBe(true);
  });
});

describe('generateDtsWithSymbols — element symbols', () => {
  const ast = sheet([
    blockRule(
      block({
        name: 'Button',
        params: [],
        body: [elementItem('Icon', []), elementItem('Text', [])],
      }),
    ),
  ]);

  const { symbols } = generateDtsWithSymbols(ast, { filePath: FILE });

  it('does NOT register ButtonIconResult (navigates to .d.ts)', () => {
    expect(symbols.has('ButtonIconResult')).toBe(false);
  });

  it('does NOT register ButtonTextResult (navigates to .d.ts)', () => {
    expect(symbols.has('ButtonTextResult')).toBe(false);
  });
});

describe('generateDtsWithSymbols — no params, no elements', () => {
  const ast = sheet([
    blockRule(block({ name: 'Simple', params: [], body: [] })),
  ]);

  const { symbols } = generateDtsWithSymbols(ast, { filePath: FILE });

  it('registers Simple (blocks.Simple property)', () => {
    expect(symbols.has('Simple')).toBe(true);
  });

  it('does NOT register SimpleParams', () => {
    expect(symbols.has('SimpleParams')).toBe(false);
  });

  it('does NOT register SimpleResult', () => {
    expect(symbols.has('SimpleResult')).toBe(false);
  });
});
