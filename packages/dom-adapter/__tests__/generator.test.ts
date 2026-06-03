import type { AdapterInput } from '@ecss/compiler';

import { generateDomModule } from '../src/generator';

const SPAN = { column: 0, endColumn: 0, endLine: 0, line: 0 };

function makeInput(overrides?: Partial<AdapterInput>): AdapterInput {
  return {
    blocks: [
      {
        className: 'Button-abc123',
        elements: [],
        hasRequiredParams: false,
        name: 'Button',
        params: [
          {
            camelName: 'theme',
            enumName: 'Theme',
            optional: true,
            span: SPAN,
            type: 'enum',
          },
          {
            camelName: 'isDisabled',
            optional: true,
            span: SPAN,
            type: 'boolean',
          },
        ],
        span: SPAN,
      },
    ],
    enums: { Theme: ['light', 'dark'] },
    filePath: 'test/Button.ecss',
    ...overrides,
  };
}

describe('generateDomModule — output shape', () => {
  const result = generateDomModule(makeInput(), { prefix: 'E' });

  it('emits non-empty body + non-empty imports', () => {
    expect(result.body).not.toBe('');
    expect(result.imports.length).toBeGreaterThan(0);
  });

  it('imports EcssBlock + EcssElement from @ecss/dom-adapter/runtime', () => {
    expect(result.imports).toContain(
      "import { EcssBlock, EcssElement } from '@ecss/dom-adapter/runtime';",
    );
  });

  it('is an inline adapter (no `files`, no `entry`)', () => {
    expect(result.files).toBeUndefined();
  });

  it('DTS imports cover EcssBlock / EcssElement + their option types', () => {
    expect(result.dts.imports).toContain(
      "import type { AsTag, EcssBlockOptions, EcssElementOptions } from '@ecss/dom-adapter/runtime';",
    );
    expect(result.dts.imports).toContain(
      "import { EcssBlock, EcssElement } from '@ecss/dom-adapter/runtime';",
    );
  });
});

describe('generateDomModule — root class with params', () => {
  const result = generateDomModule(makeInput(), { prefix: 'E' });

  it('emits internal _EButton class extending EcssBlock', () => {
    expect(result.body).toContain('class _EButton extends EcssBlock {');
  });

  it('constructor forwards blocks.Button factory + options to super', () => {
    expect(result.body).toContain('super(blocks.Button, options);');
  });

  it('re-exports _EButton under the public name `EButton`', () => {
    expect(result.body).toContain('export const EButton = _EButton;');
  });
});

describe('generateDomModule — block without params', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Card-abc',
        elements: [],
        hasRequiredParams: false,
        name: 'Card',
        params: [],
        span: SPAN,
      },
    ],
  });
  const result = generateDomModule(input, { prefix: 'E' });

  it('still emits class extending EcssBlock (param state is just empty)', () => {
    expect(result.body).toContain('class _ECard extends EcssBlock {');
    expect(result.body).toContain('super(blocks.Card, options);');
  });

  it('DTS uses Record<string, unknown> as the params type arg', () => {
    expect(result.dts.body).toContain(
      "export declare class ECard<TagName extends AsTag = 'div'> extends EcssBlock<TagName, Record<string, unknown>>",
    );
  });
});

describe('generateDomModule — element classes', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc123',
        elements: [
          { className: 'Icon-def', name: 'Icon', span: SPAN },
          { className: 'Text-ghi', name: 'Text', span: SPAN },
        ],
        hasRequiredParams: false,
        name: 'Button',
        params: [],
        span: SPAN,
      },
    ],
  });
  const result = generateDomModule(input, { prefix: 'E' });

  it('emits one class per @element extending EcssElement (not EcssBlock)', () => {
    expect(result.body).toContain('class _EButtonIcon extends EcssElement {');
    expect(result.body).toContain('class _EButtonText extends EcssElement {');
    // Sanity: element classes don't extend the block base.
    expect(result.body).not.toContain('_EButtonIcon extends EcssBlock');
  });

  it('element constructor calls _applyResult with blocks.<Block>.<Element>()', () => {
    expect(result.body).toContain('this._applyResult(blocks.Button.Icon());');
    expect(result.body).toContain('this._applyResult(blocks.Button.Text());');
  });

  it('root class exposes elements via `static` (not Object.assign)', () => {
    expect(result.body).toContain('static Icon = _EButtonIcon;');
    expect(result.body).toContain('static Text = _EButtonText;');
    expect(result.body).not.toContain('Object.assign');
  });

  it('emits element classes before the root class (so static refs resolve)', () => {
    const iconIdx = result.body.indexOf('class _EButtonIcon');
    const rootIdx = result.body.indexOf('class _EButton extends EcssBlock');
    expect(iconIdx).toBeLessThan(rootIdx);
  });
});

