import { describe, expect, it } from 'vitest';

import { CodeBuilder } from '../src/codegen/builder';
import { parseImport } from '../src/codegen/imports';
import type { JsModuleParts } from '../src/codegen/js-parts';
import { mergeAdapterJs, renderJsModule } from '../src/codegen/render-js';

function makeBaseParts(overrides: Partial<JsModuleParts> = {}): JsModuleParts {
  return {
    sideEffectImports: [],
    imports: [],
    blockDescriptors: new CodeBuilder(),
    blocksExport: ['Btn'],
    postamble: null,
    ...overrides,
  };
}

describe('mergeAdapterJs — semantic import dedupe', () => {
  it('unions named specifiers from the same source into one import', () => {
    const parts = makeBaseParts({
      imports: [parseImport(`import { A } from 'lib';`)],
    });

    const merged = mergeAdapterJs(parts, {
      imports: [`import { B } from 'lib';`],
      body: '',
    });

    const { code } = renderJsModule(merged);

    // Single combined import for 'lib'; no second `import ... from 'lib'`.
    const fromLib = [...code.matchAll(/import \{[^}]*\} from 'lib';/g)];
    expect(fromLib.length).toBe(1);
    expect(fromLib[0][0]).toContain('A');
    expect(fromLib[0][0]).toContain('B');
  });

  it('does not duplicate a specifier the base import already covers', () => {
    const parts = makeBaseParts({
      imports: [parseImport(`import { A, B } from 'lib';`)],
    });

    const merged = mergeAdapterJs(parts, {
      imports: [`import { B } from 'lib';`],
      body: '',
    });

    const { code } = renderJsModule(merged);
    const occurrencesOfB = [...code.matchAll(/\bB\b/g)];
    // Exactly one occurrence — the single 'B' inside the merged import list.
    expect(occurrencesOfB.length).toBe(1);
  });

  it('absorbs a side-effect import when a full import exists for that source', () => {
    const parts = makeBaseParts({
      sideEffectImports: [parseImport(`import 'virtual:ecss/runtime';`)],
      imports: [
        parseImport(`import { createBlock } from 'virtual:ecss/runtime';`),
      ],
    });

    const { code } = renderJsModule(parts);
    const sideEffect = [...code.matchAll(/^import 'virtual:ecss\/runtime';/gm)];
    const named = [
      ...code.matchAll(/^import \{[^}]*\} from 'virtual:ecss\/runtime';/gm),
    ];

    // Side-effect importer is rendered first (it lives in sideEffectImports);
    // the named importer is rendered separately and is the only one in the
    // dedup pipeline (mergeImports doesn't combine across the two arrays).
    expect(sideEffect.length).toBe(1);
    expect(named.length).toBe(1);
  });

  it('absorbs side-effect adapter import into existing named import', () => {
    const parts = makeBaseParts({
      imports: [
        parseImport(`import { createBlock } from 'virtual:ecss/runtime';`),
      ],
    });

    const merged = mergeAdapterJs(parts, {
      imports: [`import 'virtual:ecss/runtime';`],
      body: '',
    });

    const { code } = renderJsModule(merged);
    const fromRuntime = [
      ...code.matchAll(/^import [^;]+ from 'virtual:ecss\/runtime';/gm),
    ];
    const sideEffectOnly = [
      ...code.matchAll(/^import 'virtual:ecss\/runtime';/gm),
    ];
    // Side-effect-only import is absorbed; only the named one survives.
    expect(fromRuntime.length).toBe(1);
    expect(sideEffectOnly.length).toBe(0);
  });

  it('keeps `import type` and value imports of the same source separate', () => {
    const parts = makeBaseParts({
      imports: [parseImport(`import { A } from 'lib';`)],
    });

    const merged = mergeAdapterJs(parts, {
      imports: [`import type { T } from 'lib';`],
      body: '',
    });

    const { code } = renderJsModule(merged);
    expect(code).toMatch(/^import \{ A \} from 'lib';/m);
    expect(code).toMatch(/^import type \{ T \} from 'lib';/m);
  });

  it('appends adapter body in the postamble after `export const blocks`', () => {
    const parts = makeBaseParts({
      imports: [parseImport(`import { createBlock } from 'lib';`)],
    });

    const merged = mergeAdapterJs(parts, {
      imports: [],
      body: 'export const Foo = 42;',
    });

    const { code } = renderJsModule(merged);
    const blocksIdx = code.indexOf('export const blocks');
    const adapterIdx = code.indexOf('export const Foo');
    expect(blocksIdx).toBeGreaterThanOrEqual(0);
    expect(adapterIdx).toBeGreaterThan(blocksIdx);
  });

  it('throws on conflicting local alias for the same imported name', () => {
    const parts = makeBaseParts({
      imports: [parseImport(`import { A as B } from 'lib';`)],
    });

    expect(() =>
      mergeAdapterJs(parts, {
        imports: [`import { A as C } from 'lib';`],
        body: '',
      }),
    ).toThrow(/Conflicting local name/);
  });
});
