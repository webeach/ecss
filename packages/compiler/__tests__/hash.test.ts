import { computeHash, generateClassName } from '../src/hash';

describe('computeHash', () => {
  it('returns a deterministic hash', () => {
    const h1 = computeHash('src/Button.ecss', 'Button');
    const h2 = computeHash('src/Button.ecss', 'Button');
    expect(h1).toBe(h2);
  });

  it('produces different hashes for different inputs', () => {
    const h1 = computeHash('src/Button.ecss', 'Button');
    const h2 = computeHash('src/Card.ecss', 'Card');
    expect(h1).not.toBe(h2);
  });

  it('differs when same name in different files', () => {
    const h1 = computeHash('src/a.ecss', 'Button');
    const h2 = computeHash('src/b.ecss', 'Button');
    expect(h1).not.toBe(h2);
  });
});

describe('generateClassName', () => {
  it('generates human-readable class name by default', () => {
    const result = generateClassName('Button', 'abcdef123456');
    expect(result).toBe('Button-abcdef');
  });

  it('uses only the first 6 hash characters', () => {
    const result = generateClassName('Card', 'xyz123abcdef');
    expect(result).toBe('Card-xyz123');
  });

  it('generates minified class name when minify is true', () => {
    const result = generateClassName('Button', 'abcdef123456', true);
    expect(result).toBe('_abcdef');
  });

  it('minified class name starts with _ prefix for CSS safety', () => {
    // Hex hashes can start with a digit, which would be invalid as a CSS class.
    const result = generateClassName('Foo', '1a2b3c4d', true);
    expect(result).toBe('_1a2b3c');
    expect(result).toMatch(/^_[a-f0-9]{6}$/);
  });

  it('minified class ignores the name argument', () => {
    const hash = 'aabbccdd';
    const r1 = generateClassName('Button', hash, true);
    const r2 = generateClassName('Card', hash, true);
    expect(r1).toBe(r2);
  });

  it('is deterministic', () => {
    const hash = computeHash('src/Button.ecss', 'Button');
    const r1 = generateClassName('Button', hash);
    const r2 = generateClassName('Button', hash);
    expect(r1).toBe(r2);
  });
});
