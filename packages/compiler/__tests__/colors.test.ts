import { describe, expect, it } from 'vitest';

import {
  KNOWN_COLOR_FUNCTIONS,
  isValidColor,
  isValidHexBody,
  normalizeColor,
  normalizeHex,
} from '../src/colors';

describe('colors module', () => {
  describe('KNOWN_COLOR_FUNCTIONS', () => {
    it('is sorted alphabetically', () => {
      expect([...KNOWN_COLOR_FUNCTIONS]).toEqual(
        [...KNOWN_COLOR_FUNCTIONS].sort(),
      );
    });
  });

  describe('isValidHexBody', () => {
    it.each(['fff', 'FFF', 'fffa', 'ffffff', 'ffffffaa'])(
      'accepts %s',
      (input) => {
        expect(isValidHexBody(input)).toBe(true);
      },
    );

    it.each(['', 'f', 'ff', 'fffff', 'fffffff', 'gggg'])(
      'rejects %s',
      (input) => {
        expect(isValidHexBody(input)).toBe(false);
      },
    );
  });

  describe('normalizeHex', () => {
    it('expands #rgb to #rrggbb', () => {
      expect(normalizeHex('#fff')).toBe('#ffffff');
      expect(normalizeHex('#ABC')).toBe('#aabbcc');
    });

    it('collapses #rgba to #rrggbb when alpha is f', () => {
      expect(normalizeHex('#FFFF')).toBe('#ffffff');
      expect(normalizeHex('#abcf')).toBe('#aabbcc');
    });

    it('keeps partial alpha in #rgba', () => {
      expect(normalizeHex('#abc8')).toBe('#aabbcc88');
    });

    it('lower-cases six-digit hex', () => {
      expect(normalizeHex('#AaBbCc')).toBe('#aabbcc');
    });

    it('collapses #rrggbbaa when alpha is ff', () => {
      expect(normalizeHex('#FFFFFFFF')).toBe('#ffffff');
      expect(normalizeHex('#abcdef')).toBe('#abcdef');
      expect(normalizeHex('#ABCDEFFF')).toBe('#abcdef');
    });

    it('keeps partial alpha in #rrggbbaa', () => {
      expect(normalizeHex('#FFFFFF80')).toBe('#ffffff80');
    });

    it('returns lower-cased input on invalid hex', () => {
      expect(normalizeHex('#ZZ')).toBe('#zz');
    });
  });

  describe('isValidColor', () => {
    it('accepts hex literals', () => {
      expect(isValidColor('#fff')).toBe(true);
      expect(isValidColor('#FFFFFF')).toBe(true);
      expect(isValidColor('#ABCDEF12')).toBe(true);
    });

    it('rejects invalid hex literals', () => {
      expect(isValidColor('#ff')).toBe(false);
      expect(isValidColor('#fffff')).toBe(false);
      expect(isValidColor('#xyz')).toBe(false);
    });

    it.each(KNOWN_COLOR_FUNCTIONS)('accepts %s(...)', (fn) => {
      expect(isValidColor(`${fn}(0, 0, 0)`)).toBe(true);
    });

    it('accepts case-insensitive function names', () => {
      expect(isValidColor('RGB(0, 0, 0)')).toBe(true);
      expect(isValidColor('Color-Mix(in srgb, #fff, #000)')).toBe(true);
    });

    it('rejects unknown function calls', () => {
      expect(isValidColor('calc(1 + 1)')).toBe(false);
    });

    it('rejects non-color identifiers', () => {
      expect(isValidColor('red')).toBe(false);
      expect(isValidColor('')).toBe(false);
    });
  });

  describe('normalizeColor', () => {
    it('normalises hex literals', () => {
      expect(normalizeColor('#FFF')).toBe('#ffffff');
      expect(normalizeColor('#FFFFFFFF')).toBe('#ffffff');
    });

    it('lower-cases function names but preserves args', () => {
      expect(normalizeColor('RGB(0 0 0 / 0.5)')).toBe('rgb(0 0 0 / 0.5)');
      expect(normalizeColor('Color-Mix(in srgb, #ff0000 50%, #0000ff)')).toBe(
        'color-mix(in srgb, #ff0000 50%, #0000ff)',
      );
    });

    it('lower-cases values without parens', () => {
      expect(normalizeColor('TRANSPARENT')).toBe('transparent');
    });
  });
});
