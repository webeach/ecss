import { describe, expect, it } from 'vitest';

import {
  mergeImports,
  parseImport,
  renderImport,
} from '../src/codegen/imports';

describe('parseImport', () => {
  it('parses side-effect-only imports', () => {
    expect(parseImport(`import 'virtual:runtime';`)).toEqual({
      defaultLocal: undefined,
      isTypeOnly: false,
      namespaceLocal: undefined,
      named: [],
      sideEffectOnly: true,
      source: 'virtual:runtime',
    });
  });

  it('parses default imports', () => {
    expect(parseImport(`import Foo from './foo';`)).toMatchObject({
      defaultLocal: 'Foo',
      named: [],
      sideEffectOnly: false,
      source: './foo',
    });
  });

  it('parses namespace imports', () => {
    expect(parseImport(`import * as Foo from './foo';`)).toMatchObject({
      namespaceLocal: 'Foo',
      named: [],
      sideEffectOnly: false,
      source: './foo',
    });
  });

  it('parses named imports without `as`', () => {
    expect(parseImport(`import { a, b } from 'x';`).named).toEqual([
      { imported: 'a', local: 'a' },
      { imported: 'b', local: 'b' },
    ]);
  });

  it('parses named imports with `as` aliases', () => {
    expect(parseImport(`import { a as aa, b } from 'x';`).named).toEqual([
      { imported: 'a', local: 'aa' },
      { imported: 'b', local: 'b' },
    ]);
  });

  it('parses default + named combination', () => {
    const imp = parseImport(`import Foo, { a, b as c } from './foo';`);

    expect(imp.defaultLocal).toBe('Foo');
    expect(imp.named).toEqual([
      { imported: 'a', local: 'a' },
      { imported: 'b', local: 'c' },
    ]);
  });

  it('parses `import type` (type-only entire statement)', () => {
    const imp = parseImport(`import type { JSX } from 'react';`);

    expect(imp.isTypeOnly).toBe(true);
    expect(imp.named).toEqual([{ imported: 'JSX', local: 'JSX' }]);
  });

  it('throws on unparsable input', () => {
    expect(() => parseImport(`const x = 1;`)).toThrow(/Failed to parse/);
  });
});

describe('renderImport', () => {
  it('round-trips every supported form', () => {
    const samples = [
      `import 'virtual:runtime';`,
      `import Foo from './foo';`,
      `import * as Foo from './foo';`,
      `import { a, b } from 'x';`,
      `import { a as aa, b } from 'x';`,
      `import Foo, { a, b as c } from './foo';`,
      `import type { JSX } from 'react';`,
    ];

    for (const original of samples) {
      const round = renderImport(parseImport(original));

      // Re-parse and compare structurally (whitespace cosmetics may differ).
      expect(parseImport(round)).toEqual(parseImport(original));
    }
  });

  it('emits side-effect form when sideEffectOnly is set', () => {
    expect(renderImport(parseImport(`import 'x';`))).toBe(`import 'x';`);
  });
});

describe('mergeImports', () => {
  it('unions named specifiers for the same source', () => {
    const merged = mergeImports([
      parseImport(`import { A } from 'x';`),
      parseImport(`import { B } from 'x';`),
    ]);

    expect(merged.length).toBe(1);
    expect(renderImport(merged[0])).toBe(`import { A, B } from 'x';`);
  });

  it('keeps already-present named specifier without duplication', () => {
    const merged = mergeImports([
      parseImport(`import { A, B } from 'x';`),
      parseImport(`import { B } from 'x';`),
    ]);

    expect(merged.length).toBe(1);
    expect(renderImport(merged[0])).toBe(`import { A, B } from 'x';`);
  });

  it('keeps `import type` separate from value-only import of the same source', () => {
    const merged = mergeImports([
      parseImport(`import { A } from 'x';`),
      parseImport(`import type { T } from 'x';`),
    ]);

    expect(merged.length).toBe(2);
    expect(renderImport(merged[0])).toBe(`import { A } from 'x';`);
    expect(renderImport(merged[1])).toBe(`import type { T } from 'x';`);
  });

  it('absorbs a side-effect-only import into a full import of the same source', () => {
    const merged = mergeImports([
      parseImport(`import { A } from 'x';`),
      parseImport(`import 'x';`),
    ]);

    expect(merged.length).toBe(1);
    expect(renderImport(merged[0])).toBe(`import { A } from 'x';`);
  });

  it('absorbs in the reverse order too (side-effect first, full second)', () => {
    const merged = mergeImports([
      parseImport(`import 'x';`),
      parseImport(`import { A } from 'x';`),
    ]);

    expect(merged.length).toBe(1);
    // Side-effect comes first, so the merged entry takes its position and
    // gets upgraded with the named binding.
    expect(renderImport(merged[0])).toBe(`import { A } from 'x';`);
  });

  it('keeps multiple distinct sources in first-seen order', () => {
    const merged = mergeImports([
      parseImport(`import { A } from 'x';`),
      parseImport(`import { B } from 'y';`),
      parseImport(`import { C } from 'x';`),
    ]);

    expect(merged.length).toBe(2);
    expect(merged[0].source).toBe('x');
    expect(merged[1].source).toBe('y');
    expect(renderImport(merged[0])).toBe(`import { A, C } from 'x';`);
  });

  it('throws on conflicting `local` alias for the same imported name', () => {
    expect(() =>
      mergeImports([
        parseImport(`import { A as B } from 'x';`),
        parseImport(`import { A as C } from 'x';`),
      ]),
    ).toThrow(/Conflicting local name/);
  });

  it('throws on conflicting default imports for the same source', () => {
    expect(() =>
      mergeImports([
        parseImport(`import F from 'x';`),
        parseImport(`import G from 'x';`),
      ]),
    ).toThrow(/Conflicting default import/);
  });

  it('throws on conflicting namespace imports for the same source', () => {
    expect(() =>
      mergeImports([
        parseImport(`import * as A from 'x';`),
        parseImport(`import * as B from 'x';`),
      ]),
    ).toThrow(/Conflicting namespace import/);
  });

  it('merges default + named separately recorded across imports', () => {
    const merged = mergeImports([
      parseImport(`import F from 'x';`),
      parseImport(`import { a } from 'x';`),
    ]);

    expect(merged.length).toBe(1);
    expect(renderImport(merged[0])).toBe(`import F, { a } from 'x';`);
  });
});
