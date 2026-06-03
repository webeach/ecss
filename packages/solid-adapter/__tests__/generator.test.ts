import type { AdapterFile, AdapterInput } from '@ecss/compiler';

import { generateSolidModule } from '../src/generator';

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
    filePath: '/proj/src/Button.ecss',
    projectRoot: '/proj',
    ...overrides,
  };
}

function findFile(files: AdapterFile[], relPath: string): AdapterFile {
  const file = files.find((entry) => entry.relPath === relPath);

  if (!file) {
    throw new Error(
      `expected file ${relPath} in [${files.map((file) => file.relPath).join(', ')}]`,
    );
  }

  return file;
}

describe('generateSolidModule — output shape', () => {
  const result = generateSolidModule(makeInput(), { prefix: 'E' });

  it('returns empty body / imports (module-based adapter)', () => {
    expect(result.body).toBe('');
    expect(result.imports).toEqual([]);
  });

  it('emits files for root component + index.js', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual(['EButton.jsx', 'index.js']);
  });

  it('contributes DTS import for the Solid JSX namespace', () => {
    // Only `JSX` — the export is a generic function signature (not
    // `Component<P>`) so `TagName` is inferred from `as` at the call site.
    expect(result.dts.imports).toContain(
      "import type { JSX } from 'solid-js';",
    );
  });
});

describe('generateSolidModule — root component (with params)', () => {
  const result = generateSolidModule(makeInput(), { prefix: 'E' });
  const root = findFile(result.files!, 'EButton.jsx');

  it('imports Dynamic from solid-js/web for the polymorphic tag', () => {
    expect(root.content).toContain("import { Dynamic } from 'solid-js/web';");
  });

  it('imports the ecssProps runtime helper (reactivity lives there)', () => {
    expect(root.content).toContain(
      "import { ecssProps } from '@ecss/solid-adapter/runtime';",
    );
    // splitProps / createMemo / mergeProps are now inside the helper, not
    // inlined into every generated component.
    expect(root.content).not.toContain('splitProps');
    expect(root.content).not.toContain('createMemo');
  });

  it('imports only `blocks` from `?ecss-base` (no params type — .jsx has no types)', () => {
    expect(root.content).toContain(
      "import { blocks } from '../../../../src/Button.ecss?ecss-base';",
    );
    expect(root.content).not.toContain('type ButtonParams');
  });

  it('renders a single <Dynamic> spreading ecssProps(props, blocks.Button)', () => {
    expect(root.content).toContain(
      'return <Dynamic {...ecssProps(props, blocks.Button)} />;',
    );
  });

  it('emits plain JSX with no TypeScript syntax (types live in the .d.ts)', () => {
    // The component file is `.jsx` — no interface, no prop annotations,
    // no type-only imports. Consumer-facing types come from the ghost
    // `.ecss.d.ts`, so the runtime component carries none.
    expect(root.content).not.toContain('interface');
    expect(root.content).not.toContain(': EButtonProps');
    expect(root.content).not.toContain('JSX.HTMLAttributes');
    expect(root.content).not.toContain('type ');
  });

  it('exports the component as default with an untyped `props` param', () => {
    expect(root.content).toContain('export default function EButton(props) {');
  });
});

describe('generateSolidModule — block without params', () => {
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
    filePath: '/proj/src/Card.ecss',
  });
  const result = generateSolidModule(input, { prefix: 'E' });
  const root = findFile(result.files!, 'ECard.jsx');

  it('passes the bare `blocks.Card` factory to ecssProps (params handled by the helper)', () => {
    expect(root.content).toContain(
      'return <Dynamic {...ecssProps(props, blocks.Card)} />;',
    );
  });

  it('imports only `blocks` from ?ecss-base', () => {
    expect(root.content).toContain(
      "import { blocks } from '../../../../src/Card.ecss?ecss-base';",
    );
    expect(root.content).not.toContain('type CardParams');
  });

  it('emits no params plumbing (no `local.params`)', () => {
    expect(root.content).not.toContain('local.params');
  });
});

describe('generateSolidModule — sub-components (@element)', () => {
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
  const result = generateSolidModule(input, { prefix: 'E' });

  it('emits one .jsx file per element + root + index.js', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual([
      'EButton.jsx',
      'EButtonIcon.jsx',
      'EButtonText.jsx',
      'index.js',
    ]);
  });

  it('element component passes blocks.Button.Icon factory to ecssProps (not the root)', () => {
    const icon = findFile(result.files!, 'EButtonIcon.jsx');
    expect(icon.content).toContain(
      'return <Dynamic {...ecssProps(props, blocks.Button.Icon)} />;',
    );
  });

  it('element component has no params plumbing', () => {
    const icon = findFile(result.files!, 'EButtonIcon.jsx');
    expect(icon.content).not.toContain('local.params');
  });

  it("element component's exported function name matches the file", () => {
    const icon = findFile(result.files!, 'EButtonIcon.jsx');
    expect(icon.content).toContain(
      'export default function EButtonIcon(props) {',
    );
  });

  it('index.js wires sub-components via Object.assign with qualified names', () => {
    const index = findFile(result.files!, 'index.js');
    expect(index.content).toContain(
      'Object.assign(_EButton, { Icon: EButtonIcon, Text: EButtonText })',
    );
  });
});

