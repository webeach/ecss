import { describe, expect, it } from 'vitest';

import { generateDts, jsdocBlock } from '../src';
import {
  block,
  blockRule,
  enumRule,
  litString,
  param,
  rawDecl,
  sheet,
} from './ast-helpers';

describe('jsdocBlock', () => {
  it('renders a single line as one-line JSDoc', () => {
    expect(jsdocBlock('hello', '')).toEqual(['/** hello */']);
  });

  it('renders multiline as a multi-line block with leading stars', () => {
    expect(jsdocBlock('foo\nbar', '  ')).toEqual([
      '  /**',
      '   * foo',
      '   * bar',
      '   */',
    ]);
  });

  it('escapes any literal end-of-comment sequence in the body', () => {
    // Input contains the closing-comment sequence; helper should split it so
    // the resulting block stays well-formed.
    const out = jsdocBlock('contains */ here', '');
    expect(out[0]).toBe('/** contains * / here */');
  });

  it('represents fully empty input lines as bare ` *`', () => {
    expect(jsdocBlock('a\n\nb', '')).toEqual([
      '/**',
      ' * a',
      ' *',
      ' * b',
      ' */',
    ]);
  });
});

describe('emitDts — JSDoc on enum / block / param', () => {
  function makeAst() {
    return sheet([
      enumRule(
        'Variant',
        ['primary', 'danger'],
        undefined,
        'Доступные варианты.',
      ),
      blockRule(
        block({
          name: 'Button',
          docComment: 'Кнопка с поддержкой вариантов.',
          params: [
            param({
              name: '--variant',
              type: 'enum',
              enumName: 'Variant',
              default: litString('primary'),
              docComment: 'Цветовой вариант',
            }),
            param({
              name: '--label',
              type: 'string',
              default: litString('OK'),
            }),
          ],
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);
  }

  it('emits JSDoc on the enum type alias', () => {
    const dts = generateDts(makeAst(), { filePath: 'test/Button.ecss' });
    expect(dts).toContain('/** Доступные варианты. */');
    // The doc must precede the enum declaration line.
    const idxDoc = dts.indexOf('/** Доступные варианты. */');
    const idxType = dts.indexOf("type _EnumVariant = 'primary' | 'danger';");
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxType).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxType);
  });

  it('emits JSDoc on the block entry inside `declare const blocks`', () => {
    const dts = generateDts(makeAst(), { filePath: 'test/Button.ecss' });
    // Block doc lives inside `declare const blocks { ... }`, so it gets 2-space indent.
    const idxDoc = dts.indexOf('/** Кнопка с поддержкой вариантов. */');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    const idxBlock = dts.indexOf('Button: (params?: ButtonParams)');
    expect(idxBlock).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxBlock);
  });

  it('emits JSDoc on the param field inside the *Params interface', () => {
    const dts = generateDts(makeAst(), { filePath: 'test/Button.ecss' });
    expect(dts).toContain('/** Цветовой вариант */');
    const idxDoc = dts.indexOf('/** Цветовой вариант */');
    const idxField = dts.indexOf('variant?: _EnumVariant');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxField).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxField);
  });

  it('does not emit JSDoc when no docComment is set', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Plain',
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);
    const dts = generateDts(ast, { filePath: 'test/Plain.ecss' });
    // No `/**` should appear anywhere.
    expect(dts).not.toContain('/**');
  });

  it('renders multiline doc as a multi-line JSDoc block', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Multi',
          docComment: 'first line\nsecond line',
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);
    const dts = generateDts(ast, { filePath: 'test/Multi.ecss' });
    expect(dts).toContain('  /**\n   * first line\n   * second line\n   */');
  });
});
