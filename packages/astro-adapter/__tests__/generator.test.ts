import type { AdapterFile, AdapterInput } from '@ecss/compiler';

import { generateAstroModule } from '../src/generator';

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

describe('generateAstroModule — output shape', () => {
  const result = generateAstroModule(makeInput(), { prefix: 'E' });

  it('returns empty body / imports (module-based adapter)', () => {
    expect(result.body).toBe('');
    expect(result.imports).toEqual([]);
  });

  it('emits files for root component + index.astro', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual(['EButton.astro', 'index.astro']);
  });

  it('does not contribute any DTS imports (Astro types stay local)', () => {
    // Astro components have no public typed return shape; we expose them
    // as `(props?: Props) => any` so the DTS doesn't need to import
    // anything framework-specific (unlike `Component<P>` from svelte).
    expect(result.dts.imports).toEqual([]);
  });
});

describe('generateAstroModule — root component (with params)', () => {
  const result = generateAstroModule(makeInput(), { prefix: 'E' });
  const root = findFile(result.files!, 'EButton.astro');

  it('starts and ends with --- frontmatter fences', () => {
    expect(root.content.trimStart().startsWith('---')).toBe(true);
    // Two `---` delimiters total (open + close).
    const fenceCount = (root.content.match(/^---$/gm) ?? []).length;
    expect(fenceCount).toBe(2);
  });

  it('imports blocks + ButtonParams from `?ecss-base` (not bare `.ecss`)', () => {
    expect(root.content).toContain(
      "import { blocks, type ButtonParams } from '../../../../src/Button.ecss?ecss-base';",
    );
  });

  it('does NOT import CSS in per-block .astro (CSS lives in index.astro)', () => {
    // The shared `index.astro` barrel pulls in the on-disk `./styles.css`
    // once per source `.ecss`; per-block files don't need it.
    expect(root.content).not.toContain('?ecss&lang.css');
    expect(root.content).not.toContain('styles.css');
  });

  it('declares Props interface with params / as / class / style + index signature', () => {
    expect(root.content).toContain('interface Props {');
    expect(root.content).toContain('params?: ButtonParams;');
    expect(root.content).toContain('as?: keyof HTMLElementTagNameMap;');
    expect(root.content).toContain('class?: string;');
    expect(root.content).toContain('style?: string;');
    expect(root.content).toContain('[key: string]: any;');
  });

  it('destructures Astro.props with extraClass / extraStyle aliases for merging', () => {
    expect(root.content).toContain(
      "{ params, as: Tag = 'div', class: extraClass, style: extraStyle, ...rest }",
    );
    expect(root.content).toContain('Astro.props as Props;');
  });

  it('merges attrs once per render via mergeEcssAttrs (no reactivity)', () => {
    // Astro is server-rendered — the merge runs once per request / build,
    // no `$derived` / `useMemo` machinery needed.
    expect(root.content).toContain(
      'const attrs = mergeEcssAttrs(blocks.Button(params), extraClass, extraStyle);',
    );
  });

  it('imports the mergeEcssAttrs runtime helper', () => {
    expect(root.content).toContain(
      "import { mergeEcssAttrs } from '@ecss/astro-adapter/runtime';",
    );
  });

  it('delegates class/style/data merge to mergeEcssAttrs (no inline string-building)', () => {
    expect(root.content).not.toContain('const classAttr');
    expect(root.content).not.toContain('const styleAttr');
    expect(root.content).not.toContain('Object.entries(r.cssVariables)');
  });

  it('renders via dynamic <Tag> spreading the merged attrs then rest', () => {
    expect(root.content).toContain('<Tag {...attrs} {...rest}>');
    expect(root.content).toContain('<slot />');
    expect(root.content).toContain('</Tag>');
    // No more separate class/style bindings or raw dataAttributes spread.
    expect(root.content).not.toContain('class={classAttr}');
    expect(root.content).not.toContain('{...r.dataAttributes}');
  });
});

