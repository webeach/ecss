import {
  computeParamId,
  kebabToCamel,
  paramToAttr,
  paramToCssVar,
  stripDashes,
} from '../src/naming';

describe('stripDashes', () => {
  it('removes leading --', () => {
    expect(stripDashes('--is-active')).toBe('is-active');
  });

  it('leaves names without -- unchanged', () => {
    expect(stripDashes('foo')).toBe('foo');
  });
});

describe('kebabToCamel', () => {
  it('converts kebab-case to camelCase', () => {
    expect(kebabToCamel('is-active')).toBe('isActive');
  });

  it('handles multiple dashes', () => {
    expect(kebabToCamel('my-long-name')).toBe('myLongName');
  });

  it('leaves single word unchanged', () => {
    expect(kebabToCamel('disabled')).toBe('disabled');
  });
});

describe('computeParamId', () => {
  it('returns a 4-character hex string', () => {
    const id = computeParamId('--is-active');
    expect(id).toMatch(/^[a-f0-9]{4}$/);
  });

  it('is deterministic', () => {
    expect(computeParamId('--is-active')).toBe(computeParamId('--is-active'));
  });

  it('differs for different param names', () => {
    expect(computeParamId('--theme')).not.toBe(computeParamId('--size'));
  });

  it('strips leading -- before hashing', () => {
    // '--is-active' and 'is-active' must produce the same id
    expect(computeParamId('--is-active')).toBe(computeParamId('is-active'));
  });
});

describe('paramToAttr', () => {
  it('builds data attribute name (human-readable)', () => {
    expect(paramToAttr('x7k2m9', '--is-active')).toBe(
      'data-e-x7k2m9-is-active',
    );
  });

  it('works with simple names', () => {
    expect(paramToAttr('abc123', '--theme')).toBe('data-e-abc123-theme');
  });

  it('builds minified data attribute when minify is true', () => {
    const id = computeParamId('--is-active');
    expect(paramToAttr('abc123', '--is-active', true)).toBe(
      `data-e-abc123-${id}`,
    );
  });

  it('minified attr uses 4-char hash of param name', () => {
    const result = paramToAttr('a1b2c3', '--theme', true);
    expect(result).toMatch(/^data-e-a1b2c3-[a-f0-9]{4}$/);
  });
});

describe('paramToCssVar', () => {
  it('builds CSS variable name (human-readable)', () => {
    expect(paramToCssVar('a1b2c3', '--variant')).toBe('--e-a1b2c3-variant');
  });

  it('builds minified CSS variable when minify is true', () => {
    const id = computeParamId('--variant');
    expect(paramToCssVar('a1b2c3', '--variant', true)).toBe(`--e-a1b2c3-${id}`);
  });

  it('minified var uses 4-char hash of param name', () => {
    const result = paramToCssVar('a1b2c3', '--is-active', true);
    expect(result).toMatch(/^--e-a1b2c3-[a-f0-9]{4}$/);
  });
});