describe('generateDomModule — DTS', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc',
        elements: [{ className: 'Icon-def', name: 'Icon', span: SPAN }],
        hasRequiredParams: false,
        name: 'Button',
        params: [
          {
            camelName: 'theme',
            enumName: 'Theme',
            optional: true,
            span: SPAN,
            type: 'enum',
          },
        ],
        span: SPAN,
      },
    ],
  });
  const result = generateDomModule(input, { prefix: 'E' });

  it('declares root class extending EcssBlock<TagName, ButtonParams>', () => {
    expect(result.dts.body).toContain(
      "export declare class EButton<TagName extends AsTag = 'div'> extends EcssBlock<TagName, ButtonParams>",
    );
  });

  it('declares element class extending EcssElement<TagName>', () => {
    expect(result.dts.body).toContain(
      "export declare class EButtonIcon<TagName extends AsTag = 'div'> extends EcssElement<TagName>",
    );
  });

  it('declares static element reference on the root class', () => {
    expect(result.dts.body).toContain('static Icon: typeof EButtonIcon;');
  });

  it('declares matching constructor signatures (root with params, element without)', () => {
    expect(result.dts.body).toContain(
      'constructor(options?: EcssBlockOptions<TagName, ButtonParams>);',
    );
    expect(result.dts.body).toContain(
      'constructor(options?: EcssElementOptions<TagName>);',
    );
  });

  it('does NOT duplicate the base-DTS ButtonParams interface (compiler owns it)', () => {
    expect(result.dts.body).not.toContain('interface ButtonParams');
    expect(result.dts.body).not.toContain('interface EButtonParams');
  });

  it('requires both `options` and `params` when block has at least one required param', () => {
    const input = makeInput({
      blocks: [
        {
          className: 'Button-abc',
          elements: [],
          hasRequiredParams: true,
          name: 'Button',
          params: [
            { camelName: 'variant', optional: false, span: SPAN, type: 'enum' },
          ],
          span: SPAN,
        },
      ],
    });
    const result = generateDomModule(input, { prefix: 'E' });
    // `options` itself is required (no `?`) AND it is intersected with
    // `{ params: ButtonParams }` so the user cannot omit `params`.
    expect(result.dts.body).toContain(
      'constructor(options: EcssBlockOptions<TagName, ButtonParams> & { params: ButtonParams });',
    );
    expect(result.dts.body).not.toContain(
      'constructor(options?: EcssBlockOptions<TagName, ButtonParams>);',
    );
  });
});

describe('generateDomModule — JSDoc on E<Block>', () => {
  it('emits block-level JSDoc immediately before `export declare class`', () => {
    const input = makeInput({
      blocks: [
        {
          className: 'Button-abc',
          docComment: 'Кнопка с поддержкой вариантов.',
          elements: [],
          hasRequiredParams: false,
          name: 'Button',
          params: [],
          span: SPAN,
        },
      ],
    });
    const result = generateDomModule(input, { prefix: 'E' });
    const idxDoc = result.dts.body.indexOf(
      '/** Кнопка с поддержкой вариантов. */',
    );
    const idxExport = result.dts.body.indexOf('export declare class EButton');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxExport).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxExport);
  });
});

describe('generateDomModule — symbols', () => {
  const SPAN = { column: 0, endColumn: 10, endLine: 1, line: 1 };
  const input: AdapterInput = {
    blocks: [
      {
        className: 'Button-abc',
        elements: [{ className: 'Icon-def', name: 'Icon', span: SPAN }],
        hasRequiredParams: false,
        name: 'Button',
        params: [
          {
            camelName: 'theme',
            enumName: 'Theme',
            optional: true,
            span: SPAN,
            type: 'enum',
          },
        ],
        span: SPAN,
      },
    ],
    enums: { Theme: ['light', 'dark'] },
    filePath: 'test/Button.ecss',
  };
  const result = generateDomModule(input, { prefix: 'E' });

  it('registers EButton symbol mapped to the @block span', () => {
    const sym = result.symbols?.find(
      (entry) => entry.name === 'EButton' && !entry.containerName,
    );
    expect(sym).toBeDefined();
    expect(sym?.span).toEqual(SPAN);
  });

  it('registers param fields under the base ButtonParams interface name', () => {
    const theme = result.symbols?.find(
      (entry) =>
        entry.name === 'theme' && entry.containerName === 'ButtonParams',
    );
    expect(theme).toBeDefined();
  });
});

describe('generateDomModule — multi-block file', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc',
        elements: [{ className: 'Icon-def', name: 'Icon', span: SPAN }],
        hasRequiredParams: false,
        name: 'Button',
        params: [],
        span: SPAN,
      },
      {
        className: 'Card-def',
        elements: [{ className: 'Inner-1', name: 'Inner', span: SPAN }],
        hasRequiredParams: false,
        name: 'Card',
        params: [],
        span: SPAN,
      },
    ],
  });
  const result = generateDomModule(input, { prefix: 'E' });

  it('emits both root + element classes for every block', () => {
    expect(result.body).toContain('class _EButton extends EcssBlock');
    expect(result.body).toContain('class _ECard extends EcssBlock');
    expect(result.body).toContain('class _EButtonIcon extends EcssElement');
    expect(result.body).toContain('class _ECardInner extends EcssElement');
  });

  it('emits one `import` statement (deduplicated)', () => {
    // The compiler's `mergeAdapterJs` dedupes; we shouldn't be emitting
    // multiple runtime-imports anyway.
    expect(result.imports.length).toBe(1);
  });

  it('exports both EButton and ECard', () => {
    expect(result.body).toContain('export const EButton = _EButton;');
    expect(result.body).toContain('export const ECard = _ECard;');
  });
});

describe('generateDomModule — empty blocks', () => {
  it('returns no body / no imports / no DTS for an empty .ecss', () => {
    const result = generateDomModule(
      { blocks: [], enums: {}, filePath: 'test/Empty.ecss' },
      { prefix: 'E' },
    );
    expect(result.body).toBe('');
    expect(result.imports).toEqual([]);
    expect(result.dts.body).toBe('');
    expect(result.dts.imports).toEqual([]);
  });
});

describe('generateDomModule — componentNamePrefix', () => {
  it('uses custom prefix in both JS and DTS', () => {
    const result = generateDomModule(makeInput(), { prefix: 'My' });
    expect(result.body).toContain('class _MyButton extends EcssBlock');
    expect(result.body).toContain('export const MyButton = _MyButton;');
    expect(result.dts.body).toContain('export declare class MyButton');
  });
});
