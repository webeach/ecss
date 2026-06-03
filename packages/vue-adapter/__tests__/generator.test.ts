import type { AdapterInput } from '@ecss/compiler';

import { generateVueModule } from '../src/generator';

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

describe('generateVueModule — root component', () => {
  const result = generateVueModule(makeInput(), { prefix: 'E' });

  it("imports h from 'vue'", () => {
    expect(result.imports).toContain("import { h } from 'vue';");
  });

  it('emits a functional component that calls blocks.Button(props.params)', () => {
    expect(result.body).toContain('blocks.Button(props.params)');
    expect(result.body).toContain("return h(props.as ?? 'div'");
    expect(result.body).toContain('class: r.class');
    expect(result.body).toContain('style: r.cssVariables');
    expect(result.body).toContain('...r.dataAttributes');
    expect(result.body).toContain('slots.default?.()');
  });

  it('declares props array with as and params', () => {
    expect(result.body).toContain("_EButton.props = ['as', 'params']");
  });

  it('exports EButton as the internal component', () => {
    expect(result.body).toContain('export const EButton = _EButton;');
  });
});

describe('generateVueModule — block without params', () => {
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
  const result = generateVueModule(input, { prefix: 'E' });

  it('calls blocks.Card() without passing params', () => {
    expect(result.body).toContain('blocks.Card()');
    expect(result.body).not.toContain('blocks.Card(props.params)');
  });

  it("declares props array with only ['as']", () => {
    expect(result.body).toContain("_ECard.props = ['as'];");
  });
});

describe('generateVueModule — componentNamePrefix', () => {
  it('uses custom prefix', () => {
    const result = generateVueModule(makeInput(), { prefix: 'My' });
    expect(result.body).toContain('export const MyButton');
    expect(result.body).toContain('const _MyButton = (props');
  });
});

describe('generateVueModule — JSDoc on E<Block>', () => {
  it('emits JSDoc before `export declare const E<Block>` when docComment is set', () => {
    const input = makeInput({
      blocks: [
        {
          className: 'Button-abc123',
          docComment: 'Кнопка с поддержкой вариантов и размеров.',
          elements: [],
          hasRequiredParams: false,
          name: 'Button',
          params: [],
          span: SPAN,
        },
      ],
    });
    const result = generateVueModule(input, { prefix: 'E' });
    const idxDoc = result.dts.body.indexOf(
      '/** Кнопка с поддержкой вариантов и размеров. */',
    );
    const idxExport = result.dts.body.indexOf('export declare const EButton');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxExport).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxExport);
  });

  it('does not emit block-level JSDoc before `export declare const` when no docComment is set', () => {
    const result = generateVueModule(makeInput(), { prefix: 'E' });
    const exportIdx = result.dts.body.indexOf('export declare const EButton');
    // Field-level JSDoc on EButtonProps members is allowed (it helps hover);
    // what must NOT exist is a JSDoc block immediately preceding the export.
    const sliceBeforeExport = result.dts.body.slice(0, exportIdx).trimEnd();
    expect(sliceBeforeExport.endsWith('*/')).toBe(false);
  });
});

describe('generateVueModule — sub-components (@element)', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc123',
        elements: [
          { className: 'Icon-def456', name: 'Icon', span: SPAN },
          { className: 'Text-ghi789', name: 'Text', span: SPAN },
        ],
        hasRequiredParams: false,
        name: 'Button',
        params: [],
        span: SPAN,
      },
    ],
  });
  const result = generateVueModule(input, { prefix: 'E' });

  it('assigns sub-components via Object.assign', () => {
    expect(result.body).toContain('Object.assign(_EButton,');
    expect(result.body).toContain('Icon: _EButton__Icon');
    expect(result.body).toContain('Text: _EButton__Text');
  });

  it('generates element component calling blocks.Button.Icon()', () => {
    expect(result.body).toContain('blocks.Button.Icon()');
    expect(result.body).toContain('blocks.Button.Text()');
  });

  it("element component declares props array with only ['as']", () => {
    expect(result.body).toContain("_EButton__Icon.props = ['as'];");
    expect(result.body).toContain("_EButton__Text.props = ['as'];");
  });

  it('DTS exposes sub-components via intersection of generic-functional types', () => {
    // The root is exported as a generic function rather than as
    // `FunctionalComponent<P>` — that type doesn't carry a generic param
    // forward into vue-tsc's template prop-checking step (so
    // `<EButton as="a" href="…">` wouldn't narrow `href` under `<a>`).
    expect(result.dts.body).toContain(
      "export declare const EButton: (<TagName extends keyof IntrinsicElementAttributes = 'div'>(props: EButtonProps<TagName> & IntrinsicElementAttributes[TagName]) => VNode) & {",
    );
    expect(result.dts.body).toContain(
      "Icon: <TagName extends keyof IntrinsicElementAttributes = 'div'>(props: EButtonIconProps<TagName> & IntrinsicElementAttributes[TagName]) => VNode;",
    );
    expect(result.dts.body).toContain(
      "Text: <TagName extends keyof IntrinsicElementAttributes = 'div'>(props: EButtonTextProps<TagName> & IntrinsicElementAttributes[TagName]) => VNode;",
    );
  });
});

