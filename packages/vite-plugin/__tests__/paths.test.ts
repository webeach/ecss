import { computeGhostDtsPath, generateAmbientDts } from '../src/core';

import { join } from 'node:path';

describe('computeGhostDtsPath', () => {
  const root = '/proj';

  it('mirrors a top-level ecss file', () => {
    expect(computeGhostDtsPath('/proj/Button.ecss', root)).toBe(
      join(root, '.ecss/types/Button.ecss.d.ts'),
    );
  });

  it('mirrors a nested ecss file', () => {
    expect(computeGhostDtsPath('/proj/src/components/Card.ecss', root)).toBe(
      join(root, '.ecss/types/src/components/Card.ecss.d.ts'),
    );
  });

  it('returns null for a file outside projectRoot', () => {
    expect(computeGhostDtsPath('/other/Button.ecss', root)).toBeNull();
  });

  it('returns null for a non-absolute path', () => {
    expect(computeGhostDtsPath('./Button.ecss', root)).toBeNull();
    expect(computeGhostDtsPath('Button.ecss', root)).toBeNull();
  });

  it('returns null for virtual ids (null-byte prefix)', () => {
    expect(computeGhostDtsPath('\0/proj/Button.ecss', root)).toBeNull();
  });

  it('does not include double separators', () => {
    const result = computeGhostDtsPath('/proj/src/X.ecss', root);
    expect(result).not.toMatch(/\/{2}|\\{2}/);
  });
});

describe('generateAmbientDts', () => {
  it('always includes a base declare module for *.ecss', () => {
    const dts = generateAmbientDts();
    expect(dts).toContain("declare module '*.ecss'");
    expect(dts).toContain("import('./_shared')._EcssResult");
  });

  it('always declares the ?ecss-base suffix used by module-based adapters', () => {
    // Generated `.svelte` / `.astro` files import the runtime through
    // `'../X.ecss?ecss-base'`; without an ambient declaration, TS would
    // fail to resolve that import inside the generated SFCs.
    const dts = generateAmbientDts();
    expect(dts).toContain("declare module '*.ecss?ecss-base'");
  });

  it('adds a declare module for each adapter', () => {
    const dts = generateAmbientDts([
      {
        id: 'react',
        generate: () => ({ imports: [], body: '', dts: { body: '' } }),
      },
      {
        id: 'solid',
        generate: () => ({ imports: [], body: '', dts: { body: '' } }),
      },
    ]);
    expect(dts).toContain("declare module '*.ecss?react'");
    expect(dts).toContain("declare module '*.ecss?solid'");
  });

  it('produces only base + ecss-base blocks when adapters is empty', () => {
    const dts = generateAmbientDts([]);
    const count = (dts.match(/declare module/g) ?? []).length;
    expect(count).toBe(2); // '*.ecss' + '*.ecss?ecss-base'
  });
});
