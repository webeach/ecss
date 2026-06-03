import { describe, expect, it } from 'vitest';

import {
  applyCssAliases,
  resolveEcssSpecifier,
  resolveSpecifier,
} from '../src/module-resolver';

const CONFIG_DIR = '/project';

function makeConfig(aliases?: Record<string, string>) {
  return { aliases };
}

describe('resolveSpecifier', () => {
  it('resolves a relative path without aliases', () => {
    const result = resolveSpecifier(
      './tokens.ecss',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR,
    );
    expect(result).toBe('/project/src/tokens.ecss');
  });

  it('resolves a parent-relative path', () => {
    const result = resolveSpecifier(
      '../tokens.ecss',
      '/project/src/components/button.ecss',
      makeConfig(),
      CONFIG_DIR,
    );
    expect(result).toBe('/project/src/tokens.ecss');
  });

  it('applies an exact alias', () => {
    const result = resolveSpecifier(
      '#tokens',
      '/project/src/button.ecss',
      makeConfig({ '#tokens': './src/tokens.ecss' }),
      CONFIG_DIR,
    );
    expect(result).toBe('/project/src/tokens.ecss');
  });

  it('applies a wildcard alias (prefix/*)', () => {
    // '#/*' with path '#/*' means the '*' matches empty string — edge case.
    // Real wildcard test:
    const result = resolveSpecifier(
      '#/components/button.ecss',
      '/project/main.ecss',
      makeConfig({ '#/*': './src/*' }),
      CONFIG_DIR,
    );
    expect(result).toBe('/project/src/components/button.ecss');
  });

  it('applies the first matching alias when multiple exist', () => {
    const result = resolveSpecifier(
      '#/ui/button.ecss',
      '/project/main.ecss',
      makeConfig({ '#/ui/*': './src/ui/*', '#/*': './src/*' }),
      CONFIG_DIR,
    );
    expect(result).toBe('/project/src/ui/button.ecss');
  });

  it('returns an absolute path unchanged', () => {
    const result = resolveSpecifier(
      '/absolute/path/tokens.ecss',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR,
    );
    expect(result).toBe('/absolute/path/tokens.ecss');
  });
});

describe('resolveEcssSpecifier', () => {
  const CONFIG_DIR_FS = '/project';

  function makeExists(paths: string[]): (absPath: string) => boolean {
    const set = new Set(paths);
    return (absPath) => set.has(absPath);
  }

  it('returns the path unchanged when it already has .ecss extension', () => {
    const result = resolveEcssSpecifier(
      './tokens.ecss',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists(['/project/src/tokens.ecss']),
    );
    expect(result).toBe('/project/src/tokens.ecss');
  });

  it('returns the path unchanged when it already has .css extension', () => {
    const result = resolveEcssSpecifier(
      './reset.css',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists([]),
    );
    expect(result).toBe('/project/src/reset.css');
  });

  it('adds .ecss extension when file exists and no extension given', () => {
    const result = resolveEcssSpecifier(
      './tokens',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists(['/project/src/tokens.ecss']),
    );
    expect(result).toBe('/project/src/tokens.ecss');
  });

  it('resolves to index.ecss when <path>.ecss does not exist', () => {
    const result = resolveEcssSpecifier(
      './components',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists(['/project/src/components/index.ecss']),
    );
    expect(result).toBe('/project/src/components/index.ecss');
  });

  it('prefers <path>.ecss over <path>/index.ecss (file beats directory)', () => {
    const result = resolveEcssSpecifier(
      './foo',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists(['/project/src/foo.ecss', '/project/src/foo/index.ecss']),
    );
    expect(result).toBe('/project/src/foo.ecss');
  });

  it('falls back to <path>.ecss when neither candidate exists', () => {
    const result = resolveEcssSpecifier(
      './missing',
      '/project/src/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists([]),
    );
    expect(result).toBe('/project/src/missing.ecss');
  });

  it('applies an alias before extension inference', () => {
    const result = resolveEcssSpecifier(
      '#/tokens',
      '/project/src/button.ecss',
      makeConfig({ '#/*': './src/*' }),
      CONFIG_DIR_FS,
      makeExists(['/project/src/tokens.ecss']),
    );
    expect(result).toBe('/project/src/tokens.ecss');
  });

  it('resolves a parent-relative bare specifier', () => {
    const result = resolveEcssSpecifier(
      '../shared/tokens',
      '/project/src/components/button.ecss',
      makeConfig(),
      CONFIG_DIR_FS,
      makeExists(['/project/src/shared/tokens.ecss']),
    );
    expect(result).toBe('/project/src/shared/tokens.ecss');
  });
});

describe('applyCssAliases', () => {
  it('rewrites a CSS import URL using aliases', () => {
    const result = applyCssAliases(
      '#/reset.css',
      '/project/src/styles/main.ecss',
      makeConfig({ '#/*': './src/*' }),
      CONFIG_DIR,
    );
    expect(result).toBe('../reset.css');
  });

  it('returns the original URL when no alias matches', () => {
    const result = applyCssAliases(
      'https://fonts.googleapis.com/css2?family=Inter',
      '/project/src/main.ecss',
      makeConfig(),
      CONFIG_DIR,
    );
    expect(result).toBe('https://fonts.googleapis.com/css2?family=Inter');
  });

  it('returns relative URL unchanged when no aliases configured', () => {
    const result = applyCssAliases(
      './reset.css',
      '/project/src/main.ecss',
      makeConfig(),
      CONFIG_DIR,
    );
    expect(result).toBe('./reset.css');
  });
});