describe('generateSolidModule — index.js', () => {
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
    ],
  });
  const result = generateSolidModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.js');

  it('imports CSS side-effect from `?ecss&lang.css` (virtual)', () => {
    // vite-plugin-solid uses Vite's standard CSS pipeline — the
    // virtual `?ecss&lang.css` module gets injected as `<style>` at
    // runtime (same as React/Vue), no on-disk `styles.css` needed.
    expect(index.content).toContain(
      "import '../../../../src/Button.ecss?ecss&lang.css';",
    );
  });

  it('re-exports blocks from ?ecss-base', () => {
    expect(index.content).toContain(
      "export { blocks } from '../../../../src/Button.ecss?ecss-base';",
    );
  });

  it('imports root + element via extension-less specifiers', () => {
    expect(index.content).toContain("import _EButton from './EButton';");
    expect(index.content).toContain("import EButtonIcon from './EButtonIcon';");
  });
});

describe('generateSolidModule — DTS', () => {
  const result = generateSolidModule(makeInput(), { prefix: 'E' });

  it('declares generic EButtonProps<TagName> intersected with JSX.IntrinsicElements[TagName]', () => {
    expect(result.dts.body).toContain(
      "type EButtonProps<TagName extends keyof JSX.IntrinsicElements = 'div'> = {",
    );
    expect(result.dts.body).toContain('} & JSX.IntrinsicElements[TagName];');
    expect(result.dts.body).toContain('params?: ButtonParams;');
    expect(result.dts.body).toContain('as?: TagName;');
  });

  it('declares root export as a generic function (TagName inferred from `as`)', () => {
    expect(result.dts.body).toContain(
      "export declare const EButton: <TagName extends keyof JSX.IntrinsicElements = 'div'>(props: EButtonProps<TagName>) => JSX.Element;",
    );
  });

  it('references the base ButtonParams interface (no duplicate)', () => {
    expect(result.dts.body).not.toContain('interface EButtonParams');
  });

  it('flips `params?:` to `params:` when block has at least one required param', () => {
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
      filePath: '/proj/src/Button.ecss',
    });
    const result = generateSolidModule(input, { prefix: 'E' });
    // Required-vs-optional `params` now lives only in the DTS — the `.jsx`
    // runtime component carries no types at all.
    expect(result.dts.body).toContain('params: ButtonParams;');
    expect(result.dts.body).not.toContain('params?: ButtonParams;');
  });
});

describe('generateSolidModule — DTS with elements', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc',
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
  const result = generateSolidModule(input, { prefix: 'E' });

  it('typed root as generic function intersected with sub-component generic functions', () => {
    // Parentheses around the call signature are required so `& { Icon: … }`
    // attaches to the function value, not its `JSX.Element` return type.
    expect(result.dts.body).toContain(
      "export declare const EButton: (<TagName extends keyof JSX.IntrinsicElements = 'div'>(props: EButtonProps<TagName>) => JSX.Element) & {",
    );
    expect(result.dts.body).toContain(
      "Icon: <TagName extends keyof JSX.IntrinsicElements = 'div'>(props: EButtonIconProps<TagName>) => JSX.Element;",
    );
    expect(result.dts.body).toContain(
      "Text: <TagName extends keyof JSX.IntrinsicElements = 'div'>(props: EButtonTextProps<TagName>) => JSX.Element;",
    );
  });

  it('declares per-element generic prop types', () => {
    expect(result.dts.body).toContain(
      "type EButtonIconProps<TagName extends keyof JSX.IntrinsicElements = 'div'> = {",
    );
    expect(result.dts.body).toContain(
      "type EButtonTextProps<TagName extends keyof JSX.IntrinsicElements = 'div'> = {",
    );
  });
});

describe('generateSolidModule — JSDoc on E<Block>', () => {
  it('emits block-level JSDoc before `export declare const` when docComment is set', () => {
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
    const result = generateSolidModule(input, { prefix: 'E' });
    const idxDoc = result.dts.body.indexOf(
      '/** Кнопка с поддержкой вариантов. */',
    );
    const idxExport = result.dts.body.indexOf('export declare const EButton');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxExport).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxExport);
  });
});

