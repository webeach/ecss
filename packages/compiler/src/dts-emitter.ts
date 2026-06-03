import { assertNever } from './assert';
import { CodeBuilder } from './codegen/builder';
import type { DtsModuleParts } from './codegen/dts-parts';
import type { ParsedImport } from './codegen/imports';
import type { EcssSymbolMap } from './symbols';
import type {
  EnumDocs,
  EnumMap,
  ResolvedBlock,
  ResolvedElement,
  ResolvedParam,
  Span,
  ValueType,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Input bag for {@link emitDts}.
 */
export interface EmitDtsOptions {
  /** Absolute path to the source `.ecss` file (used in symbol entries). */
  ecssFile: string;
  /** Optional map from enum name to attached JSDoc text. */
  enumDocs?: EnumDocs;
  /** Enum name → values map. */
  enums: EnumMap;
  /** Optional map from enum name to its source span (for navigation). */
  enumSpans?: Map<string, Span>;
  /** Resolved blocks from the transformer pipeline. */
  resolvedBlocks: ResolvedBlock[];
  /**
   * When provided, import shared types from this path (relative from the
   * ghost `.d.ts` file, e.g. `'../_ecss_shared.js'`). When absent, inline
   * the types directly.
   */
  sharedTypesPath?: string;
}

/**
 * Result of {@link emitDts}: the structured {@link DtsModuleParts} (pass
 * through {@link renderDtsModule} to obtain the final text) together with a
 * symbol map that the TypeScript plugin uses for go-to-definition navigation.
 */
export interface EmitDtsResult {
  parts: DtsModuleParts;
  symbols: EcssSymbolMap;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

const RESULT_FIELDS = [
  'class: string;',
  'cssVariables: Record<string, string>;',
  'dataAttributes: Record<string, string | boolean>;',
] as const;

const TS_STRING_ESCAPES: Record<string, string> = {
  '\b': '\\b',
  '\f': '\\f',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
  '\v': '\\v',
  "'": "\\'",
  '\\': '\\\\',
};

/** Allowed CSS unit suffixes — kept in sync with `packages/parser/src/literal.rs`. */
const UNITS = [
  '%',
  'cap',
  'ch',
  'cm',
  'cqb',
  'cqh',
  'cqi',
  'cqmax',
  'cqmin',
  'cqw',
  'deg',
  'dpcm',
  'dpi',
  'dppx',
  'dvh',
  'dvw',
  'em',
  'ex',
  'fr',
  'grad',
  'hz',
  'ic',
  'in',
  'khz',
  'lh',
  'lvh',
  'lvw',
  'mm',
  'ms',
  'pc',
  'pt',
  'px',
  'q',
  'rad',
  'rcap',
  'rch',
  'rem',
  'rex',
  'ric',
  'rlh',
  's',
  'svh',
  'svw',
  'turn',
  'vb',
  'vh',
  'vi',
  'vmax',
  'vmin',
  'vw',
  'x',
];

function baseType(type: ValueType, enumName?: string): string {
  switch (type) {
    case 'boolean':
      return 'boolean';
    case 'color':
      // Surface as `string` in TypeScript — runtime validation enforces the
      // hex / color-function shape, mirroring the `unit` approach.
      return 'string';
    case 'enum':
      return enumName ? `_Enum${enumName}` : 'string';
    case 'null':
      return 'null';
    case 'number':
      return 'number';
    case 'string':
      return 'string';
    case 'unit':
      return '_UnitValue';
    default:
      return assertNever(type, 'Unexpected ECSS value type');
  }
}

/**
 * Emits the leading auxiliary-types preamble: either an `import` of the
 * shared types (`_EcssResult` always, `_Unit` / `_UnitValue` when needed) or
 * inline type aliases when no shared types path is provided.
 */
/**
 * Result of {@link emitAuxiliaryTypes}: an optional `import` (rendered as a
 * {@link ParsedImport} so it slots into the structured module's import list)
 * and the inline type declarations (empty when `sharedTypesPath` is set).
 */
interface AuxiliaryTypes {
  import: ParsedImport | null;
  inlineTypes: string[];
}

function emitAuxiliaryTypes(
  sharedTypesPath: string | undefined,
  usesUnit: boolean,
): AuxiliaryTypes {
  if (sharedTypesPath) {
    const names = usesUnit
      ? ['_EcssResult', '_Unit', '_UnitValue']
      : ['_EcssResult'];

    return {
      import: {
        source: sharedTypesPath,
        sideEffectOnly: false,
        // The whole import is type-only — same semantics as the previous
        // per-specifier `import { type _Foo, type _Bar }` form; we use the
        // statement-level `import type { … }` shape because it's what
        // `ParsedImport` natively expresses.
        isTypeOnly: true,
        named: names.map((name) => ({ imported: name, local: name })),
      },
      inlineTypes: [],
    };
  }

  const inlineTypes: string[] = [];

  if (usesUnit) {
    inlineTypes.push(`type _Unit = ${UNITS.map(tsStringLiteral).join(' | ')};`);
    inlineTypes.push(`type _UnitValue = \`\${number}\${_Unit}\`;`);
  }

  inlineTypes.push(`type _EcssResult = ${resultObjectType()};`);

  return { import: null, inlineTypes };
}

/**
 * Emits the trailing `declare const blocks: { … }; export { blocks };`
 * declaration and registers each block name in the symbol map.
 */
function emitBlocksDeclaration(
  resolvedBlocks: ResolvedBlock[],
  reg: (key: string, span: Span) => void,
): string[] {
  const lines: string[] = ['declare const blocks: {'];

  for (const block of resolvedBlocks) {
    lines.push(...emitFunctionType(block));
    // Register the block name so cmd+click on `blocks.Button` navigates to the
    // @block declaration in .ecss.
    reg(block.name, block.span);
  }

  lines.push('};');
  lines.push(`export { blocks };`);
  lines.push('');

  return lines;
}

function emitElementResultInterface(
  block: ResolvedBlock,
  element: ResolvedElement,
): string[] {
  return [
    `interface ${block.name}${element.name}Result extends _EcssResult {}`,
  ];
}

/**
 * Emits one string-union `type _Enum<Name>` declaration per used enum
 * (sorted alphabetically for build determinism) and registers each enum name
 * in the symbol map.
 */
function emitEnumTypes(
  usedEnums: ReadonlySet<string>,
  enums: EnumMap,
  enumDocs: EnumDocs | undefined,
  enumSpans: Map<string, Span> | undefined,
  reg: (key: string, span: Span) => void,
): string[] {
  if (usedEnums.size === 0) {
    return [];
  }

  const lines: string[] = [];

  // Enum types are prefixed with `_Enum` to avoid collisions with block
  // interface names (e.g. an @enum named ButtonParams would otherwise clash
  // with the generated `export interface ButtonParams`).
  for (const enumName of [...usedEnums].sort()) {
    const values = enums[enumName];

    if (!values) {
      continue;
    }

    const doc = enumDocs?.[enumName];

    if (doc) {
      lines.push(...jsdocBlock(doc, ''));
    }

    const union =
      values.length > 0 ? values.map(tsStringLiteral).join(' | ') : 'never';

    lines.push(`type _Enum${enumName} = ${union};`);

    const enumSpan = enumSpans?.get(enumName);

    if (enumSpan) {
      reg(enumName, enumSpan);
    }
  }

  lines.push('');

  return lines;
}

function emitFunctionType(block: ResolvedBlock): string[] {
  const lines: string[] = [];

  // JSDoc for the block — attached to the entry inside `declare const blocks`,
  // indented one level (2 spaces) since we're inside the `{ ... }` literal.
  if (block.docComment) {
    lines.push(...jsdocBlock(block.docComment, '  '));
  }

  // Build the call signature for the block factory.
  const callSig =
    block.params.length === 0
      ? `() => ${block.name}Result`
      : `(params?: ${block.name}Params) => ${block.name}Result`;

  // If there are no elements the type is just the call signature.
  if (block.elements.length === 0) {
    lines.push(`  ${block.name}: ${callSig};`);
    return lines;
  }

  // With elements: an intersection of the call signature (wrapped in parens
  // to form a valid TypeScript function type in an intersection) with an
  // object type that has one property per element (each a parameter-less
  // factory).
  //   Button: ((params?: ButtonParams) => ButtonResult) & {
  //     Text: () => ButtonTextResult;
  //     Icon: () => ButtonIconResult;
  //   };
  lines.push(`  ${block.name}: (${callSig}) & {`);

  for (const element of block.elements) {
    lines.push(
      `    ${element.name}: () => ${block.name}${element.name}Result;`,
    );
  }

  lines.push(`  };`);

  return lines;
}

function emitParamsInterface(block: ResolvedBlock): string[] {
  const lines: string[] = [];

  lines.push(`export interface ${block.name}Params {`);

  for (const param of block.params) {
    if (param.docComment) {
      lines.push(...jsdocBlock(param.docComment, '  '));
    }

    // Required params (`@param --x type`, no `?` suffix) get a non-optional
    // field so TypeScript enforces presence at the call site — matches the
    // runtime validation in `createBlockWithValidation`. Optional params
    // (`@param --x? type`) keep the `?:` marker AND get `| null` in their
    // type to allow explicit clearing.
    const optionalMarker = param.optional ? '?' : '';

    lines.push(
      `  ${tsPropertyName(param.camelName)}${optionalMarker}: ${paramType(param)};`,
    );
  }

  lines.push('}');

  return lines;
}

function emitResultInterface(block: ResolvedBlock): string[] {
  return [`interface ${block.name}Result extends _EcssResult {}`];
}

function escapeTsStringChar(char: string): string {
  return (
    TS_STRING_ESCAPES[char] ??
    `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`
  );
}

function paramType(param: ResolvedParam): string {
  const base = baseType(param.type, param.enumName);
  return param.optional ? `${base} | null` : base;
}

function resultObjectType(): string {
  return `{ ${RESULT_FIELDS.join(' ')} }`;
}

function tsPropertyName(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : tsStringLiteral(name);
}

function tsStringLiteral(value: string): string {
  return `'${value.replace(/['\\\x00-\x1f\u2028\u2029]/g, (char) => {
    return escapeTsStringChar(char);
  })}'`;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Generates the TypeScript declaration (`.d.ts`) source for all resolved
 * `@block` entries and a symbol map for IDE navigation.
 *
 * Emits:
 *   - When `sharedTypesPath` is provided: imports `_EcssResult` (always) and
 *     `_Unit` / `_UnitValue` (when needed) from the shared `_ecss_shared.d.ts`.
 *     Otherwise inlines those types directly.
 *   - One string-union `type` per `@enum` actually referenced by a param
 *     (sorted alphabetically for build determinism).
 *   - A `<Name>Result` interface per block, extending `_EcssResult`.
 *   - A `<Name>Params` interface per block with parameters.
 *   - `declare const blocks: { Block1: …; … }; export { blocks };`
 *
 * @param options Input bag containing the resolved blocks, enums, enum spans,
 *                source file path, and optional shared types path.
 */
export function emitDts(options: EmitDtsOptions): EmitDtsResult {
  const {
    ecssFile,
    enumDocs,
    enums,
    enumSpans,
    resolvedBlocks,
    sharedTypesPath,
  } = options;

  const symbols: EcssSymbolMap = new Map();
  const reg = (key: string, span: Span): void => {
    symbols.set(key, { ecssFile, span });
  };

  // Detect which auxiliary types are needed.
  const usedEnums = new Set<string>();
  let usesUnit = false;

  for (const block of resolvedBlocks) {
    for (const param of block.params) {
      if (param.enumName) {
        usedEnums.add(param.enumName);
      }
      if (param.type === 'unit') {
        usesUnit = true;
      }
    }
  }

  const aux = emitAuxiliaryTypes(sharedTypesPath, usesUnit);
  const imports: ParsedImport[] = aux.import ? [aux.import] : [];

  const declarations = new CodeBuilder();

  for (const line of aux.inlineTypes) {
    declarations.line(line);
  }

  // Blank separator after inline auxiliary types (matching the trailing
  // blank the legacy `emitAuxiliaryTypes` always appended). When the import
  // path is used, no inline types are emitted and no blank is needed.
  if (aux.inlineTypes.length > 0) {
    declarations.blank();
  }

  for (const line of emitEnumTypes(
    usedEnums,
    enums,
    enumDocs,
    enumSpans,
    reg,
  )) {
    declarations.line(line);
  }

  for (const block of resolvedBlocks) {
    for (const line of emitResultInterface(block)) {
      declarations.line(line);
    }
    declarations.blank();

    if (block.params.length > 0) {
      for (const line of emitParamsInterface(block)) {
        declarations.line(line);
      }
      declarations.blank();

      // Register individual param fields for per-param navigation to .ecss.
      // The *Params interface itself is intentionally NOT registered so that
      // cmd+click on `ButtonParams` navigates to the .d.ts declaration.
      for (const param of block.params) {
        reg(`${block.name}Params.${param.camelName}`, param.span);
      }
    }

    for (const element of block.elements) {
      for (const line of emitElementResultInterface(block, element)) {
        declarations.line(line);
      }
      declarations.blank();
    }
  }

  for (const line of emitBlocksDeclaration(resolvedBlocks, reg)) {
    declarations.line(line);
  }

  const parts: DtsModuleParts = {
    imports,
    declarations,
    postamble: null,
  };

  return { parts, symbols };
}

/**
 * Generates the content of the shared `_ecss_shared.d.ts` file that is
 * written once per project under `<root>/.ecss/types/_ecss_shared.d.ts`.
 *
 * Exports three types that every per-file ghost `.d.ts` imports instead of
 * inlining:
 *   - `_Unit`       — union of all valid CSS unit suffixes
 *   - `_UnitValue`  — `\`\${number}\${_Unit}\`` template-literal
 *   - `_EcssResult` — shape returned by every block factory
 *
 * The leading underscore keeps them out of user namespace so they never clash
 * with user-defined `@enum` types or block names.
 */
export function generateSharedDts(): string {
  const unitLiterals = UNITS.map(tsStringLiteral).join(' | ');
  return [
    `export type _Unit = ${unitLiterals};`,
    `export type _UnitValue = \`\${number}\${_Unit}\`;`,
    `export type _EcssResult = ${resultObjectType()};`,
    ``,
  ].join('\n');
}

// Renders a JSDoc-style comment block from a normalised `docComment` text.
// Single-line text → one-line `/** text * /` (closing intentionally split here
// to avoid breaking THIS JSDoc parser).
// Multiline text → multi-line block with leading ` * ` on each body line.
// Any literal end-of-comment sequence in the input is escaped so the output
// stays well-formed.
//
// @param text   Comment body — already trimmed and free of comment markers.
// @param indent String to prepend to every emitted line (e.g. `'  '` for
//               JSDoc on an indented field).
// @returns Array of lines (no trailing newline on the last entry).
export function jsdocBlock(text: string, indent: string): string[] {
  const safe = text.replace(/\*\//g, '* /');
  const lines = safe.split('\n');

  if (lines.length === 1) {
    return [`${indent}/** ${lines[0]} */`];
  }

  const out: string[] = [`${indent}/**`];

  for (const line of lines) {
    out.push(line.length > 0 ? `${indent} * ${line}` : `${indent} *`);
  }

  out.push(`${indent} */`);

  return out;
}