describe('generateAstroModule — block without params', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });
  const root = findFile(result.files!, 'ECard.astro');

  it('omits params from Astro.props destructure', () => {
    expect(root.content).toContain(
      "{ as: Tag = 'div', class: extraClass, style: extraStyle, ...rest }",
    );
    expect(root.content).not.toContain('params,');
  });

  it('calls blocks.Card() without arguments', () => {
    expect(root.content).toContain(
      'mergeEcssAttrs(blocks.Card(), extraClass, extraStyle)',
    );
    expect(root.content).not.toContain('blocks.Card(params)');
  });

  it('imports only `blocks` (no params type) from ?ecss-base', () => {
    expect(root.content).toContain(
      "import { blocks } from '../../../../src/Card.ecss?ecss-base';",
    );
    expect(root.content).not.toContain('type CardParams');
  });

  it('omits the params? field from Props interface', () => {
    expect(root.content).toContain('interface Props {');
    expect(root.content).not.toContain('params?:');
  });
});

describe('generateAstroModule — sub-components (@element)', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });

  it('emits one .astro file per element + root + index.astro', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual([
      'EButton.astro',
      'EButtonIcon.astro',
      'EButtonText.astro',
      'index.astro',
    ]);
  });

  it('element component calls blocks.Button.Icon() (not the root)', () => {
    const icon = findFile(result.files!, 'EButtonIcon.astro');
    expect(icon.content).toContain(
      'const attrs = mergeEcssAttrs(blocks.Button.Icon(), extraClass, extraStyle);',
    );
  });

  it('element component does NOT import CSS (handled by index.astro)', () => {
    const icon = findFile(result.files!, 'EButtonIcon.astro');
    expect(icon.content).not.toContain('?ecss&lang.css');
    expect(icon.content).not.toContain('styles.css');
  });

  it('element component has no params prop', () => {
    const icon = findFile(result.files!, 'EButtonIcon.astro');
    expect(icon.content).not.toContain('params');
    expect(icon.content).toContain(
      "{ as: Tag = 'div', class: extraClass, style: extraStyle, ...rest }",
    );
  });

  it('index.astro wires sub-components via Object.assign with qualified names', () => {
    const index = findFile(result.files!, 'index.astro');
    expect(index.content).toContain(
      'Object.assign(_EButton, { Icon: EButtonIcon, Text: EButtonText })',
    );
  });
});

describe('generateAstroModule — index.astro', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.astro');

  it('is wrapped in --- frontmatter fences (no template body)', () => {
    // The barrel `index.astro` is a re-export module — Astro still
    // requires the `---` fences for the frontmatter to be parsed.
    const fenceCount = (index.content.match(/^---$/gm) ?? []).length;
    expect(fenceCount).toBe(2);
    expect(index.content.trimStart().startsWith('---')).toBe(true);
  });

  it('imports CSS via local `./styles.css` (real on-disk file, not virtual)', () => {
    // Astro's dev-mode CSS collector drops virtual `?ecss&lang.css`
    // modules. The vite-plugin writes a real `styles.css` next to the
    // generated `.astro` files so a literal `.css` import works.
    expect(index.content).toContain("import './styles.css';");
    expect(index.content).not.toContain('?ecss&lang.css');
  });

  it('re-exports blocks from ?ecss-base', () => {
    expect(index.content).toContain(
      "export { blocks } from '../../../../src/Button.ecss?ecss-base';",
    );
  });

  it('imports root + element .astro files under qualified local names', () => {
    expect(index.content).toContain("import _EButton from './EButton.astro';");
    expect(index.content).toContain(
      "import EButtonIcon from './EButtonIcon.astro';",
    );
  });
});

describe('generateAstroModule — DTS', () => {
  const result = generateAstroModule(makeInput(), { prefix: 'E' });

  it('declares EButtonProps interface with params / as / index signature', () => {
    expect(result.dts.body).toContain('interface EButtonProps {');
    expect(result.dts.body).toContain('params?: ButtonParams;');
    expect(result.dts.body).toContain('as?: keyof HTMLElementTagNameMap;');
    expect(result.dts.body).toContain('[key: string]: any;');
  });

  it('declares root export as Astro factory function', () => {
    // Astro components have no public runtime type — we expose them as
    // `(props?: Props) => any` for prop autocompletion without coupling
    // to Astro internals.
    expect(result.dts.body).toContain(
      'export declare const EButton: (props?: EButtonProps) => any;',
    );
  });

  it('references the base ButtonParams interface (no duplicate EButtonParams)', () => {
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
    const result = generateAstroModule(input, { prefix: 'E' });
    expect(result.dts.body).toContain('params: ButtonParams;');
    expect(result.dts.body).not.toContain('params?: ButtonParams;');
    const root = findFile(result.files!, 'EButton.astro');
    expect(root.content).toContain('params: ButtonParams;');
    expect(root.content).not.toContain('params?: ButtonParams;');
  });
});