describe('generateSolidModule — symbols', () => {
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
    filePath: '/proj/src/Button.ecss',
    projectRoot: '/proj',
  };
  const result = generateSolidModule(input, { prefix: 'E' });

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

describe('generateSolidModule — empty blocks', () => {
  it('returns no files / no imports / no DTS for an empty .ecss', () => {
    const result = generateSolidModule(
      {
        blocks: [],
        enums: {},
        filePath: '/proj/src/Empty.ecss',
        projectRoot: '/proj',
      },
      { prefix: 'E' },
    );
    expect(result.files ?? []).toEqual([]);
    expect(result.dts.body).toBe('');
    expect(result.dts.imports).toEqual([]);
  });
});

describe('generateSolidModule — colliding element names across blocks', () => {
  // Regression: when two blocks in one file share an element name (e.g.
  // both `Test` and `Test2` have a `Text` element), the merged index.js
  // must use qualified local import names so the two imports don't
  // redeclare the same id.
  const input = makeInput({
    blocks: [
      {
        className: 'Test-abc',
        elements: [
          { className: 'Inner-1', name: 'Inner', span: SPAN },
          { className: 'Text-1', name: 'Text', span: SPAN },
        ],
        hasRequiredParams: false,
        name: 'Test',
        params: [],
        span: SPAN,
      },
      {
        className: 'Test2-def',
        elements: [{ className: 'Text-2', name: 'Text', span: SPAN }],
        hasRequiredParams: false,
        name: 'Test2',
        params: [],
        span: SPAN,
      },
    ],
    filePath: '/proj/src/Test.ecss',
  });
  const result = generateSolidModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.js');

  it('imports each `Text` under a uniquely-qualified local name', () => {
    expect(index.content).toContain("import ETestText from './ETestText';");
    expect(index.content).toContain("import ETest2Text from './ETest2Text';");
  });

  it('exports both blocks with proper alias mapping', () => {
    expect(index.content).toContain(
      'Object.assign(_ETest, { Inner: ETestInner, Text: ETestText })',
    );
    expect(index.content).toContain(
      'Object.assign(_ETest2, { Text: ETest2Text })',
    );
  });
});

describe('generateSolidModule — @element named "Root"', () => {
  // Regression: the root component used to be imported as `${name}Root`
  // (`EButtonRoot`), which collides with an `@element Root` whose alias is
  // also `${name}${elementName}` = `EButtonRoot`. The root now uses a
  // leading-underscore alias (`_EButton`) so the two never clash.
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc',
        elements: [{ className: 'Root-1', name: 'Root', span: SPAN }],
        hasRequiredParams: false,
        name: 'Button',
        params: [],
        span: SPAN,
      },
    ],
    filePath: '/proj/src/Button.ecss',
  });
  const result = generateSolidModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.js');

  it('aliases the root as `_EButton` (not `EButtonRoot`)', () => {
    expect(index.content).toContain("import _EButton from './EButton';");
    expect(index.content).not.toContain("import EButtonRoot from './EButton';");
  });

  it('imports the `Root` element under its own non-colliding alias', () => {
    expect(index.content).toContain("import EButtonRoot from './EButtonRoot';");
    expect(index.content).toContain(
      'Object.assign(_EButton, { Root: EButtonRoot })',
    );
  });
});

describe('generateSolidModule — multiple blocks in one file', () => {
  const input = makeInput({
    blocks: [
      {
        className: 'Button-abc',
        elements: [],
        hasRequiredParams: false,
        name: 'Button',
        params: [],
        span: SPAN,
      },
      {
        className: 'Card-def',
        elements: [],
        hasRequiredParams: false,
        name: 'Card',
        params: [],
        span: SPAN,
      },
    ],
  });
  const result = generateSolidModule(input, { prefix: 'E' });

  it('produces one .jsx per block + a single merged index.js', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual(['EButton.jsx', 'ECard.jsx', 'index.js']);
  });

  it('merged index.js exports both EButton and ECard', () => {
    const index = findFile(result.files!, 'index.js');
    expect(index.content).toContain('export const EButton');
    expect(index.content).toContain('export const ECard');
  });
});

describe('generateSolidModule — componentNamePrefix', () => {
  it('uses custom prefix', () => {
    const result = generateSolidModule(makeInput(), { prefix: 'My' });
    const root = findFile(result.files!, 'MyButton.jsx');
    expect(root.content).toContain('export default function MyButton(');
  });
});

describe('generateSolidModule — nested source paths', () => {
  it('computes correct relative specifier for nested @ecss source', () => {
    const result = generateSolidModule(
      {
        blocks: [
          {
            className: 'Button-abc',
            elements: [],
            hasRequiredParams: false,
            name: 'Button',
            params: [],
            span: SPAN,
          },
        ],
        enums: {},
        filePath: '/proj/src/ui/forms/Button.ecss',
        projectRoot: '/proj',
      },
      { prefix: 'E' },
    );
    const root = findFile(result.files!, 'EButton.jsx');
    // Generated at .ecss/solid/src/ui/forms/Button.ecss/EButton.jsx
    // Source at      src/ui/forms/Button.ecss
    // → ../../../../../../src/ui/forms/Button.ecss
    expect(root.content).toContain(
      "from '../../../../../../src/ui/forms/Button.ecss?ecss-base';",
    );
  });
});
