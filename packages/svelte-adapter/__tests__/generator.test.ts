import type { AdapterFile, AdapterInput } from '@ecss/compiler';

import { generateSvelteModule } from '../src/generator';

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

describe('generateSvelteModule — output shape', () => {
  const result = generateSvelteModule(makeInput(), { prefix: 'E' });

  it('returns empty body / imports (module-based adapter)', () => {
    expect(result.body).toBe('');
    expect(result.imports).toEqual([]);
  });

  it('emits files for root component + index.ts', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual(['EButton.svelte', 'index.ts']);
  });

  it('contributes DTS imports for Component, Snippet, HTMLAttributes, and SvelteHTMLElements', () => {
    // `HTMLAttributes` is consumed by the lightweight `_AllSvelteHTMLAttrs`
    // helper. `SvelteHTMLElements` is referenced from each per-block
    // Props interface via `as?: keyof SvelteHTMLElements`.
    expect(result.dts.imports).toContain(
      "import type { Component, Snippet } from 'svelte';",
    );
    expect(result.dts.imports).toContain(
      "import type { HTMLAttributes, SvelteHTMLElements } from 'svelte/elements';",
    );
  });

  it('emits a lightweight _AllSvelteHTMLAttrs helper once at the top of the DTS body', () => {
    // Lightweight by design: `HTMLAttributes<HTMLElement>` (typed
    // common attrs + events) plus a `[key: string]: any` escape hatch
    // for tag-specific attrs like `type` / `href`. Avoids
    // `UnionToIntersection<SvelteHTMLElements[keyof SvelteHTMLElements]>`,
    // which intersected ~140 per-tag interfaces and was prohibitively
    // expensive for tsc / svelte-check.
    expect(result.dts.body).toContain(
      'type _AllSvelteHTMLAttrs = HTMLAttributes<HTMLElement> & { [key: string]: any };',
    );
    // No UnionToIntersection trickery should be left in the output.
    expect(result.dts.body).not.toContain('_UnionToIntersection');
    // The helper is emitted exactly once, regardless of how many blocks
    // the file has — sanity-check by counting.
    expect(
      (result.dts.body.match(/type _AllSvelteHTMLAttrs/g) ?? []).length,
    ).toBe(1);
  });
});

describe('generateSvelteModule — root component (with params)', () => {
  const result = generateSvelteModule(makeInput(), { prefix: 'E' });
  const root = findFile(result.files!, 'EButton.svelte');

  it('imports blocks + ButtonParams from `?ecss-base` (not bare `.ecss`)', () => {
    expect(root.content).toContain(
      "import { blocks, type ButtonParams } from '../../../../src/Button.ecss?ecss-base';",
    );
  });

  it('uses Svelte 5 runes — $props and a single $derived attrs', () => {
    expect(root.content).toContain('$props()');
    expect(root.content).toContain(
      'const attrs = $derived(mergeEcssAttrs(blocks.Button(params), extraClass, extraStyle));',
    );
  });

  it('imports the mergeEcssAttrs runtime helper', () => {
    expect(root.content).toContain(
      "import { mergeEcssAttrs } from '@ecss/svelte-adapter/runtime';",
    );
  });

  it('renders via <svelte:element> spreading the merged attrs then rest', () => {
    expect(root.content).toContain('<svelte:element');
    expect(root.content).toContain('this={Tag}');
    // The single `attrs` object (class + style strings + spread data-*)
    // is spread before `{...rest}` so consumer-passed HTML attributes
    // still win over a colliding data-attr.
    expect(root.content).toContain('{...attrs} {...rest}');
    // No more separate class/style bindings or raw dataAttributes spread.
    expect(root.content).not.toContain('class={classAttr}');
    expect(root.content).not.toContain('{...r.dataAttributes}');
  });

  it('extracts consumer class/style into extraClass / extraStyle for merging', () => {
    expect(root.content).toContain('class: extraClass, style: extraStyle');
  });

  it('delegates class/style/data merge to mergeEcssAttrs (no inline string-building)', () => {
    expect(root.content).toContain(
      'mergeEcssAttrs(blocks.Button(params), extraClass, extraStyle)',
    );
    // The old inline derivation is gone.
    expect(root.content).not.toContain('const classAttr');
    expect(root.content).not.toContain('const styleAttr');
    expect(root.content).not.toContain('Object.entries(r.cssVariables)');
  });

  it('forwards default slot via {@render children?.()}', () => {
    expect(root.content).toContain('{@render children?.()}');
  });

  it("defaults `as` to 'div' (cast via `'div' as TagName` to satisfy the script's generic)", () => {
    expect(root.content).toContain("Tag = ('div' as TagName)");
  });
});

