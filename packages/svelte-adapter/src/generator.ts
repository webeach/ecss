import {
  CodeBuilder,
  computeSourceSpecifier as computeSpecifier,
  jsdocBlock,
  type AdapterBlockMeta,
  type AdapterFile,
  type AdapterInput,
  type AdapterOutput,
  type AdapterSymbolEntry,
} from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface GeneratorOptions {
  prefix: string;
  /**
   * Major version of Svelte installed in the project. Drives the codegen
   * branch:
   *   - `>= 5` uses runes (`$props`, `$derived`) + the `generics="..."`
   *     attribute on `<script>` for the polymorphic `as` typing.
   *   - `< 5`  uses legacy `export let` + `$:` reactive declarations +
   *     `$$Generic` for `as` typing, and falls back to `<slot />` since
   *     `{@render children?.()}` only exists in Svelte 5.
   *
   * Defaults to `5` when omitted (current dev story).
   */
  svelteMajor?: number;
}

interface ElementInternal {
  /** PascalCase element name (e.g. `'Icon'`). */
  name: string;
  /** Generated `.svelte` file basename (e.g. `'EButtonIcon.svelte'`). */
  svelteFile: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Svelte-specific wrapper around the shared {@link computeSpecifier} —
 * pins the adapter directory to `svelte` so the generated files in
 * `<projectRoot>/.ecss/svelte/<rel>/<basename>.ecss/` import `?ecss-base`
 * / `?ecss&lang.css` correctly without hitting the vite-plugin's
 * `resolveId` redirect onto themselves.
 */
function computeSourceSpecifier(
  ecssFilePath: string,
  projectRoot: string | undefined,
): string {
  return computeSpecifier(ecssFilePath, projectRoot, 'svelte');
}

/**
 * Builds the `<svelte:element this={Tag} {...attrs} {...rest}>` markup
 * shared by every generated component. `attrs` is the single merged
 * object from {@link emitAttrsDerived} (`class` + `style` strings +
 * spread `data-*`); `{...rest}` comes last so any consumer-provided HTML
 * attribute (`id`, `aria-*`, `onclick`, …) wins over the rare collision
 * with one of our data-attrs.
 *
 * Version-specific bits:
 *   - Svelte 5: slot via `{@render children?.()}`; events arrive as plain
 *     `onclick` attributes through `{...rest}`, so nothing extra needed.
 *   - Svelte 4: slot via `<slot />`; `on:click`-style events do NOT flow
 *     through `$$restProps`, so we attach `use:forwardEvents` (see
 *     {@link createEventForwarder}) to re-dispatch them to the element.
 */
function emitComponentTemplate(
  builder: CodeBuilder,
  svelteMajor: number,
): void {
  const forwarder = svelteMajor >= 5 ? '' : ' use:forwardEvents';

  builder.line(`<svelte:element this={Tag}${forwarder} {...attrs} {...rest}>`);
  builder.indent((inner) => {
    if (svelteMajor >= 5) {
      inner.line('{@render children?.()}');
    } else {
      inner.line('<slot />');
    }
  });
  builder.line('</svelte:element>');
}

/**
 * Emits the single reactive `attrs` declaration shared by root and
 * element components. Delegates the actual class/style/data-attr merge
 * to {@link mergeEcssAttrs} (`@ecss/svelte-adapter/runtime`) so the
 * generated component stays a one-liner instead of ~12 lines of inline
 * string-building.
 *
 * Svelte 5 uses the `$derived` rune; Svelte 4 uses a `$:` reactive
 * declaration — both recompute whenever the block result, `extraClass`,
 * or `extraStyle` change.
 */
function emitAttrsDerived(
  builder: CodeBuilder,
  blockCall: string,
  svelteMajor: number,
): void {
  const call = `mergeEcssAttrs(${blockCall}, extraClass, extraStyle)`;

  if (svelteMajor >= 5) {
    builder.line(`const attrs = $derived(${call});`);
  } else {
    builder.line(`$: attrs = ${call};`);
  }
}

// ─── Svelte 5 emitters ────────────────────────────────────────────────────────

/**
 * Svelte 5 root component: runes + `generics="TagName extends keyof
 * SvelteHTMLElements"` for the polymorphic `as` prop. The intersection
 * `& SvelteHTMLElements[TagName]` makes `<EButton as="a" href="…">` narrow
 * `href` (and the rest of `<a>`'s attrs) under the chosen tag.
 */
function emitRootSvelte5(
  blockName: string,
  hasParams: boolean,
  hasRequiredParams: boolean,
  sourceSpecifier: string,
): string {
  const builder = new CodeBuilder();
  const baseParamsName = `${blockName}Params`;
  const blockCall = hasParams
    ? `blocks.${blockName}(params)`
    : `blocks.${blockName}()`;
  // `'div' as TagName` is needed because the destructure default has to satisfy
  // the generic `TagName` — when the consumer passes e.g. `as="a"`, `TagName` narrows
  // to `'a'`, and a bare `'div'` literal would fail the assignability check.
  // The cast is sound because the runtime only falls back to the literal
  // when `as` itself wasn't passed.
  const destructure = hasParams
    ? `{ params, as: Tag = ('div' as TagName), class: extraClass, style: extraStyle, children, ...rest }`
    : `{ as: Tag = ('div' as TagName), class: extraClass, style: extraStyle, children, ...rest }`;

  builder.line(
    `<script lang="ts" generics="TagName extends keyof SvelteHTMLElements = 'div'">`,
  );
  builder.indent((script) => {
    if (hasParams) {
      script.line(
        `import { blocks, type ${baseParamsName} } from '${sourceSpecifier}?ecss-base';`,
      );
    } else {
      script.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
    }

    script.line(
      `import { mergeEcssAttrs } from '@ecss/svelte-adapter/runtime';`,
    );
    script.line(`import type { Snippet } from 'svelte';`);
    script.line(`import type { SvelteHTMLElements } from 'svelte/elements';`);
    script.blank();
    // Pull params / class / style / children out of the pass-through so we
    // can merge them; everything else falls into `rest` which then re-
    // spreads onto the underlying element with `SvelteHTMLElements[TagName]`
    // typing.
    const paramsMarker = hasRequiredParams ? '' : '?';
    const paramsField = hasParams
      ? `params${paramsMarker}: ${baseParamsName};`
      : '';

    script.line(`type Props = {`);
    script.indent((fields) => {
      fields.line(`as?: TagName;`);
      if (hasParams) {
        fields.line(paramsField);
      }
      fields.line(`class?: string;`);
      fields.line(`style?: string;`);
      fields.line(`children?: Snippet;`);
    });
    script.line(`} & SvelteHTMLElements[TagName];`);
    script.blank();
    script.line(`let ${destructure}: Props = $props();`);
    script.blank();
    emitAttrsDerived(script, blockCall, 5);
  });
  builder.line('</script>');
  builder.blank();
  emitComponentTemplate(builder, 5);
  builder.blank();
  return builder.toSource();
}

/**
 * Svelte 5 element component: no params, otherwise identical shape to
 * the root.
 */
function emitElementSvelte5(
  blockName: string,
  elementName: string,
  sourceSpecifier: string,
): string {
  const builder = new CodeBuilder();

  builder.line(
    `<script lang="ts" generics="TagName extends keyof SvelteHTMLElements = 'div'">`,
  );
  builder.indent((script) => {
    script.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
    script.line(
      `import { mergeEcssAttrs } from '@ecss/svelte-adapter/runtime';`,
    );
    script.line(`import type { Snippet } from 'svelte';`);
    script.line(`import type { SvelteHTMLElements } from 'svelte/elements';`);
    script.blank();
    script.line(`type Props = {`);
    script.indent((fields) => {
      fields.line(`as?: TagName;`);
      fields.line(`class?: string;`);
      fields.line(`style?: string;`);
      fields.line(`children?: Snippet;`);
    });
    script.line(`} & SvelteHTMLElements[TagName];`);
    script.blank();
    script.line(
      // See root component for why `'div' as TagName` is needed for the
      // destructure default under the script's `generics` parameter.
      `let { as: Tag = ('div' as TagName), class: extraClass, style: extraStyle, children, ...rest }: Props = $props();`,
    );
    script.blank();
    emitAttrsDerived(script, `blocks.${blockName}.${elementName}()`, 5);
  });
  builder.line('</script>');
  builder.blank();
  emitComponentTemplate(builder, 5);
  builder.blank();
  return builder.toSource();
}

// ─── Svelte 4 emitters ────────────────────────────────────────────────────────

/**
 * Svelte 4 root component: legacy `export let` syntax, `$:` reactive
 * declarations, `$$Generic<keyof SvelteHTMLElements>` for the
 * polymorphic `as` typing. `<slot />` instead of `{@render
 * children?.()}`.
 *
 * `export { className as class }` is the standard pattern for binding
 * a reserved word (`class`) to a regular identifier (`className`) so
 * Svelte still routes the prop through.
 */
function emitRootSvelte4(
  blockName: string,
  hasParams: boolean,
  hasRequiredParams: boolean,
  sourceSpecifier: string,
): string {
  const builder = new CodeBuilder();
  const baseParamsName = `${blockName}Params`;
  const blockCall = hasParams
    ? `blocks.${blockName}(params)`
    : `blocks.${blockName}()`;

  builder.line(`<script lang="ts">`);
  builder.indent((script) => {
    if (hasParams) {
      script.line(
        `import { blocks, type ${baseParamsName} } from '${sourceSpecifier}?ecss-base';`,
      );
    } else {
      script.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
    }

    script.line(
      `import { mergeEcssAttrs } from '@ecss/svelte-adapter/runtime';`,
    );
    script.line(
      `import { createEventForwarder } from '@ecss/svelte-adapter/runtime/svelte4';`,
    );
    script.line(`import type { SvelteHTMLElements } from 'svelte/elements';`);
    script.blank();
    // `$$Generic` is the Svelte 4 way to declare a component-level
    // generic — picked up by svelte2tsx/svelte-check.
    script.line(`type TagName = $$Generic<keyof SvelteHTMLElements>;`);
    script.line(`type $$Props = {`);
    script.indent((fields) => {
      fields.line(`as?: TagName;`);
      if (hasParams) {
        const paramsMarker = hasRequiredParams ? '' : '?';
        fields.line(`params${paramsMarker}: ${baseParamsName};`);
      }
      fields.line(`class?: string;`);
      fields.line(`style?: string;`);
    });
    script.line(`} & SvelteHTMLElements[TagName];`);
    script.blank();

    if (hasParams) {
      if (hasRequiredParams) {
        script.line(`export let params: ${baseParamsName};`);
      } else {
        script.line(
          `export let params: ${baseParamsName} | undefined = undefined;`,
        );
      }
    }

    script.line(`export let as: TagName = 'div' as TagName;`);
    // `class` is a JS reserved word — rebind to `extraClass` via
    // `export { ... as ... }`.
    script.line(`let extraClass = '';`);
    script.line(`export { extraClass as class };`);
    script.line(`let extraStyle = '';`);
    script.line(`export { extraStyle as style };`);
    script.blank();
    // Capture the component instance at init so the action can forward
    // `on:*` events (Svelte 4 keeps them out of `$$restProps`).
    script.line(`const forwardEvents = createEventForwarder();`);
    script.blank();
    // `Tag` is the local name used in the template — alias `as` so the
    // template can read `this={Tag}` (same as Svelte 5 branch).
    script.line(`$: Tag = as;`);
    emitAttrsDerived(script, blockCall, 4);
    script.blank();
    script.line(`// Capture rest props (everything not declared above).`);
    script.line(`$: rest = $$restProps;`);
  });
  builder.line('</script>');
  builder.blank();
  emitComponentTemplate(builder, 4);
  builder.blank();
  return builder.toSource();
}

/**
 * Svelte 4 element component: no params. Mirrors {@link emitRootSvelte4}
 * but skips the params machinery.
 */
function emitElementSvelte4(
  blockName: string,
  elementName: string,
  sourceSpecifier: string,
): string {
  const builder = new CodeBuilder();

  builder.line(`<script lang="ts">`);
  builder.indent((script) => {
    script.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
    script.line(
      `import { mergeEcssAttrs } from '@ecss/svelte-adapter/runtime';`,
    );
    script.line(
      `import { createEventForwarder } from '@ecss/svelte-adapter/runtime/svelte4';`,
    );
    script.line(`import type { SvelteHTMLElements } from 'svelte/elements';`);
    script.blank();
    script.line(`type TagName = $$Generic<keyof SvelteHTMLElements>;`);
    script.line(`type $$Props = {`);
    script.indent((fields) => {
      fields.line(`as?: TagName;`);
      fields.line(`class?: string;`);
      fields.line(`style?: string;`);
    });
    script.line(`} & SvelteHTMLElements[TagName];`);
    script.blank();
    script.line(`export let as: TagName = 'div' as TagName;`);
    script.line(`let extraClass = '';`);
    script.line(`export { extraClass as class };`);
    script.line(`let extraStyle = '';`);
    script.line(`export { extraStyle as style };`);
    script.blank();
    // See root component — forwards `on:*` events on Svelte 4.
    script.line(`const forwardEvents = createEventForwarder();`);
    script.blank();
    script.line(`$: Tag = as;`);
    emitAttrsDerived(script, `blocks.${blockName}.${elementName}()`, 4);
    script.blank();
    script.line(`$: rest = $$restProps;`);
  });
  builder.line('</script>');
  builder.blank();
  emitComponentTemplate(builder, 4);
  builder.blank();
  return builder.toSource();
}

// ─── Index + DTS (version-agnostic) ───────────────────────────────────────────

/**
 * Per-block contribution to the file-wide `index.ts`: component imports
 * (root + elements, under fully-qualified local names to avoid collisions
 * across blocks) and a single `export const E<Block> = ...` declaration.
 *
 * The CSS side-effect import and the `export { blocks, ... }` re-export
 * are shared across all blocks in the file and emitted once by
 * {@link emitIndexTsHeader}.
 */
function emitIndexTsBlockSection(
  componentName: string,
  elements: ElementInternal[],
): string {
  const builder = new CodeBuilder();

  // Root is aliased with a leading `_` (`_EButton`, not `EButtonRoot`) so
  // it can never collide with an element-derived local name: element
  // aliases are `${componentName}${PascalName}` and always start with the
  // (uppercase) component name, so an `@element Root` → `EButtonRoot`
  // would otherwise clash with a `EButtonRoot` root alias.
  builder.line(`import _${componentName} from './${componentName}.svelte';`);

  // Import each element under a FULLY-QUALIFIED local name
  // (`EButtonIcon`, not `Icon`) so multi-block files don't collide on
  // common element names like `Text`. The user-facing alias (`.Icon`) is
  // restored by the Object.assign call below.
  for (const element of elements) {
    builder.line(
      `import ${componentName}${element.name} from './${element.svelteFile}';`,
    );
  }

  builder.blank();

  if (elements.length > 0) {
    const subParts = elements
      .map((entry) => `${entry.name}: ${componentName}${entry.name}`)
      .join(', ');

    builder.line(
      `export const ${componentName} = Object.assign(_${componentName}, { ${subParts} });`,
    );
  } else {
    builder.line(`export const ${componentName} = _${componentName};`);
  }

  return builder.toSource();
}

/**
 * File-wide header for `index.ts`: CSS side-effect import + single
 * `export { blocks, type X1, type X2, ... }` re-export from `?ecss-base`.
 *
 * `paramTypeNames` is the deduplicated, sorted list of `<Block>Params`
 * types for every block with at least one `@param`. Sorted so the output
 * is deterministic across compiles.
 */
function emitIndexTsHeader(
  sourceSpecifier: string,
  paramTypeNames: string[],
): string {
  const builder = new CodeBuilder();

  builder.line(`import '${sourceSpecifier}?ecss&lang.css';`);
  builder.blank();

  if (paramTypeNames.length > 0) {
    const typeList = paramTypeNames
      .slice()
      .sort()
      .map((name) => `type ${name}`)
      .join(', ');

    builder.line(
      `export { blocks, ${typeList} } from '${sourceSpecifier}?ecss-base';`,
    );
  } else {
    builder.line(`export { blocks } from '${sourceSpecifier}?ecss-base';`);
  }

  return builder.toSource();
}

/**
 * Builds the DTS declarations block: per-block & per-element prop
 * interfaces extending `_AllSvelteHTMLAttrs` (common HTML attrs +
 * string index signature — see `emitAllAttrsHelper`), plus the
 * `export declare const E<Block>` typed as a Svelte 5
 * `Component<Props>`.
 *
 * `_AllSvelteHTMLAttrs` lets consumers pass any DOM attribute from any
 * tag (`type`, `href`, `value`, …) without svelte-check rejecting them
 * as unknown — fixes the most common pain point with a bare
 * `extends HTMLAttributes<HTMLElement>` shape, where tag-specific
 * attributes like `type` on `<EButton as="button">` were always
 * unknown.
 *
 * **Known limitation:** per-tag narrowing isn't enforced through the
 * DTS. svelte-check's template prop-check doesn't carry generic
 * params forward through `Component<P>` (tried both `Parameters<…>`
 * and explicit `props:` parameter — excess-property checking
 * silently disappears in both cases), and routing through
 * `typeof import('<rel>/EButton.svelte').default` would surface the
 * `.svelte` file's own `<script generics="…">` but pulls those files
 * into svelte-check's resolution scope, where `?ecss-base` query-
 * suffix imports fail to resolve via the ambient `_ambient.d.ts`
 * (svelte2tsx limitation with module-specifier query strings). So
 * for now `<EButton as="div" type="…">` won't be rejected, even
 * though `type` is only valid on `<button>`/`<input>`-shaped tags.
 */
function emitBlockDts(
  builder: CodeBuilder,
  componentName: string,
  block: AdapterBlockMeta,
  elementNames: string[],
): void {
  const hasParams = block.params.length > 0;
  const baseParamsName = `${block.name}Params`;

  // `extends _AllSvelteHTMLAttrs` so pass-through DOM attrs (`type`,
  // `href`, `value`, `onclick`, `aria-*`, `id`, …) type-check on
  // `<ETest type="…" href="…">` without the generator enumerating
  // every event handler / aria attr / element-specific field.
  builder.line(`interface ${componentName}Props extends _AllSvelteHTMLAttrs {`);
  builder.indent((fields) => {
    fields.line(`/** HTML tag to render as. */`);
    fields.line(`as?: keyof SvelteHTMLElements;`);
    if (hasParams) {
      fields.line(`/** ECSS block params. */`);
      const marker = block.hasRequiredParams ? '' : '?';
      fields.line(`params${marker}: ${baseParamsName};`);
    }
    fields.line(`/** Default Svelte slot. */`);
    fields.line(`children?: Snippet;`);
  });
  builder.line('}');
  builder.blank();

  for (const elementName of elementNames) {
    const propsName = `${componentName}${elementName}Props`;

    builder.line(`interface ${propsName} extends _AllSvelteHTMLAttrs {`);
    builder.indent((fields) => {
      fields.line(`/** HTML tag to render as. */`);
      fields.line(`as?: keyof SvelteHTMLElements;`);
      fields.line(`/** Default Svelte slot. */`);
      fields.line(`children?: Snippet;`);
    });
    builder.line('}');
    builder.blank();
  }

  if (block.docComment) {
    for (const line of jsdocBlock(block.docComment, '')) {
      builder.line(line);
    }
  }

  if (elementNames.length > 0) {
    builder.line(
      `export declare const ${componentName}: Component<${componentName}Props> & {`,
    );
    builder.indent((sub) => {
      for (const elementName of elementNames) {
        const propsName = `${componentName}${elementName}Props`;

        sub.line(`${elementName}: Component<${propsName}>;`);
      }
    });
    builder.line('};');
  } else {
    builder.line(
      `export declare const ${componentName}: Component<${componentName}Props>;`,
    );
  }

  builder.blank();
}

/**
 * Emits the `_AllSvelteHTMLAttrs` helper at the top of the DTS body.
 *
 * Defined as `HTMLAttributes<HTMLElement> & { [key: string]: any }` so
 * the props interface accepts:
 *   - all common HTML attributes (id, class, style, aria-*, events…) — typed
 *   - tag-specific attributes (`type` on button, `href` on a, `value`
 *     on input, …) — through the string index signature
 *
 * Why not `UnionToIntersection<SvelteHTMLElements[keyof SvelteHTMLElements]>`?
 * That intersected ~140 per-tag attribute interfaces (HTML + SVG +
 * MathML), each with 50-200 attrs — svelte-check and tsc choked on it,
 * tens-of-seconds typecheck times even in small projects. The `[key:
 * string]: any` escape hatch gives the same effective permissiveness
 * for ~zero cost: TS already had to allow string-keyed lookups because
 * `SvelteHTMLElements`'s attribute types themselves have similar
 * index signatures (for `aria-*` / `data-*` / `on:*`).
 *
 * Emitted exactly once per `.ecss` file.
 */
function emitAllAttrsHelper(builder: CodeBuilder): void {
  builder.line(
    'type _AllSvelteHTMLAttrs = HTMLAttributes<HTMLElement> & { [key: string]: any };',
  );
  builder.blank();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the JS, DTS, and `.svelte` SFC files for Svelte components
 * wrapping ECSS blocks.
 *
 * Unlike the React/Vue adapters (which inline their component code into the
 * main `.ecss` JS module), the Svelte adapter is *module-based*:
 *   - Returns `files: [<index.ts>, <Block>.svelte, <Element>.svelte, ...]`
 *     in {@link AdapterOutput.files} — the vite-plugin writes them to
 *     `.ecss/svelte/<rel>/<basename>.ecss/`.
 *   - Returns `body: ''` (no inline contribution) and `imports: []`.
 *   - The adapter declares `entry: './index.ts'` statically so the
 *     vite-plugin's `resolveId` hook redirects bare `import './X.ecss'`
 *     to the generated `index.ts`.
 *
 * Branches on `svelteMajor`:
 *   - `>= 5` emits runes-based components with `generics="..."` on
 *     `<script>` so consumers get tag-narrowed HTML attribute typing
 *     when they use `<EButton as="a" href="...">`.
 *   - `< 5`  emits legacy `export let` + `$:` + `$$Generic` components
 *     that produce the same DOM but compile under the Svelte 4 toolchain.
 *
 * Each `@block` produces one `<Prefix><Block>.svelte` (root component) and
 * one `<Prefix><Block><Element>.svelte` per `@element`. The `index.ts`
 * stitches them together via `Object.assign` so `<EButton.Icon>` works
 * in templates (Svelte 3+ namespace-component syntax).
 */
export function generateSvelteModule(
  input: AdapterInput,
  opts: GeneratorOptions,
): AdapterOutput {
  const { prefix, svelteMajor = 5 } = opts;

  const dtsImports: string[] = [];
  const dtsBody = new CodeBuilder();
  const symbols: AdapterSymbolEntry[] = [];
  const files: AdapterFile[] = [];

  if (input.blocks.length === 0) {
    return {
      body: '',
      dts: { body: '', imports: [] },
      imports: [],
    };
  }

  dtsImports.push(
    "import type { Component, Snippet } from 'svelte';",
    // `HTMLAttributes` gives the common-attrs base (id/class/style/aria/
    // events) — the `[key: string]: any` escape hatch on top of it
    // (added by `emitAllAttrsHelper`) covers tag-specific attrs like
    // `type` / `href` without paying for an intersection of all 140
    // per-tag attribute interfaces. `SvelteHTMLElements` is still
    // imported because the `as?: keyof SvelteHTMLElements` field on each
    // props interface still uses it.
    "import type { HTMLAttributes, SvelteHTMLElements } from 'svelte/elements';",
  );

  // Emit the `_AllSvelteHTMLAttrs` helper once at the top of the DTS
  // body — every block's Props interface extends it.
  emitAllAttrsHelper(dtsBody);

  const sourceSpecifier = computeSourceSpecifier(
    input.filePath,
    input.projectRoot,
  );

  // Per-block sections for the file-wide `index.ts` (each block contributes
  // one section: component imports + `export const E<Block> = ...`).
  // The shared header (CSS import + `export { blocks, ... }`) is emitted
  // once after the loop so the merged `index.ts` has exactly one of each.
  const indexSections: string[] = [];
  const paramTypeNames: string[] = [];

  const emitRoot = svelteMajor >= 5 ? emitRootSvelte5 : emitRootSvelte4;
  const emitElement =
    svelteMajor >= 5 ? emitElementSvelte5 : emitElementSvelte4;

  for (const block of input.blocks) {
    const componentName = `${prefix}${block.name}`;
    const hasParams = block.params.length > 0;

    // Build elements list first — both the index.ts and the root component
    // need to know their .svelte file names.
    const elements: ElementInternal[] = block.elements.map((element) => ({
      name: element.name,
      svelteFile: `${componentName}${element.name}.svelte`,
    }));

    files.push({
      relPath: `${componentName}.svelte`,
      content: emitRoot(
        block.name,
        hasParams,
        block.hasRequiredParams,
        sourceSpecifier,
      ),
    });

    for (const element of block.elements) {
      files.push({
        relPath: `${componentName}${element.name}.svelte`,
        content: emitElement(block.name, element.name, sourceSpecifier),
      });
    }

    indexSections.push(emitIndexTsBlockSection(componentName, elements));

    if (hasParams) {
      paramTypeNames.push(`${block.name}Params`);
    }

    emitBlockDts(
      dtsBody,
      componentName,
      block,
      elements.map((entry) => entry.name),
    );

    // Symbols for IDE go-to-definition (same convention as react/vue).
    symbols.push({ name: componentName, span: block.span });

    if (hasParams) {
      for (const param of block.params) {
        symbols.push({
          containerName: `${block.name}Params`,
          name: param.camelName,
          span: param.span,
        });
      }
    }
  }

  // Assemble the single `index.ts`: shared header (CSS + blocks re-export)
  // first, then one section per block separated by blank lines.
  const indexHeader = emitIndexTsHeader(sourceSpecifier, paramTypeNames);
  files.push({
    relPath: 'index.ts',
    content: [indexHeader, ...indexSections].join('\n'),
  });

  return {
    body: '',
    dts: { body: dtsBody.toSource(), imports: dtsImports },
    files,
    imports: [],
    symbols,
  };
}
