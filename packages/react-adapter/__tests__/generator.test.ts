import type { AdapterInput } from '@ecss/compiler';

import { generateReactModule } from '../src/generator';

const SPAN = { column: 0, endColumn: 0, endLine: 0, line: 0 };

function makeInput(overrides?: Partial<AdapterInput>): AdapterInput {
  return {
    blocks: [
      {
        hasRequiredParams: false,
        name: 'Button',
        className: 'Button-abc123',
        params: [
          {
            camelName: 'theme',
            type: 'enum',
            optional: true,
            enumName: 'Theme',
            span: SPAN,
          },
          {
            camelName: 'isDisabled',
            type: 'boolean',
            optional: true,
            span: SPAN,
          },
        ],
        elements: [],
        span: SPAN,
      },
    ],
    enums: { Theme: ['light', 'dark'] },
    filePath: 'test/Button.ecss',
    ...overrides,
  };
}

describe('generateReactModule — React 19 (native ref)', () => {
  const result = generateReactModule(makeInput(), {
    prefix: 'E',
    reactMajor: 19,
  });

  it('imports createElement (not forwardRef)', () => {
    expect(result.imports).toContain("import { createElement } from 'react';");
    expect(result.imports.join('\n')).not.toContain('forwardRef');
  });

  it('generates root component with ref prop', () => {
    expect(result.body).toContain('ref,');
    expect(result.body).toContain('blocks.Button(params)');
    expect(result.body).toContain('r.class +');
    expect(result.body).toContain('...r.cssVariables');
    expect(result.body).toContain('...r.dataAttributes');
  });

  it('uses as prop with div default', () => {
    expect(result.body).toContain("as: Element = 'div'");
    expect(result.body).not.toContain('tagName');
  });

  it('exports EButton', () => {
    expect(result.body).toContain('export const EButton');
  });

  it('does not use forwardRef', () => {
    expect(result.body).not.toContain('forwardRef');
  });
});

describe('generateReactModule — React 18 (forwardRef)', () => {
  const result = generateReactModule(makeInput(), {
    prefix: 'E',
    reactMajor: 18,
  });

  it('imports createElement and forwardRef', () => {
    expect(result.imports).toContain(
      "import { createElement, forwardRef } from 'react';",
    );
  });

  it('uses forwardRef wrapper', () => {
    expect(result.body).toContain('forwardRef(');
    // Arrow function, not named function expression
    expect(result.body).not.toContain('forwardRef(function');
  });

  it('uses as prop with div default inside forwardRef', () => {
    expect(result.body).toContain("as: Element = 'div'");
    expect(result.body).not.toContain('tagName');
  });
});

describe('generateReactModule — componentNamePrefix', () => {
  it('uses custom prefix', () => {
    const result = generateReactModule(makeInput(), {
      prefix: 'My',
      reactMajor: 19,
    });
    expect(result.body).toContain('export const MyButton');
  });
});

describe('generateReactModule — JSDoc on E<Block>', () => {
  it('emits JSDoc before `export declare const E<Block>` when docComment is set', () => {
    const input = makeInput({
      blocks: [
        {
          name: 'Button',
          className: 'Button-abc123',
          docComment: 'Кнопка с поддержкой вариантов и размеров.',
          hasRequiredParams: false,
          params: [],
          elements: [],
          span: SPAN,
        },
      ],
    });
    const result = generateReactModule(input, {
      prefix: 'E',
      reactMajor: 19,
    });
    const idxDoc = result.dts.body.indexOf(
      '/** Кнопка с поддержкой вариантов и размеров. */',
    );
    const idxExport = result.dts.body.indexOf('export declare const EButton');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxExport).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxExport);
  });

  it('does not emit block-level JSDoc before `export declare const` when no docComment is set', () => {
    const result = generateReactModule(makeInput(), {
      prefix: 'E',
      reactMajor: 19,
    });
    const exportIdx = result.dts.body.indexOf('export declare const EButton');
    // Field-level JSDoc on the props type members (`/** HTML tag to render
    // as. */`, `/** ECSS block params. */`) is allowed — it helps hover.
    // What must NOT exist is a JSDoc block immediately preceding the export.
    const sliceBeforeExport = result.dts.body.slice(0, exportIdx).trimEnd();
    expect(sliceBeforeExport.endsWith('*/')).toBe(false);
  });
});

