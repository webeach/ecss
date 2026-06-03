import {
  CodeBuilder,
  jsdocBlock,
  type AdapterBlockMeta,
  type AdapterInput,
  type AdapterOutput,
  type AdapterSymbolEntry,
} from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface GeneratorOptions {
  prefix: string;
}

interface ElementInternal {
  /** Fully-qualified generated class name (e.g. `'_EButtonIcon'`). */
  className: string;
  /** PascalCase element name (e.g. `'Icon'`). */
  name: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Emits one generated JS class for an `@element`. Each instance pulls the
 * static class string from `blocks.<Block>.<Element>()` once in its
 * constructor (the result is constant, no params).
 *
 * The class is emitted with a leading `_` so the public `export const
 * EButton.Icon = _EButtonIcon` keeps the user-facing name untouched
 * (mirrors the React adapter's `_EButton` / `EButton` split).
 */
function emitElementClass(
  builder: CodeBuilder,
  blockName: string,
  elementName: string,
  internalName: string,
): void {
  builder.line(`class ${internalName} extends EcssElement {`);
  builder.indent((body) => {
    body.line(`constructor(options = {}) {`);
    body.indent((ctor) => {
      ctor.line(`super(options);`);
      ctor.line(`this._applyResult(blocks.${blockName}.${elementName}());`);
    });
    body.line(`}`);
  });
  builder.line(`}`);
}

/**
 * Emits one generated JS class for an `@block`. Wires up `static`
 * properties for every `@element`, then forwards to `EcssBlock`'s
 * constructor with the `blocks.<Block>` factory.
 */
function emitRootClass(
  builder: CodeBuilder,
  blockName: string,
  internalName: string,
  elements: ElementInternal[],
): void {
  builder.line(`class ${internalName} extends EcssBlock {`);
  builder.indent((body) => {
    // Sub-component statics first so they're visible inside the
    // constructor too if the user ever needs `new (this.constructor as
    // typeof X).Icon()` patterns.
    for (const element of elements) {
      body.line(`static ${element.name} = ${element.className};`);
    }

    if (elements.length > 0) {
      body.blank();
    }

    body.line(`constructor(options = {}) {`);
    body.indent((ctor) => {
      ctor.line(`super(blocks.${blockName}, options);`);
    });
    body.line(`}`);
  });
  builder.line(`}`);
}

/**
 * Builds the DTS declarations block: per-element `declare class`
 * (extending `EcssElement<TagName>`) and a single root `declare class`
 * (extending `EcssBlock<TagName, <BlockName>Params>`) with `static` properties
 * pointing at the element classes.
 *
 * Generics on `TagName` give precise `this.element` typing for users who
 * pass `as: 'button'` etc.
 */
function emitBlockDts(
  builder: CodeBuilder,
  componentName: string,
  block: AdapterBlockMeta,
  elements: ElementInternal[],
): void {
  const hasParams = block.params.length > 0;
  const baseParamsName = `${block.name}Params`;

  // Per-element classes first — root references them via `typeof`.
  for (const element of elements) {
    const elementClassName = `${componentName}${element.name}`;

    builder.line(
      `export declare class ${elementClassName}<TagName extends AsTag = 'div'> extends EcssElement<TagName> {`,
    );
    builder.indent((members) => {
      members.line(`constructor(options?: EcssElementOptions<TagName>);`);
    });
    builder.line('}');
    builder.blank();
  }

  if (block.docComment) {
    for (const line of jsdocBlock(block.docComment, '')) {
      builder.line(line);
    }
  }

  // `Params` defaults to `Record<string, unknown>` so empty-block users
  // don't get a noisy generic error from `EcssBlock<TagName, never>`.
  const paramsTypeArg = hasParams ? baseParamsName : 'Record<string, unknown>';

  builder.line(
    `export declare class ${componentName}<TagName extends AsTag = 'div'> extends EcssBlock<TagName, ${paramsTypeArg}> {`,
  );
  builder.indent((members) => {
    for (const element of elements) {
      const elementClassName = `${componentName}${element.name}`;

      members.line(`static ${element.name}: typeof ${elementClassName};`);
    }

    if (elements.length > 0) {
      members.blank();
    }

    // Required-vs-optional params drives both:
    //  - the `params` field inside options (intersection override),
    //  - the entire `options` parameter (required when at least one
    //    `@param` is required — otherwise the user could omit options
    //    entirely and skip the required field).
    if (hasParams && block.hasRequiredParams) {
      members.line(
        `constructor(options: EcssBlockOptions<TagName, ${baseParamsName}> & { params: ${baseParamsName} });`,
      );
    } else if (hasParams) {
      members.line(
        `constructor(options?: EcssBlockOptions<TagName, ${baseParamsName}>);`,
      );
    } else {
      members.line(`constructor(options?: EcssBlockOptions<TagName>);`);
    }
  });
  builder.line('}');
  builder.blank();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates inline JS class definitions + DTS declarations for vanilla
 * DOM components wrapping ECSS blocks.
 *
 * Unlike module-based adapters (Svelte / Astro / Solid), this adapter
 * inlines everything into the `.ecss` module's body — no `.tsx` /
 * `.svelte` files written to disk. The user does
 * `import { EButton } from './Button.ecss'` and gets a JS class
 * extending {@link EcssBlock} they instantiate with `new EButton(...)`.
 *
 * CSS works through the standard Vite virtual `?ecss&lang.css` pipeline
 * (same as React / Vue / Solid) — no special on-disk `styles.css`
 * needed.
 */
export function generateDomModule(
  input: AdapterInput,
  opts: GeneratorOptions,
): AdapterOutput {
  const { prefix } = opts;

  const jsImports: string[] = [];
  const dtsImports: string[] = [];
  const jsBody = new CodeBuilder();
  const dtsBody = new CodeBuilder();
  const symbols: AdapterSymbolEntry[] = [];

  if (input.blocks.length === 0) {
    return {
      body: '',
      dts: { body: '', imports: [] },
      imports: [],
    };
  }

  jsImports.push(
    "import { EcssBlock, EcssElement } from '@ecss/dom-adapter/runtime';",
  );
  dtsImports.push(
    "import type { AsTag, EcssBlockOptions, EcssElementOptions } from '@ecss/dom-adapter/runtime';",
    "import { EcssBlock, EcssElement } from '@ecss/dom-adapter/runtime';",
  );

  for (const block of input.blocks) {
    const componentName = `${prefix}${block.name}`;
    const internalRootName = `_${componentName}`;
    const elements: ElementInternal[] = block.elements.map((element) => ({
      className: `_${componentName}${element.name}`,
      name: element.name,
    }));

    // 1. Element classes first (root references them via `static`).
    for (const element of block.elements) {
      const elementInternal = elements.find(
        (entry) => entry.name === element.name,
      )!;

      emitElementClass(
        jsBody,
        block.name,
        element.name,
        elementInternal.className,
      );
    }

    // 2. Root class.
    emitRootClass(jsBody, block.name, internalRootName, elements);

    // 3. Public exports — `_EButton` → `EButton` keeps the underscore
    //    convention out of user space.
    jsBody.line(`export const ${componentName} = ${internalRootName};`);
    jsBody.blank();

    // 4. DTS.
    emitBlockDts(dtsBody, componentName, block, elements);

    // 5. Symbols for IDE go-to-def (same convention as every other adapter).
    symbols.push({ name: componentName, span: block.span });

    if (block.params.length > 0) {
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
