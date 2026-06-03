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
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Solid-specific wrapper around the shared {@link computeSpecifier} —
 * pins the adapter directory to `solid` so the generated files in
 * `<projectRoot>/.ecss/solid/<rel>/<basename>.ecss/` import `?ecss-base`
 * / `?ecss&lang.css` correctly without hitting the vite-plugin's
 * `resolveId` redirect onto themselves.
 */
function computeSourceSpecifier(
  ecssFilePath: string,
  projectRoot: string | undefined,
): string {
  return computeSpecifier(ecssFilePath, projectRoot, 'solid');
}

/**
/**
 * Generates the `.jsx` source for a component (root or element).
 *
 * Emitted as plain JSX (no TS syntax): the consumer-facing types live in
 * the ghost `.ecss.d.ts` (generic over the chosen tag), so the on-disk
 * component needs no internal annotations. This keeps the output free of
 * redundant types and lets it work identically in pure-JS and TS
 * projects without relying on the toolchain stripping TypeScript.
 *
 * The whole reactive pipeline (`splitProps` / `createMemo` / `mergeProps`)
 * is delegated to the {@link ecssProps} runtime helper, so the body is a
 * single `<Dynamic {...ecssProps(props, blockFn)} />`. `blockFn` is the
 * raw factory (`blocks.Button` / `blocks.Button.Icon`) — the helper calls
 * it with `local.params`; element factories ignore the argument, so the
 * same shape works for both.
 */
function emitComponentJsx(
  componentName: string,
  blockFnExpr: string,
  sourceSpecifier: string,
): string {
  const builder = new CodeBuilder();

  builder.line(`import { Dynamic } from 'solid-js/web';`);
  builder.line(`import { ecssProps } from '@ecss/solid-adapter/runtime';`);
  builder.line(`import { blocks } from '${sourceSpecifier}?ecss-base';`);
  builder.blank();
  builder.line(`export default function ${componentName}(props) {`);
  builder.indent((body) => {
    body.line(`return <Dynamic {...ecssProps(props, ${blockFnExpr})} />;`);
  });
  builder.line('}');
  builder.blank();
  return builder.toSource();
}

/**
 * Per-block contribution to the file-wide `index.js`: component imports
 * (root + elements, under fully-qualified local names to avoid collisions
 * across blocks) and a single `export const E<Block> = ...` declaration.
 *
 * The CSS side-effect import and the `export { blocks }` re-export are
 * shared across all blocks in the file and emitted once by
 * {@link emitIndexJsHeader}.
 */
