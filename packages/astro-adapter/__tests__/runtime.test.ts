import type { BlockResult } from '@ecss/compiler/runtime';

import { mergeEcssAttrs } from '../src/runtime';

function makeResult(overrides?: Partial<BlockResult>): BlockResult {
  return {
    class: 'Button-abc',
    cssVariables: {},
    dataAttributes: {},
    ...overrides,
  };
}

describe('mergeEcssAttrs — class', () => {
  it('returns the ECSS class verbatim when no extraClass is given', () => {
    const attrs = mergeEcssAttrs(makeResult({ class: 'Button-abc' }));
    expect(attrs.class).toBe('Button-abc');
  });

  it('appends extraClass after the ECSS class (space-separated)', () => {
    const attrs = mergeEcssAttrs(
      makeResult({ class: 'Button-abc' }),
      'mt-4 flex',
    );
    expect(attrs.class).toBe('Button-abc mt-4 flex');
  });

  it('ignores an empty-string extraClass', () => {
    const attrs = mergeEcssAttrs(makeResult({ class: 'Button-abc' }), '');
    expect(attrs.class).toBe('Button-abc');
  });
});

describe('mergeEcssAttrs — style', () => {
  it('serialises cssVariables into a `;`-joined declaration string', () => {
    const attrs = mergeEcssAttrs(
      makeResult({
        cssVariables: { '--e-size': '"lg"', '--e-theme': '"dark"' },
      }),
    );
    expect(attrs.style).toBe('--e-size:"lg";--e-theme:"dark"');
  });

  it('returns an empty style string when there are no cssVariables', () => {
    const attrs = mergeEcssAttrs(makeResult());
    expect(attrs.style).toBe('');
  });

  it('appends extraStyle after the ECSS vars (consumer wins on cascade)', () => {
    const attrs = mergeEcssAttrs(
      makeResult({ cssVariables: { '--e-size': '"lg"' } }),
      undefined,
      'color: red',
    );
    expect(attrs.style).toBe('--e-size:"lg";color: red');
  });
});

describe('mergeEcssAttrs — data attributes', () => {
  it('spreads data attributes onto the result object', () => {
    const attrs = mergeEcssAttrs(
      makeResult({
        dataAttributes: { 'data-e-theme': '"dark"', 'data-e-active': true },
      }),
    );
    expect(attrs['data-e-theme']).toBe('"dark"');
    expect(attrs['data-e-active']).toBe(true);
  });

  it('keeps `false` data attributes (Astro drops them at render time)', () => {
    const attrs = mergeEcssAttrs(
      makeResult({ dataAttributes: { 'data-e-active': false } }),
    );
    expect(attrs['data-e-active']).toBe(false);
  });

  it('never lets a data-attr clobber class / style keys', () => {
    const attrs = mergeEcssAttrs(
      makeResult({
        class: 'Button-abc',
        cssVariables: { '--e-x': '1' },
        dataAttributes: { 'data-e-x': '1' },
      }),
      'extra',
      'color: red',
    );
    expect(attrs.class).toBe('Button-abc extra');
    expect(attrs.style).toBe('--e-x:1;color: red');
    expect(attrs['data-e-x']).toBe('1');
  });
});