describe('generateSvelteModule — block without params', () => {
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
  const result = generateSvelteModule(input, { prefix: 'E' });
  const root = findFile(result.files!, 'ECard.svelte');

  it('omits params from $props destructure', () => {
    expect(root.content).toContain(
      "{ as: Tag = ('div' as TagName), class: extraClass, style: extraStyle, children, ...rest }",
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
});

describe('generateSvelteModule — sub-components (@element)', () => {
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
  const result = generateSvelteModule(input, { prefix: 'E' });

  it('emits one .svelte file per element + root + index.ts', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual([
      'EButton.svelte',
      'EButtonIcon.svelte',
      'EButtonText.svelte',
      'index.ts',
    ]);
  });

  it('element component calls blocks.Button.Icon() (not the root)', () => {
    const icon = findFile(result.files!, 'EButtonIcon.svelte');
    expect(icon.content).toContain(
      'const attrs = $derived(mergeEcssAttrs(blocks.Button.Icon(), extraClass, extraStyle));',
    );
  });

  it('element component has no params prop', () => {
    const icon = findFile(result.files!, 'EButtonIcon.svelte');
    expect(icon.content).not.toContain('params');
    expect(icon.content).toContain(
      "{ as: Tag = ('div' as TagName), class: extraClass, style: extraStyle, children, ...rest }",
    );
  });

  it('index.ts wires sub-components via Object.assign with qualified names', () => {
    const index = findFile(result.files!, 'index.ts');
    // Local import names are fully qualified (`EButtonIcon`, not `Icon`)
    // so multi-block files with overlapping element names don't collide.
    // The user-facing alias is the property name (`Icon:`).
    expect(index.content).toContain(
      'Object.assign(_EButton, { Icon: EButtonIcon, Text: EButtonText })',
    );
  });
});

describe('generateSvelteModule — index.ts', () => {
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
  const result = generateSvelteModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.ts');

  it('imports CSS side-effect from the source ?ecss&lang.css', () => {
    expect(index.content).toContain(
      "import '../../../../src/Button.ecss?ecss&lang.css';",
    );
  });

  it('re-exports blocks from ?ecss-base', () => {
    expect(index.content).toContain(
      "export { blocks } from '../../../../src/Button.ecss?ecss-base';",
    );
  });

  it('imports root + element .svelte files under qualified local names', () => {
    expect(index.content).toContain("import _EButton from './EButton.svelte';");
    expect(index.content).toContain(
      "import EButtonIcon from './EButtonIcon.svelte';",
    );
  });
});

describe('generateSvelteModule — DTS', () => {
  const result = generateSvelteModule(makeInput(), { prefix: 'E' });

  it('declares EButtonProps interface extending _AllSvelteHTMLAttrs', () => {
    // Extending the union-flattened HTMLAttributes lets consumers pass
    // `type`/`href`/`value`/etc. on `<EButton>` regardless of the chosen
    // `as`. Per-tag narrowing isn't done at the DTS level — see the
    // doc-comment on `emitBlockDts` for the limitation around svelte-
    // check's template prop-check step.
    expect(result.dts.body).toContain(
      'interface EButtonProps extends _AllSvelteHTMLAttrs {',
    );
    expect(result.dts.body).toContain('params?: ButtonParams;');
    expect(result.dts.body).toContain('as?: keyof SvelteHTMLElements;');
    expect(result.dts.body).toContain('children?: Snippet;');
  });

  it('declares root export as Svelte 5 Component<EButtonProps>', () => {
    expect(result.dts.body).toContain(
      'export declare const EButton: Component<EButtonProps>',
    );
  });

  it('references the base ButtonParams interface (no duplicate)', () => {
    expect(result.dts.body).not.toContain('interface EButtonParams');
  });

  it('flips `params?:` to `params:` when block has at least one required param', () => {
    const input = makeInput({
      blocks: [
        {
          name: 'Button',
          className: 'Button-abc',
          hasRequiredParams: true,
          params: [
            {
              camelName: 'variant',
              type: 'enum',
              optional: false,
              span: SPAN,
            },
          ],
          elements: [],
          span: SPAN,
        },
      ],
      filePath: '/proj/src/Button.ecss',
    });
    const result = generateSvelteModule(input, { prefix: 'E' });
    expect(result.dts.body).toContain('params: ButtonParams;');
    expect(result.dts.body).not.toContain('params?: ButtonParams;');

    // The same change must propagate into the generated `EButton.svelte`
    // — its inline Props type drives `let { params, ... } = $props()` and
    // svelte-check enforces presence at the consumer site.
    const root = result.files!.find(
      (file) => file.relPath === 'EButton.svelte',
    )!;
    expect(root.content).toContain('params: ButtonParams;');
    expect(root.content).not.toContain('params?: ButtonParams;');
  });
});

describe('generateSvelteModule — DTS with elements', () => {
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
  const result = generateSvelteModule(input, { prefix: 'E' });

  it('typed root as Component<Props> & { Icon: Component<...>; Text: Component<...> }', () => {
    expect(result.dts.body).toContain(
      'export declare const EButton: Component<EButtonProps> & {',
    );
    expect(result.dts.body).toContain('Icon: Component<EButtonIconProps>;');
    expect(result.dts.body).toContain('Text: Component<EButtonTextProps>;');
  });

  it('declares per-element prop interfaces extending _AllSvelteHTMLAttrs', () => {
    expect(result.dts.body).toContain(
      'interface EButtonIconProps extends _AllSvelteHTMLAttrs {',
    );
    expect(result.dts.body).toContain(
      'interface EButtonTextProps extends _AllSvelteHTMLAttrs {',
    );
  });
});

describe('generateSvelteModule — JSDoc on E<Block>', () => {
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
    const result = generateSvelteModule(input, { prefix: 'E' });
    const idxDoc = result.dts.body.indexOf(
      '/** Кнопка с поддержкой вариантов. */',
    );
    const idxExport = result.dts.body.indexOf('export declare const EButton');
    expect(idxDoc).toBeGreaterThanOrEqual(0);
    expect(idxExport).toBeGreaterThanOrEqual(0);
    expect(idxDoc).toBeLessThan(idxExport);
  });
});