describe('generateReactModule — sub-components (@element)', () => {
  const input = makeInput({
    blocks: [
      {
        hasRequiredParams: false,
        name: 'Button',
        className: 'Button-abc123',
        params: [],
        elements: [
          { name: 'Icon', className: 'Icon-def456', span: SPAN },
          { name: 'Text', className: 'Text-ghi789', span: SPAN },
        ],
        span: SPAN,
      },
    ],
  });

  const result = generateReactModule(input, {
    prefix: 'E',
    reactMajor: 19,
  });

  it('assigns sub-components via Object.assign', () => {
    // Root is _EButton (no "Root" suffix), elements use __ separator
    expect(result.body).toContain('Object.assign(_EButton,');
    expect(result.body).toContain('Icon: _EButton__Icon');
    expect(result.body).toContain('Text: _EButton__Text');
  });

  it('generates element component calling blocks.Button.Icon()', () => {
    expect(result.body).toContain('blocks.Button.Icon()');
    expect(result.body).toContain('blocks.Button.Text()');
  });

  it('element components use as prop with div default', () => {
    // Arrow function with __ separator, no named function expression
    expect(result.body).toMatch(/_EButton__Icon = \(.*as: Element = 'div'/);
    expect(result.body).not.toContain('tagName');
    expect(result.body).not.toContain('function _EButton');
  });

  it('DTS includes sub-component types with as prop', () => {
    expect(result.dts.body).toContain('EButtonIconProps');
    expect(result.dts.body).toContain('EButtonTextProps');
    expect(result.dts.body).toContain('Icon:');
    expect(result.dts.body).toContain('Text:');
    expect(result.dts.body).toContain('as?: TagName;');
    // `tagName` (lowercase) is the prop name some libraries use — we use
    // `as`, so it must never appear (the `TagName` generic is capitalised).
    expect(result.dts.body).not.toContain('tagName');
  });
});

describe('generateReactModule — DTS types', () => {
  it('does NOT generate E{Name}Params (uses base ButtonParams instead)', () => {
    const result = generateReactModule(makeInput(), {
      prefix: 'E',
      reactMajor: 19,
    });
    expect(result.dts.body).not.toContain('EButtonParams');
  });

  it('references ButtonParams (base DTS) in props type', () => {
    const result = generateReactModule(makeInput(), {
      prefix: 'E',
      reactMajor: 19,
    });
    expect(result.dts.body).toContain('params?: ButtonParams');
  });

  it('flips `params?:` to `params:` when block has at least one required param', () => {
    // `hasRequiredParams` is the compiler-derived flag — set to true when
    // any `@param` lacks the `?` suffix. The adapter mirrors it so the
    // user is forced to pass `params` at the call site.
    const input = makeInput({
      blocks: [
        {
          name: 'Button',
          className: 'Button-abc',
          hasRequiredParams: true,
          params: [
            { camelName: 'variant', type: 'enum', optional: false, span: SPAN },
            {
              camelName: 'isDisabled',
              type: 'boolean',
              optional: true,
              span: SPAN,
            },
          ],
          elements: [],
          span: SPAN,
        },
      ],
    });
    const result = generateReactModule(input, { prefix: 'E', reactMajor: 19 });
    expect(result.dts.body).toContain('params: ButtonParams');
    expect(result.dts.body).not.toContain('params?: ButtonParams');
  });
});

describe('generateReactModule — symbols', () => {
  const SPAN = { line: 1, column: 0, endLine: 1, endColumn: 10 };
  const inputWithSpans: AdapterInput = {
    blocks: [
      {
        hasRequiredParams: false,
        name: 'Button',
        className: 'Button-abc123',
        span: SPAN,
        params: [
          {
            camelName: 'theme',
            type: 'enum',
            optional: true,
            enumName: 'Theme',
            span: SPAN,
          },
          {
            camelName: 'isDisabled',
            type: 'boolean',
            optional: true,
            span: SPAN,
          },
        ],
        elements: [{ name: 'Icon', className: 'Icon-def456', span: SPAN }],
      },
    ],
    enums: { Theme: ['light', 'dark'] },
    filePath: 'test/Button.ecss',
  };

  const result = generateReactModule(inputWithSpans, {
    prefix: 'E',
    reactMajor: 19,
  });

  it('registers component name symbol', () => {
    const sym = result.symbols?.find(
      (entry) => entry.name === 'EButton' && !entry.containerName,
    );
    expect(sym).toBeDefined();
    expect(sym?.span).toEqual(SPAN);
  });

  it('does NOT register EButtonParams (navigates to .d.ts cache)', () => {
    const sym = result.symbols?.find(
      (entry) => entry.name === 'EButtonParams' && !entry.containerName,
    );
    expect(sym).toBeUndefined();
  });

  it('registers param field symbols with containerName (navigate to .ecss @param)', () => {
    // containerName matches the BASE DTS interface (ButtonParams), not EButtonParams.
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

  it('does NOT register EButtonIconProps (navigates to .d.ts cache)', () => {
    const sym = result.symbols?.find(
      (entry) => entry.name === 'EButtonIconProps' && !entry.containerName,
    );
    expect(sym).toBeUndefined();
  });
});

describe('generateReactModule — DTS types (continued)', () => {
  it('uses as prop (optional) with div default in DTS', () => {
    const result = generateReactModule(makeInput(), {
      prefix: 'E',
      reactMajor: 19,
    });
    expect(result.dts.body).toContain(
      "<TagName extends keyof JSX.IntrinsicElements = 'div'>",
    );
    expect(result.dts.body).toContain('as?: TagName;');
    expect(result.dts.body).not.toContain('tagName');
  });

  it('imports only JSX from react (no ElementType, no ComponentPropsWithRef)', () => {
    const result = generateReactModule(makeInput(), {
      prefix: 'E',
      reactMajor: 19,
    });
    expect(result.dts.imports!).toContain("import type { JSX } from 'react';");
    expect(result.dts.imports!.join('\n')).not.toContain('ElementType');
    expect(result.dts.imports!.join('\n')).not.toContain(
      'ComponentPropsWithRef',
    );
  });
});

describe('generateReactModule — empty blocks', () => {
  it('returns empty output for no blocks', () => {
    const result = generateReactModule(
      { blocks: [], enums: {}, filePath: 'test/Empty.ecss' },
      { prefix: 'E', reactMajor: 19 },
    );
    expect(result.imports).toHaveLength(0);
    expect(result.body.trim()).toBe('');
  });
});