describe('generateVueModule — DTS types', () => {
  it("imports IntrinsicElementAttributes + VNode types from 'vue'", () => {
    const result = generateVueModule(makeInput(), { prefix: 'E' });
    expect(result.dts.imports).toContain(
      "import type { IntrinsicElementAttributes, VNode } from 'vue';",
    );
  });

  it('references base ButtonParams interface (no duplicate E{Name}Params)', () => {
    const result = generateVueModule(makeInput(), { prefix: 'E' });
    expect(result.dts.body).toContain('params?: ButtonParams;');
    expect(result.dts.body).not.toContain('interface EButtonParams');
  });

  it('declares generic EButtonProps<TagName> with `as?: TagName` and `params?: ButtonParams`', () => {
    const result = generateVueModule(makeInput(), { prefix: 'E' });
    expect(result.dts.body).toContain(
      "interface EButtonProps<TagName extends keyof IntrinsicElementAttributes = 'div'> {",
    );
    expect(result.dts.body).toContain('as?: TagName;');
  });

  it('declares root export as a generic function intersected with IntrinsicElementAttributes[TagName]', () => {
    const result = generateVueModule(makeInput(), { prefix: 'E' });
    expect(result.dts.body).toContain(
      "export declare const EButton: <TagName extends keyof IntrinsicElementAttributes = 'div'>(props: EButtonProps<TagName> & IntrinsicElementAttributes[TagName]) => VNode;",
    );
  });

  it('flips `params?:` to `params:` when block has at least one required param', () => {
    const input = makeInput({
      blocks: [
        {
          name: 'Button',
          className: 'Button-abc',
          hasRequiredParams: true,
          params: [
            { camelName: 'variant', optional: false, span: SPAN, type: 'enum' },
          ],
          elements: [],
          span: SPAN,
        },
      ],
    });
    const result = generateVueModule(input, { prefix: 'E' });
    expect(result.dts.body).toContain('params: ButtonParams');
    expect(result.dts.body).not.toContain('params?: ButtonParams');
  });
});

describe('generateVueModule — symbols', () => {
  const SPAN = { column: 0, endColumn: 10, endLine: 1, line: 1 };
  const inputWithSpans: AdapterInput = {
    blocks: [
      {
        className: 'Button-abc123',
        elements: [{ className: 'Icon-def456', name: 'Icon', span: SPAN }],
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
  };

  const result = generateVueModule(inputWithSpans, { prefix: 'E' });

  it('registers component name symbol', () => {
    const symbol = result.symbols?.find(
      (entry) => entry.name === 'EButton' && !entry.containerName,
    );
    expect(symbol).toBeDefined();
    expect(symbol?.span).toEqual(SPAN);
  });

  it('registers param field symbols with containerName matching ButtonParams', () => {
    const theme = result.symbols?.find(
      (entry) =>
        entry.name === 'theme' && entry.containerName === 'ButtonParams',
    );
    expect(theme).toBeDefined();

    const isDisabled = result.symbols?.find(
      (entry) =>
        entry.name === 'isDisabled' && entry.containerName === 'ButtonParams',
    );
    expect(isDisabled).toBeDefined();
  });

  it('does NOT register EButtonProps / EButtonIconProps (navigate to .d.ts cache)', () => {
    expect(
      result.symbols?.find(
        (entry) => entry.name === 'EButtonProps' && !entry.containerName,
      ),
    ).toBeUndefined();
    expect(
      result.symbols?.find(
        (entry) => entry.name === 'EButtonIconProps' && !entry.containerName,
      ),
    ).toBeUndefined();
  });
});

describe('generateVueModule — empty blocks', () => {
  it('returns empty output for no blocks', () => {
    const result = generateVueModule(
      { blocks: [], enums: {}, filePath: 'test/Empty.ecss' },
      { prefix: 'E' },
    );
    expect(result.imports).toHaveLength(0);
    expect(result.body.trim()).toBe('');
  });
});