describe('generateSvelteModule — symbols', () => {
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
  const result = generateSvelteModule(input, { prefix: 'E' });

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

describe('generateSvelteModule — empty blocks', () => {
  it('returns no files / no imports / no DTS for an empty .ecss', () => {
    const result = generateSvelteModule(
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

describe('generateSvelteModule — multiple blocks in one file', () => {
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
  const result = generateSvelteModule(input, { prefix: 'E' });

  it('produces one .svelte per block + a single merged index.ts', () => {
    const relPaths = result.files!.map((file) => file.relPath).sort();
    expect(relPaths).toEqual(['EButton.svelte', 'ECard.svelte', 'index.ts']);
  });

  it('merged index.ts exports both EButton and ECard', () => {
    const index = findFile(result.files!, 'index.ts');
    expect(index.content).toContain('export const EButton');
    expect(index.content).toContain('export const ECard');
  });
});

describe('generateSvelteModule — colliding element names across blocks', () => {
  // Regression: when two blocks in one file share an element name (e.g.
  // both `Test` and `Test2` have a `Text` element), the merged index.ts
  // must use qualified local import names so `import Text from './ETestText.svelte'`
  // and `import Text from './ETest2Text.svelte'` don't redeclare the same id.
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
  const result = generateSvelteModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.ts');

  it('imports each `Text` under a uniquely-qualified local name', () => {
    expect(index.content).toContain(
      "import ETestText from './ETestText.svelte';",
    );
    expect(index.content).toContain(
      "import ETest2Text from './ETest2Text.svelte';",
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

describe('generateSvelteModule — @element named "Root"', () => {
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
  });
  const result = generateSvelteModule(input, { prefix: 'E' });
  const index = findFile(result.files!, 'index.ts');

  it('aliases the root as `_EButton` (not `EButtonRoot`)', () => {
    expect(index.content).toContain("import _EButton from './EButton.svelte';");
    // The old colliding root alias must not appear as the root import.
    expect(index.content).not.toContain(
      "import EButtonRoot from './EButton.svelte';",
    );
  });

  it('imports the `Root` element under its own non-colliding alias', () => {
    expect(index.content).toContain(
      "import EButtonRoot from './EButtonRoot.svelte';",
    );
    expect(index.content).toContain(
      'Object.assign(_EButton, { Root: EButtonRoot })',
    );
  });
});

describe('generateSvelteModule — componentNamePrefix', () => {
  it('uses custom prefix', () => {
    const result = generateSvelteModule(makeInput(), { prefix: 'My' });
    const root = findFile(result.files!, 'MyButton.svelte');
    expect(root).toBeDefined();
  });
});

describe('generateSvelteModule — nested source paths', () => {
  it('computes correct relative specifier for nested @ecss source', () => {
    const result = generateSvelteModule(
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
    const root = findFile(result.files!, 'EButton.svelte');
    // Generated at .ecss/svelte/src/ui/forms/Button.ecss/EButton.svelte
    // Source at      src/ui/forms/Button.ecss
    // → ../../../../../../src/ui/forms/Button.ecss
    expect(root.content).toContain(
      "from '../../../../../../src/ui/forms/Button.ecss?ecss-base';",
    );
  });
});

// ─── Svelte 5 generic-as (current default) ────────────────────────────────────

describe('generateSvelteModule — Svelte 5 generic-as', () => {
  // The default `svelteMajor` is 5, but spell it out explicitly so this
  // describe block stays unambiguous if the default changes later.
  const result = generateSvelteModule(makeInput(), {
    prefix: 'E',
    svelteMajor: 5,
  });
  const root = findFile(result.files!, 'EButton.svelte');

  it('declares <script generics="TagName extends keyof SvelteHTMLElements = \'div\'">', () => {
    // The `generics="..."` attribute is a Svelte 5-only feature picked up
    // by svelte2tsx / svelte-check to expose the component's generic param
    // to consumers. With it, `<EButton as="a" href="…">` narrows `href`
    // under the `<a>` tag and rejects mismatched attrs.
    expect(root.content).toContain(
      `<script lang="ts" generics="TagName extends keyof SvelteHTMLElements = 'div'">`,
    );
  });

  it('imports SvelteHTMLElements type from svelte/elements', () => {
    expect(root.content).toContain(
      `import type { SvelteHTMLElements } from 'svelte/elements';`,
    );
  });

  it('intersects local Props with SvelteHTMLElements[TagName]', () => {
    // The intersection is what propagates per-tag HTML attribute typing
    // into `...rest`. `Props` without the intersection would only allow
    // `as` + params + `class`/`style`/`children` and reject everything
    // else.
    expect(root.content).toContain(`} & SvelteHTMLElements[TagName];`);
  });

  it('declares as?: TagName (the generic) in the Props type', () => {
    expect(root.content).toContain(`as?: TagName;`);
  });

  it('uses runes ($props / $derived) in the component body', () => {
    expect(root.content).toContain('= $props()');
    expect(root.content).toContain(
      '$derived(mergeEcssAttrs(blocks.Button(params), extraClass, extraStyle))',
    );
  });

  it('renders default slot via Svelte 5 snippet syntax', () => {
    expect(root.content).toContain('{@render children?.()}');
    expect(root.content).not.toContain('<slot />');
  });

  it('does NOT use the Svelte 4 event forwarder (events flow through {...rest})', () => {
    // In Svelte 5 `onclick`-style handlers are plain attributes carried by
    // `{...rest}`, so the `svelte/internal` forwarder is neither imported
    // nor applied.
    expect(root.content).not.toContain('use:forwardEvents');
    expect(root.content).not.toContain('createEventForwarder');
    expect(root.content).not.toContain('runtime/svelte4');
  });

  it('element components also use generic-as', () => {
    const inputWithElement = makeInput({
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
    const withElement = generateSvelteModule(inputWithElement, {
      prefix: 'E',
      svelteMajor: 5,
    });
    const icon = findFile(withElement.files!, 'EButtonIcon.svelte');
    expect(icon.content).toContain(
      `<script lang="ts" generics="TagName extends keyof SvelteHTMLElements = 'div'">`,
    );
    expect(icon.content).toContain(`} & SvelteHTMLElements[TagName];`);
  });
});

// ─── Svelte 4 legacy branch ───────────────────────────────────────────────────

describe('generateSvelteModule — Svelte 4 (legacy)', () => {
  const result = generateSvelteModule(makeInput(), {
    prefix: 'E',
    svelteMajor: 4,
  });
  const root = findFile(result.files!, 'EButton.svelte');

  it('uses plain <script lang="ts"> (no `generics="..."` attribute)', () => {
    expect(root.content).toContain(`<script lang="ts">`);
    expect(root.content).not.toContain(`generics="`);
  });

  it('declares generic via $$Generic<keyof SvelteHTMLElements>', () => {
    // `$$Generic` is the Svelte 4 way to declare a component-level
    // generic. The svelte-check / svelte2tsx toolchain recognises it.
    expect(root.content).toContain(
      `type TagName = $$Generic<keyof SvelteHTMLElements>;`,
    );
  });

  it('declares $$Props type intersected with SvelteHTMLElements[TagName]', () => {
    // `$$Props` is Svelte 4's convention for declaring the component's
    // full prop shape — replaces the Svelte 5 generic `Props` type.
    expect(root.content).toContain('type $$Props = {');
    expect(root.content).toContain('} & SvelteHTMLElements[TagName];');
  });

  it('uses `export let` for declared props instead of $props rune', () => {
    expect(root.content).toContain('export let params:');
    expect(root.content).toContain(
      `export let as: TagName = 'div' as TagName;`,
    );
    // `class` is reserved — rebind via `export { extraClass as class }`.
    expect(root.content).toContain('export { extraClass as class };');
    expect(root.content).toContain('export { extraStyle as style };');
    expect(root.content).not.toContain('= $props()');
  });

  it('uses a single $: attrs reactive declaration instead of $derived', () => {
    expect(root.content).toContain(
      '$: attrs = mergeEcssAttrs(blocks.Button(params), extraClass, extraStyle);',
    );
    expect(root.content).not.toContain('$derived(');
    // No more separate r / classAttr / styleAttr reactive bindings.
    expect(root.content).not.toContain('$: classAttr');
    expect(root.content).not.toContain('$: styleAttr');
  });

  it('captures pass-through props via $$restProps', () => {
    // `$$restProps` is Svelte 4's reactive object of every prop NOT
    // explicitly declared via `export let`. Mirrors `...rest` from the
    // Svelte 5 destructure.
    expect(root.content).toContain('$: rest = $$restProps;');
  });

  it('renders default slot via <slot /> (not Svelte 5 snippet syntax)', () => {
    expect(root.content).toContain('<slot />');
    expect(root.content).not.toContain('{@render children?.()}');
  });

  it('still wires Tag onto <svelte:element this={Tag}>', () => {
    // Same template shape as Svelte 5 — `<svelte:element>` exists since
    // Svelte 3, just the script block differs by version.
    expect(root.content).toContain('<svelte:element this={Tag}');
  });

  it('forwards on:* events via use:forwardEvents (Svelte 4 keeps them out of $$restProps)', () => {
    // Imports the forwarder factory from the Svelte-4-only runtime subpath.
    expect(root.content).toContain(
      "import { createEventForwarder } from '@ecss/svelte-adapter/runtime/svelte4';",
    );
    // Captures the component at init (so `get_current_component()` is valid).
    expect(root.content).toContain(
      'const forwardEvents = createEventForwarder();',
    );
    // Applies the action on the rendered element.
    expect(root.content).toContain(
      '<svelte:element this={Tag} use:forwardEvents {...attrs} {...rest}>',
    );
  });

  it('omits params plumbing for blocks without @param', () => {
    const cardModule = generateSvelteModule(
      makeInput({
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
      }),
      { prefix: 'E', svelteMajor: 4 },
    );
    const card = findFile(cardModule.files!, 'ECard.svelte');
    expect(card.content).not.toContain('export let params');
    expect(card.content).toContain(
      '$: attrs = mergeEcssAttrs(blocks.Card(), extraClass, extraStyle);',
    );
  });

  it('flips `export let params: T | undefined` → `export let params: T` when required', () => {
    const buttonModule = generateSvelteModule(
      makeInput({
        blocks: [
          {
            className: 'Button-abc',
            elements: [],
            hasRequiredParams: true,
            name: 'Button',
            params: [
              {
                camelName: 'variant',
                optional: false,
                span: SPAN,
                type: 'enum',
              },
            ],
            span: SPAN,
          },
        ],
      }),
      { prefix: 'E', svelteMajor: 4 },
    );
    const buttonSvelte = findFile(buttonModule.files!, 'EButton.svelte');
    expect(buttonSvelte.content).toContain('export let params: ButtonParams;');
    expect(buttonSvelte.content).not.toContain(
      'export let params: ButtonParams | undefined',
    );
  });

  it('element components also use the legacy syntax', () => {
    const legacyModule = generateSvelteModule(
      makeInput({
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
      }),
      { prefix: 'E', svelteMajor: 4 },
    );
    const icon = findFile(legacyModule.files!, 'EButtonIcon.svelte');
    expect(icon.content).toContain(
      `type TagName = $$Generic<keyof SvelteHTMLElements>;`,
    );
    expect(icon.content).toContain(
      `export let as: TagName = 'div' as TagName;`,
    );
    expect(icon.content).toContain(
      '$: attrs = mergeEcssAttrs(blocks.Button.Icon(), extraClass, extraStyle);',
    );
    expect(icon.content).toContain('<slot />');
    expect(icon.content).not.toContain('= $props()');
  });
});
