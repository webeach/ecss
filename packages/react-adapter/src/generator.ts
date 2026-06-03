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
  reactMajor: number;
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

  // Props type for root — generic over the chosen `as` tag so the rest of
  // the HTML attributes (`href`, `type`, `aria-*`, …) narrow under it via
  // `JSX.IntrinsicElements[TagName]`.
  //
  // Required-vs-optional `params` mirrors the block-level requirement so
  // TypeScript catches missing params at the call site — same enforcement
  // the runtime validator does at runtime.
  builder.line(
    `type ${componentName}Props<TagName extends keyof JSX.IntrinsicElements = 'div'> = {`,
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

  // JSDoc on the generated `E<Block>` export — mirrors the JSDoc that the
  // transformer emits on `blocks.<Block>` so hover works the same way for
  // both `<EButton ... />` and `blocks.Button(...)`.
  if (block.docComment) {
    for (const line of jsdocBlock(block.docComment, '')) {
      builder.line(line);
    }
  }

  // Component type
  if (elementNames.length > 0) {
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

/**
 * Emits the shared component body — the `createElement(Element, { ... })`
 * call that every root and element component returns. The body is emitted at
 * depth+1 relative to the surrounding arrow-function header so the nesting
 * lines up with the function braces.
 */
function emitComponentBody(
  builder: CodeBuilder,
  resultExpression: string,
): void {
  builder.indent((body) => {
    body.line(`const r = ${resultExpression};`);
    body.line(`return createElement(Element, {`);
    body.indent((args) => {
      args.line(`ref,`);
      args.line(`className: r.class + (className ? ' ' + className : ''),`);
      args.line(`style: { ...r.cssVariables, ...style },`);
      args.line(`...r.dataAttributes,`);
      args.line(`...rest,`);
    });
    body.line(`}, children);`);
  });
}

/**
 * Emits a React-component closing line: `}` for the React 19 plain-arrow
 * form, `});` for the React 18 `forwardRef(...)` wrapped form.
 */
function emitComponentClose(
  builder: CodeBuilder,
  useForwardRef: boolean,
): void {
  builder.line(useForwardRef ? `});` : `};`);
}

/**
 * Emits the function-signature opener for a React component — either the
 * `forwardRef(...)` wrapped form (React 18) or the plain arrow form
 * (React 19+, where `ref` is just a regular prop).
 */
function emitComponentOpen(
  builder: CodeBuilder,
  internalName: string,
  paramsDestructure: string,
  useForwardRef: boolean,
): void {
  if (useForwardRef) {
    builder.line(
      `const ${internalName} = forwardRef(` +
        `({ children, className, style, as: Element = 'div', ${paramsDestructure}...rest }, ref) => {`,
    );
  } else {
    builder.line(
      `const ${internalName} = ` +
        `({ children, className, ref, style, as: Element = 'div', ${paramsDestructure}...rest }) => {`,
    );
  }
}

function emitElementComponent(
  builder: CodeBuilder,
  internalName: string,
  blockName: string,
  elementName: string,
  useForwardRef: boolean,
): void {
  emitComponentOpen(builder, internalName, '', useForwardRef);
  emitComponentBody(builder, `blocks.${blockName}.${elementName}()`);
  emitComponentClose(builder, useForwardRef);
}

function emitRootComponent(
  builder: CodeBuilder,
  internalName: string,
  blockName: string,
  hasParams: boolean,
  useForwardRef: boolean,
): void {
  const paramsDestructure = hasParams ? 'params, ' : '';
  const blockCall = hasParams
    ? `blocks.${blockName}(params)`
    : `blocks.${blockName}()`;

  emitComponentOpen(builder, internalName, paramsDestructure, useForwardRef);
  emitComponentBody(builder, blockCall);
  emitComponentClose(builder, useForwardRef);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the JS and DTS for React components wrapping ECSS blocks.
 */
export function generateReactModule(
  input: AdapterInput,
  opts: GeneratorOptions,
): AdapterOutput {
  const { prefix, reactMajor } = opts;
  const useForwardRef = reactMajor < 19;

  const jsImports: string[] = [];
  const dtsImports: string[] = [];
  const jsBody = new CodeBuilder();
  const dtsBody = new CodeBuilder();
  const symbols: AdapterSymbolEntry[] = [];

  if (input.blocks.length > 0) {
    if (useForwardRef) {
      jsImports.push("import { createElement, forwardRef } from 'react';");
    } else {
      jsImports.push("import { createElement } from 'react';");
    }
    dtsImports.push("import type { JSX } from 'react';");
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
      emitElementComponent(
        jsBody,
        internalName,
        block.name,
        element.name,
        useForwardRef,
      );
    }

    // Root component
    emitRootComponent(
      jsBody,
      rootInternalName,
      block.name,
      hasParams,
      useForwardRef,
    );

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
    // Interface names (EButtonParams, EButtonIconProps) are intentionally NOT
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