describe('generateAstroModule — DTS with elements', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });

  it('typed root as ((props) => any) & { Icon: (...) => any; Text: (...) => any }', () => {
    expect(result.dts.body).toContain(
      'export declare const EButton: ((props?: EButtonProps) => any) & {',
    );
    expect(result.dts.body).toContain(
      'Icon: (props?: EButtonIconProps) => any;',
    );
    expect(result.dts.body).toContain(
      'Text: (props?: EButtonTextProps) => any;',
    );
  });

  it('declares per-element prop interfaces', () => {
    expect(result.dts.body).toContain('interface EButtonIconProps {');
    expect(result.dts.body).toContain('interface EButtonTextProps {');
  });
});

describe('generateAstroModule — JSDoc on E<Block>', () => {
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
    const result = generateAstroModule(input, { prefix: 'E' });
    const idxDoc = result.dts.body.indexOf(
      '/** Кнопка с поддержкой вариантов. */',
    );
    const idxExport = result.dts.body.indexOf('export declare const EButton');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxExport).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxExport);
  });
});

describe('generateAstroModule — symbols', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });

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

describe('generateAstroModule — empty blocks', () => {
  it('returns no files / no imports / no DTS for an empty .ecss', () => {
    const result = generateAstroModule(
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

describe('generateAstroModule — colliding element names across blocks', () => {
  // Regression: when two blocks in one file share an element name (e.g.
  // both `Test` and `Test2` have a `Text` element), the merged index.astro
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
  const result = generateAstroModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.astro');

  it('imports each `Text` under a uniquely-qualified local name', () => {
    expect(index.content).toContain(
      "import ETestText from './ETestText.astro';",
    );
    expect(index.content).toContain(
      "import ETest2Text from './ETest2Text.astro';",
    );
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

describe('generateAstroModule — @element named "Root"', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.astro');

  it('aliases the root as `_EButton` (not `EButtonRoot`)', () => {
    expect(index.content).toContain("import _EButton from './EButton.astro';");
    expect(index.content).not.toContain(
      "import EButtonRoot from './EButton.astro';",
    );
  });

  it('imports the `Root` element under its own non-colliding alias', () => {
    expect(index.content).toContain(
      "import EButtonRoot from './EButtonRoot.astro';",
    );
    expect(index.content).toContain(
      'Object.assign(_EButton, { Root: EButtonRoot })',
    );
  });
});

describe('generateAstroModule — multiple blocks in one file', () => {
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
  const result = generateAstroModule(input, { prefix: 'E' });

  it('produces one .astro per block + a single merged index.astro', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual(['EButton.astro', 'ECard.astro', 'index.astro']);
  });

  it('merged index.astro exports both EButton and ECard', () => {
    const index = findFile(result.files!, 'index.astro');
    expect(index.content).toContain('export const EButton');
    expect(index.content).toContain('export const ECard');
  });
});

describe('generateAstroModule — componentNamePrefix', () => {
  it('uses custom prefix', () => {
    const result = generateAstroModule(makeInput(), { prefix: 'My' });
    const root = findFile(result.files!, 'MyButton.astro');
    expect(root).toBeDefined();
  });
});

describe('generateAstroModule — nested source paths', () => {
  it('computes correct relative specifier for nested @ecss source', () => {
    const result = generateAstroModule(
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
    const root = findFile(result.files!, 'EButton.astro');
    // Generated at .ecss/astro/src/ui/forms/Button.ecss/EButton.astro
    // Source at      src/ui/forms/Button.ecss
    // → ../../../../../../src/ui/forms/Button.ecss
    expect(root.content).toContain(
      "from '../../../../../../src/ui/forms/Button.ecss?ecss-base';",
    );
  });
});
