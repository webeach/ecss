import {
  CodeBuilder,
  jsdocBlock,
  type AdapterBlockMeta,
  type AdapterInput,
  type AdapterOutput,
  type AdapterSymbolEntry,
} from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

interface ElementInternal {
  internalName: string;
  name: string;
}

export interface GeneratorOptions {
  prefix: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

function emitBlockDts(
  builder: CodeBuilder,
  componentName: string,
  block: AdapterBlockMeta,
  elementNames: string[],
): void {
  const hasParams = block.params.length > 0;
  // Reference the base-DTS params interface (e.g. `ButtonParams`) exported by
  // the transformer. No duplicate `E{Name}Params` generated in the adapter.
  const baseParamsName = `${block.name}Params`;

  // Props interface — generic over the chosen `as` tag so the rest of
  // the HTML attributes (`href`, `type`, `aria-*`, …) narrow under it via
  // `IntrinsicElementAttributes[TagName]` at the export site below.
  //
  // Required-vs-optional `params` mirrors the block-level requirement so
  // TypeScript catches missing params at the call site — same enforcement
  // the runtime validator does at runtime.
  builder.line(
    `interface ${componentName}Props<TagName extends keyof IntrinsicElementAttributes = 'div'> {`,
  );
  builder.indent((fields) => {
    fields.line(`/** HTML tag to render as. */`);
    fields.line(`as?: TagName;`);
    if (hasParams) {
      const marker = block.hasRequiredParams ? '' : '?';
      fields.line(`/** ECSS block params. */`);
      fields.line(`params${marker}: ${baseParamsName};`);
    }
  });
  builder.line('}');
  builder.blank();

  // Element props interfaces — same generic-`TagName` shape, no params.
  for (const elementName of elementNames) {
    const propsName = `${componentName}${elementName}Props`;

    builder.line(
      `interface ${propsName}<TagName extends keyof IntrinsicElementAttributes = 'div'> {`,
    );
    builder.indent((fields) => {
      fields.line(`/** HTML tag to render as. */`);
      fields.line(`as?: TagName;`);
    });
    builder.line('}');
    builder.blank();
  }

  // JSDoc on the generated `E<Block>` export — mirrors the JSDoc that the
  // transformer emits on `blocks.<Block>` so hover works the same way for
  // both `<EButton ... />` and `blocks.Button(...)`.
  if (block.docComment) {
    for (const line of jsdocBlock(block.docComment, '')) {
      builder.line(line);
    }
  }

  // Generic-functional-component signature — Vue 3.3+ vue-tsc resolves
  // this in `.vue` templates and `.tsx`, narrowing
  // `IntrinsicElementAttributes[TagName]` for the chosen tag. We can't use
  // `FunctionalComponent<Props>` here because that type doesn't carry a
  // generic parameter forward into the template's prop-checking step.
  const rootCall = `<TagName extends keyof IntrinsicElementAttributes = 'div'>(props: ${componentName}Props<TagName> & IntrinsicElementAttributes[TagName]) => VNode`;

  if (elementNames.length > 0) {
    // Parentheses around the call signature are NOT optional here — without
    // them, `& { Icon: … }` binds to `any` (the function's return type), so
    // `EButton` would be typed as a plain function with no static members.
    builder.line(`export declare const ${componentName}: (${rootCall}) & {`);
    builder.indent((sub) => {
      for (const elementName of elementNames) {
        const propsName = `${componentName}${elementName}Props`;

        sub.line(
          `${elementName}: <TagName extends keyof IntrinsicElementAttributes = 'div'>(props: ${propsName}<TagName> & IntrinsicElementAttributes[TagName]) => VNode;`,
        );
      }
    });
    builder.line('};');
  } else {
    builder.line(`export declare const ${componentName}: ${rootCall};`);
  }

  builder.blank();
}

/**
 * Emits the shared component body — the function body that builds the result
 * descriptor, calls `h(...)`, and returns the VNode. The body is emitted at
 * depth+1 relative to the surrounding arrow-function header so the nesting
 * lines up with the function braces.
 */
function emitComponentBody(
  builder: CodeBuilder,
  resultExpression: string,
): void {
  builder.indent((body) => {
    body.line(`const r = ${resultExpression};`);
    body.line(`return h(props.as ?? 'div', {`);
    body.indent((args) => {
      args.line(`class: r.class,`);
      args.line(`style: r.cssVariables,`);
      args.line(`...r.dataAttributes,`);
    });
    body.line(`}, slots.default?.());`);
  });
}

/**
 * Emits a runtime `props` array on the component so Vue knows which keys are
 * props (and not fallthrough attrs). Kept as a simple string array — runtime
 * type validation is intentionally skipped; the precise `EButtonProps` shape
 * in the generated `.d.ts` is the single source of truth for users.
 */
function emitComponentProps(
  builder: CodeBuilder,
  internalName: string,
  hasParams: boolean,
): void {
  const propNames = hasParams ? `['as', 'params']` : `['as']`;
  builder.line(`${internalName}.props = ${propNames};`);
}

function emitElementComponent(
  builder: CodeBuilder,
  internalName: string,
  blockName: string,
  elementName: string,
): void {
  builder.line(`const ${internalName} = (props, { slots }) => {`);
  emitComponentBody(builder, `blocks.${blockName}.${elementName}()`);
  builder.line(`};`);
  emitComponentProps(builder, internalName, false);
}

function emitRootComponent(
  builder: CodeBuilder,
  internalName: string,
  blockName: string,
  hasParams: boolean,
): void {
  const blockCall = hasParams
    ? `blocks.${blockName}(props.params)`
    : `blocks.${blockName}()`;

  builder.line(`const ${internalName} = (props, { slots }) => {`);
  emitComponentBody(builder, blockCall);
  builder.line(`};`);
  emitComponentProps(builder, internalName, hasParams);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the JS and DTS for Vue 3 components wrapping ECSS blocks.
 *
 * Each `@block` becomes a Vue functional component:
 *   `(props, { slots }) => h(props.as ?? 'div', { class, style, ...data }, slots.default?.())`
 *
 * Sub-components (`@element`) are attached as static properties on the root
 * component via `Object.assign`, mirroring the React adapter's pattern so
 * `<EButton.Icon />` works identically in both frameworks.
 *
 * `class` / `style` / `data-*` attributes from the consumer fall through to
 * the root element automatically (Vue's default `inheritAttrs` behaviour),
 * with `class` and `style` smart-merged with the ECSS-generated values.
 */
export function generateVueModule(
  input: AdapterInput,
  opts: GeneratorOptions,
): AdapterOutput {
  const { prefix } = opts;

  const jsImports: string[] = [];
  const dtsImports: string[] = [];
  const jsBody = new CodeBuilder();
  const dtsBody = new CodeBuilder();
  const symbols: AdapterSymbolEntry[] = [];

  if (input.blocks.length > 0) {
    jsImports.push("import { h } from 'vue';");
    // `IntrinsicElementAttributes` (Vue 3.3+) is the per-tag attribute map
    // we use to narrow rest-attributes under `as`. `VNode` is the precise
    // return type of our generated `h(props.as ?? 'div', …)` call — we
    // don't lean on `FunctionalComponent<P>` because that type doesn't
    // carry a generic param forward to vue-tsc's template-prop-check
    // step (see `emitBlockDts`).
    dtsImports.push(
      "import type { IntrinsicElementAttributes, VNode } from 'vue';",
    );
  }

  for (const block of input.blocks) {
    const componentName = `${prefix}${block.name}`;
    // The block root uses the component name directly (no suffix) to avoid
    // colliding with an @element also named "Root".
    const rootInternalName = `_${componentName}`;
    const hasParams = block.params.length > 0;

    // Generate sub-component internals first.
    // Double-underscore separator prevents name collisions with the root.
    const elementInternals: ElementInternal[] = [];

    for (const element of block.elements) {
      const internalName = `_${componentName}__${element.name}`;

      elementInternals.push({ internalName, name: element.name });
      emitElementComponent(jsBody, internalName, block.name, element.name);
    }

    // Root component
    emitRootComponent(jsBody, rootInternalName, block.name, hasParams);

    // Export: Object.assign for sub-components, or direct export
    if (elementInternals.length > 0) {
      const subParts = elementInternals
        .map((entry) => `${entry.name}: ${entry.internalName}`)
        .join(', ');

      jsBody.line(
        `export const ${componentName} = Object.assign(${rootInternalName}, { ${subParts} });`,
      );
    } else {
      jsBody.line(`export const ${componentName} = ${rootInternalName};`);
    }

    jsBody.blank();

    // DTS + symbols
    emitBlockDts(
      dtsBody,
      componentName,
      block,
      elementInternals.map((entry) => entry.name),
    );

    // Register symbols for IDE go-to-definition.
    // - Component name (EButton) → navigates to @block in .ecss.
    // - Param fields (EButtonParams.theme) → navigate to @param in .ecss.
    // Interface names (EButtonProps, EButtonIconProps) are intentionally NOT
    // registered so TypeScript navigates to the generated .d.ts cache instead.
    symbols.push({ name: componentName, span: block.span });

    if (block.params.length > 0) {
      // Param fields: containerName matches the base-DTS interface (BlockParams).
      for (const param of block.params) {
        symbols.push({
          containerName: `${block.name}Params`,
          name: param.camelName,
          span: param.span,
        });
      }
    }
  }

  return {
    body: jsBody.toSource(),
    dts: {
      body: dtsBody.toSource(),
      imports: dtsImports,
    },
    imports: jsImports,
    symbols,
  };
}
