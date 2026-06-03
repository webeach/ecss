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
}

interface ElementInternal {
  /** PascalCase element name (e.g. `'Icon'`). */
  name: string;
  /** Generated `.astro` file basename (e.g. `'EButtonIcon.astro'`). */
  astroFile: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Astro-specific wrapper around the shared {@link computeSpecifier} —
 * pins the adapter directory to `astro` so the generated files in
 * `<projectRoot>/.ecss/astro/<rel>/<basename>.ecss/` import `?ecss-base`
 * / `?ecss&lang.css` correctly without hitting the vite-plugin's
 * `resolveId` redirect onto themselves.
 */
function computeSourceSpecifier(
  ecssFilePath: string,
  projectRoot: string | undefined,
): string {
  return computeSpecifier(ecssFilePath, projectRoot, 'astro');
}

/**
 * Emits the `<Tag {...attrs} {...rest}>` markup shared by every generated
 * component. `attrs` is the single merged object from
 * {@link mergeEcssAttrs} (`class` + `style` strings + spread `data-*`);
 * `{...rest}` comes last so any consumer-provided HTML attribute (`id`,
 * `aria-*`, …) wins over the rare collision with one of our data-attrs.
 */
function emitComponentTemplate(builder: CodeBuilder): void {
  builder.line('<Tag {...attrs} {...rest}>');
  builder.indent((inner) => {
    inner.line('<slot />');
  });
  builder.line('</Tag>');
}

/**
 * Generates the `.astro` source for the root component (`EButton`). Takes
 * an optional `params` prop typed against `<BlockName>Params` from the base
 * `.ecss` DTS.
 */
function emitRootAstro(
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
  const destructure = hasParams
    ? `{ params, as: Tag = 'div', class: extraClass, style: extraStyle, ...rest }`
    : `{ as: Tag = 'div', class: extraClass, style: extraStyle, ...rest }`;

  builder.line('---');

  if (hasParams) {
    builder.line(
      `import { blocks, type ${baseParamsName} } from '${sourceSpecifier}?ecss-base';`,
    );
  } else {
    builder.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
  }

  builder.line(`import { mergeEcssAttrs } from '@ecss/astro-adapter/runtime';`);
  builder.blank();
  builder.line('interface Props {');
  builder.indent((fields) => {
    fields.line(`as?: keyof HTMLElementTagNameMap;`);
    if (hasParams) {
      // Required-vs-optional `params` mirrors the block-level
      // requirement so `astro check` catches missing params at the
      // call site.
      const marker = hasRequiredParams ? '' : '?';
      fields.line(`params${marker}: ${baseParamsName};`);
    }
    fields.line(`class?: string;`);
    fields.line(`style?: string;`);
    fields.line(`[key: string]: any;`);
  });
  builder.line('}');
  builder.blank();
  // Order matters: destructure first so the `mergeEcssAttrs(...)` call can
  // reference `params` / `extraClass` / `extraStyle`.
  builder.line(`const ${destructure} = Astro.props as Props;`);
  builder.line(
    `const attrs = mergeEcssAttrs(${blockCall}, extraClass, extraStyle);`,
  );
  builder.line('---');
  builder.blank();
  emitComponentTemplate(builder);
  builder.blank();
  return builder.toSource();
}

/**
 * Generates the `.astro` source for a sub-component (`EButtonIcon`).
 * Element components have no params — they just render the static class
 * for `blocks.<Block>.<Element>()`.
 */
function emitElementAstro(
  blockName: string,
  elementName: string,
  sourceSpecifier: string,
): string {
  const builder = new CodeBuilder();
  const destructure = `{ as: Tag = 'div', class: extraClass, style: extraStyle, ...rest }`;

  builder.line('---');
  builder.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
  builder.line(`import { mergeEcssAttrs } from '@ecss/astro-adapter/runtime';`);
  builder.blank();
  builder.line('interface Props {');
  builder.indent((fields) => {
    fields.line(`as?: keyof HTMLElementTagNameMap;`);
    fields.line(`class?: string;`);
    fields.line(`style?: string;`);
    fields.line(`[key: string]: any;`);
  });
  builder.line('}');
  builder.blank();
  builder.line(`const ${destructure} = Astro.props as Props;`);
  builder.line(
    `const attrs = mergeEcssAttrs(blocks.${blockName}.${elementName}(), extraClass, extraStyle);`,
  );
  builder.line('---');
  builder.blank();
  emitComponentTemplate(builder);
  builder.blank();
  return builder.toSource();
}

/**
 * Per-block contribution to the file-wide `index.astro`: component
 * imports (root + elements, under fully-qualified local names to avoid
 * collisions across blocks) and a single `export const E<Block> = ...`
 * declaration. All lines belong inside the frontmatter `---` fences
 * (emitted once by the assembling code, not here).
 *
 * Astro's frontmatter is TypeScript — re-exports work the same as in a
 * `.ts` module.
 *
 * The CSS side-effect import and the `export { blocks, ... }` re-export
 * are shared across all blocks in the file and emitted once by
 * {@link emitIndexAstroHeader}.
 */
function emitIndexAstroBlockSection(
  componentName: string,
  elements: ElementInternal[],
): string {
  const builder = new CodeBuilder();

  // Root is aliased with a leading `_` (`_EButton`, not `EButtonRoot`) so
  // it can never collide with an element-derived local name: element
  // aliases are `${componentName}${PascalName}` and always start with the
  // (uppercase) component name, so an `@element Root` → `EButtonRoot`
  // would otherwise clash with a `EButtonRoot` root alias.
  builder.line(`import _${componentName} from './${componentName}.astro';`);

  // Import each element under a FULLY-QUALIFIED local name
  // (`EButtonIcon`, not `Icon`) so multi-block files don't collide on
  // common element names like `Text`. The user-facing alias (`.Icon`) is
  // restored by the Object.assign call below.
  for (const element of elements) {
    builder.line(
      `import ${componentName}${element.name} from './${element.astroFile}';`,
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
 * File-wide header for `index.astro`'s frontmatter: CSS side-effect
 * import + single `export { blocks, type X1, type X2, ... }` re-export
 * from `?ecss-base`.
 *
 * The CSS import is a **local** `./styles.css` — a real on-disk file
 * the vite-plugin writes alongside the generated `.astro` files. We can't
 * use the more obvious `'<sourceSpecifier>?ecss&lang.css'` virtual module
 * because Astro's dev-mode CSS collector silently drops virtual CSS
 * modules whose resolved id doesn't end in a literal `.css` extension —
 * the page would render unstyled. The real on-disk file satisfies
 * Astro's stricter check and gets injected as a `<style>` tag at SSR.
 *
 * `paramTypeNames` is the deduplicated, sorted list of `<Block>Params`
 * types for every block with at least one `@param`. Sorted so the output
 * is deterministic across compiles.
 */
function emitIndexAstroHeader(
  sourceSpecifier: string,
  paramTypeNames: string[],
): string {
  const builder = new CodeBuilder();

  builder.line(`import './styles.css';`);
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
 * Builds the DTS declarations block: prop interfaces for the root and every
 * element, plus the `export declare const E<Block>` typed as an Astro
 * component factory (a function returning `any` — Astro components don't
 * have a public typed return shape, but consumers get full prop
 * autocompletion via the `Props` interface).
 *
 * Identical placement and semantics to the React/Vue/Svelte adapters'
 * DTS contributions — the existing `mergeAdapterDts` integrates them
 * into the ghost `.d.ts` postamble.
 */
function emitBlockDts(
  builder: CodeBuilder,
  componentName: string,
  block: AdapterBlockMeta,
  elementNames: string[],
): void {
  const hasParams = block.params.length > 0;
  const baseParamsName = `${block.name}Params`;

  // Permissive index signature lets pass-through DOM attrs (`onclick`,
  // `aria-*`, `id`, …) type-check on `<EButton onclick={…}>` without the
  // generator having to enumerate them. Safer than `extends HTMLAttributes`
  // here because Astro's per-tag attribute types are keyed off
  // `keyof JSX.IntrinsicElements` and we don't know the tag at type level.
  builder.line(`interface ${componentName}Props {`);
  builder.indent((fields) => {
    fields.line(`/** HTML tag to render as. */`);
    fields.line(`as?: keyof HTMLElementTagNameMap;`);
    if (hasParams) {
      fields.line(`/** ECSS block params. */`);
      const marker = block.hasRequiredParams ? '' : '?';
      fields.line(`params${marker}: ${baseParamsName};`);
    }
    fields.line(`/** Pass-through DOM attribute. */`);
    fields.line(`[key: string]: any;`);
  });
  builder.line('}');
  builder.blank();

  for (const elementName of elementNames) {
    const propsName = `${componentName}${elementName}Props`;

    builder.line(`interface ${propsName} {`);
    builder.indent((fields) => {
      fields.line(`/** HTML tag to render as. */`);
      fields.line(`as?: keyof HTMLElementTagNameMap;`);
      fields.line(`/** Pass-through DOM attribute. */`);
      fields.line(`[key: string]: any;`);
    });
    builder.line('}');
    builder.blank();
  }

  if (block.docComment) {
    for (const line of jsdocBlock(block.docComment, '')) {
      builder.line(line);
    }
  }

  // Astro components have no public runtime type — they compile to a
  // factory function. We expose them as `(props?: Props) => any` which
  // gives consumers prop autocompletion without coupling to Astro
  // internals. The intersection with sub-component factories enables
  // `<EButton.Icon>` namespace syntax in Astro templates.
  if (elementNames.length > 0) {
    builder.line(
      `export declare const ${componentName}: ((props?: ${componentName}Props) => any) & {`,
    );
    builder.indent((sub) => {
      for (const elementName of elementNames) {
        const propsName = `${componentName}${elementName}Props`;

        sub.line(`${elementName}: (props?: ${propsName}) => any;`);
      }
    });
    builder.line('};');
  } else {
    builder.line(
      `export declare const ${componentName}: (props?: ${componentName}Props) => any;`,
    );
  }

  builder.blank();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the JS, DTS, and `.astro` SFC files for Astro components
 * wrapping ECSS blocks.
 *
 * Like the Svelte adapter (and unlike React/Vue), this adapter is
 * *module-based*:
 *   - Returns `files: [<index.ts>, <Block>.astro, <Element>.astro, ...]`
 *     in {@link AdapterOutput.files} — the vite-plugin writes them to
 *     `.ecss/astro/<rel>/<basename>.ecss/`.
 *   - Returns `body: ''` (no inline contribution) and `imports: []`.
 *   - The adapter declares `entry: './index.ts'` statically so the
 *     vite-plugin's `resolveId` hook redirects bare `import './X.ecss'`
 *     to the generated `index.ts`.
 *
 * Each `@block` produces one `<Prefix><Block>.astro` (root component) and
 * one `<Prefix><Block><Element>.astro` per `@element`. The `index.ts`
 * stitches them together via `Object.assign` so `<EButton.Icon>` works
 * in Astro templates (namespace-component syntax).
 *
 * Astro components are render-once (no client-side reactivity) — every
 * render computes `blocks.Button(params)` afresh in the frontmatter, then
 * the resulting CSS variables / data-attrs are inlined into the host
 * element's HTML. Zero JS shipped to the browser unless the consumer
 * marks an island with `client:*`.
 */
export function generateAstroModule(
  input: AdapterInput,
  opts: GeneratorOptions,
): AdapterOutput {
  const { prefix } = opts;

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

  for (const block of input.blocks) {
    const componentName = `${prefix}${block.name}`;
    const hasParams = block.params.length > 0;

    // Build elements list first — both the index.ts and the root component
    // need to know their .astro file names.
    const elements: ElementInternal[] = block.elements.map((element) => ({
      astroFile: `${componentName}${element.name}.astro`,
      name: element.name,
    }));

    files.push({
      relPath: `${componentName}.astro`,
      content: emitRootAstro(
        block.name,
        hasParams,
        block.hasRequiredParams,
        sourceSpecifier,
      ),
    });

    for (const element of block.elements) {
      files.push({
        relPath: `${componentName}${element.name}.astro`,
        content: emitElementAstro(block.name, element.name, sourceSpecifier),
      });
    }

    indexSections.push(emitIndexAstroBlockSection(componentName, elements));

    if (hasParams) {
      paramTypeNames.push(`${block.name}Params`);
    }

    emitBlockDts(
      dtsBody,
      componentName,
      block,
      elements.map((entry) => entry.name),
    );

    // Symbols for IDE go-to-definition (same convention as react/vue/svelte).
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

  // Assemble the single `index.astro` barrel: frontmatter is the shared
  // header (CSS + blocks re-export) followed by one section per block.
  // No template body — the file is just a named-export module that Astro
  // happens to recognise as a CSS-walkable source.
  //
  // Why `.astro` and not `.ts`: Astro's dev-mode CSS collector walks
  // `.astro` imports to discover stylesheets to inject into a page; it
  // does NOT follow CSS imports through a transitive `.ts` re-export.
  // Making the redirect target an `.astro` file means a page that
  // `import {EButton} from './Button.ecss'` lands on this barrel, and the
  // CSS import in its frontmatter is collected and inlined as a `<style>`
  // tag during SSR — no manual CSS imports required from the user.
  const indexHeader = emitIndexAstroHeader(sourceSpecifier, paramTypeNames);
  const frontmatter = [indexHeader, ...indexSections].join('\n\n');
  files.push({
    relPath: 'index.astro',
    content: `---\n${frontmatter}\n---\n`,
  });

  return {
    body: '',
    dts: { body: dtsBody.toSource(), imports: dtsImports },
    files,
    imports: [],
    symbols,
  };
}