function emitIndexJsBlockSection(
  componentName: string,
  elements: ElementInternal[],
): string {
  const builder = new CodeBuilder();

  // Root is aliased with a leading `_` (`_EButton`, not `EButtonRoot`) so
  // it can never collide with an element-derived local name: element
  // aliases are `${componentName}${PascalName}` and always start with the
  // (uppercase) component name, so an `@element Root` → `EButtonRoot`
  // would otherwise clash with a `EButtonRoot` root alias.
  builder.line(`import _${componentName} from './${componentName}';`);

  // Import each element under a FULLY-QUALIFIED local name
  // (`EButtonIcon`, not `Icon`) so multi-block files don't collide on
  // common element names like `Text`. The user-facing alias (`.Icon`) is
  // restored by the Object.assign call below.
  for (const element of elements) {
    const elementComponent = `${componentName}${element.name}`;
    // Reference the .jsx file via extension-less import (most idiomatic
    // for Solid projects + works with vite-plugin-solid's resolution).
    builder.line(`import ${elementComponent} from './${elementComponent}';`);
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
 * File-wide header for `index.js`: CSS side-effect import + the
 * `export { blocks }` value re-export from `?ecss-base`.
 *
 * No param-type re-exports here: the consumer-facing param types
 * (`<Block>Params`) come from the ghost `.ecss.d.ts`, so re-exporting
 * them from this runtime barrel would be redundant — and `index.js` is
 * plain JS (no `export type`), consistent with the `.jsx` components.
 */
function emitIndexJsHeader(sourceSpecifier: string): string {
  const builder = new CodeBuilder();

  // Standard Vite virtual CSS module — vite-plugin-solid uses Vite's
  // built-in CSS pipeline, so the `?ecss&lang.css` injection script
  // works at runtime the same way React/Vue projects do.
  builder.line(`import '${sourceSpecifier}?ecss&lang.css';`);
  builder.blank();
  builder.line(`export { blocks } from '${sourceSpecifier}?ecss-base';`);

  return builder.toSource();
}

/**
 * Builds the DTS declarations block: prop types for the root and every
 * element, generic over the chosen `as` tag so the rest of the HTML
 * attributes (`href`, `type`, `aria-*`, …) narrow under it via
 * `JSX.IntrinsicElements[TagName]` — exactly mirroring the React adapter.
 *
 * The export is a generic function signature rather than
 * `Component<Props>`: a `Component<P>` brand doesn't carry the type
 * parameter forward into TSX's call-site prop-checking, so it couldn't
 * narrow `<EButton as="a" href="…">`. A bare generic call signature lets
 * TypeScript infer `TagName` from the `as` prop (Solid's JSX is checked
 * by the same TSX machinery as React's).
 *
 * Note: this is the *consumer-facing* type (the ghost `.ecss.d.ts` that
 * types `import { EButton } from './X.ecss'`). The on-disk `.jsx`
 * implementation carries no types at all — it's the runtime component,
 * never imported directly by user code.
 */
function emitBlockDts(
  builder: CodeBuilder,
  componentName: string,
  block: AdapterBlockMeta,
  elementNames: string[],
): void {
  const hasParams = block.params.length > 0;
  const baseParamsName = `${block.name}Params`;

  builder.line(
    `type ${componentName}Props<TagName extends keyof JSX.IntrinsicElements = 'div'> = {`,
  );
  builder.indent((fields) => {
    fields.line(`/** HTML tag to render as. */`);
    fields.line(`as?: TagName;`);
    if (hasParams) {
      fields.line(`/** ECSS block params. */`);
      const marker = block.hasRequiredParams ? '' : '?';
      fields.line(`params${marker}: ${baseParamsName};`);
    }
  });
  builder.line(`} & JSX.IntrinsicElements[TagName];`);
  builder.blank();

  // Element props types — same generic-`TagName` shape, no params.
  for (const elementName of elementNames) {
    const propsName = `${componentName}${elementName}Props`;

    builder.line(
      `type ${propsName}<TagName extends keyof JSX.IntrinsicElements = 'div'> = {`,
    );
    builder.indent((fields) => {
      fields.line(`/** HTML tag to render as. */`);
      fields.line(`as?: TagName;`);
    });
    builder.line(`} & JSX.IntrinsicElements[TagName];`);
    builder.blank();
  }

  if (block.docComment) {
    for (const line of jsdocBlock(block.docComment, '')) {
      builder.line(line);
    }
  }

  if (elementNames.length > 0) {
    // Parentheses around the call signature are NOT optional — without
    // them, `& { Icon: … }` binds to the return type (`JSX.Element`), so
    // `EButton` would type-check as a plain function with no static members.
    builder.line(
      `export declare const ${componentName}: (<TagName extends keyof JSX.IntrinsicElements = 'div'>(props: ${componentName}Props<TagName>) => JSX.Element) & {`,
    );
    builder.indent((sub) => {
      for (const elementName of elementNames) {
        const propsName = `${componentName}${elementName}Props`;

        sub.line(
          `${elementName}: <TagName extends keyof JSX.IntrinsicElements = 'div'>(props: ${propsName}<TagName>) => JSX.Element;`,
        );
      }
    });
    builder.line('};');
  } else {
    builder.line(
      `export declare const ${componentName}: <TagName extends keyof JSX.IntrinsicElements = 'div'>(props: ${componentName}Props<TagName>) => JSX.Element;`,
    );
  }

  builder.blank();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the DTS + `.jsx` component files for SolidJS components
 * wrapping ECSS blocks.
 *
 * Like Svelte and Astro (and unlike React/Vue inline adapters), this
 * adapter is *module-based*:
 *   - Returns `files: [<index.ts>, <Block>.jsx, <Element>.jsx, ...]`
 *     in {@link AdapterOutput.files} — the vite-plugin writes them to
 *     `.ecss/solid/<rel>/<basename>.ecss/`.
 *   - Returns `body: ''` (no inline contribution) and `imports: []`.
 *   - The adapter declares `entry: './index.ts'` statically so the
 *     vite-plugin's `resolveId` hook redirects bare `import './X.ecss'`
 *     to the generated `index.ts`.
 *
 * Why not inline like React?  Solid uses JSX, and JSX compilation
 * happens via `vite-plugin-solid` which only processes `.tsx`/`.jsx`
 * files (by extension). Inlining JSX into our `.ecss`-compiled JS output
 * would never get transformed. Emitting real component files lets
 * Solid's normal toolchain handle them.
 *
 * The component files are plain `.jsx` (no TS): consumer types come from
 * the ghost `.ecss.d.ts`, so the on-disk components need no annotations,
 * and `.jsx` works the same whether the consuming project is JS or TS.
 *
 * Each `@block` produces one `<Prefix><Block>.jsx` (root component) and
 * one `<Prefix><Block><Element>.jsx` per `@element`. The `index.ts`
 * stitches them together via `Object.assign` so `<EButton.Icon>` works
 * via JSX's standard namespace-component syntax.
 */
export function generateSolidModule(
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

  // `JSX` only — the export is a generic function signature (not
  // `Component<P>`, which can't carry the `TagName` generic forward into
  // TSX call-site prop-checking; see `emitBlockDts`).
  dtsImports.push("import type { JSX } from 'solid-js';");

  const sourceSpecifier = computeSourceSpecifier(
    input.filePath,
    input.projectRoot,
  );

  const indexSections: string[] = [];

  for (const block of input.blocks) {
    const componentName = `${prefix}${block.name}`;
    const hasParams = block.params.length > 0;

    const elements: ElementInternal[] = block.elements.map((element) => ({
      name: element.name,
    }));

    files.push({
      relPath: `${componentName}.jsx`,
      content: emitComponentJsx(
        componentName,
        `blocks.${block.name}`,
        sourceSpecifier,
      ),
    });

    for (const element of block.elements) {
      const elementComponentName = `${componentName}${element.name}`;

      files.push({
        relPath: `${elementComponentName}.jsx`,
        content: emitComponentJsx(
          elementComponentName,
          `blocks.${block.name}.${element.name}`,
          sourceSpecifier,
        ),
      });
    }

    indexSections.push(emitIndexJsBlockSection(componentName, elements));

    emitBlockDts(
      dtsBody,
      componentName,
      block,
      elements.map((entry) => entry.name),
    );

    // Symbols for IDE go-to-definition (same convention as other adapters).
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

  const indexHeader = emitIndexJsHeader(sourceSpecifier);
  files.push({
    relPath: 'index.js',
    content: [indexHeader, ...indexSections].join('\n\n'),
  });

  return {
    body: '',
    dts: { body: dtsBody.toSource(), imports: dtsImports },
    files,
    imports: [],
    symbols,
  };
}
