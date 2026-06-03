import {
  CompletionItem,
  CompletionItemKind,
} from 'vscode-languageserver-types';

// ─── Public API ───────────────────────────────────────────────────────────────

export const ECSS_AT_KEYWORDS: CompletionItem[] = [
  {
    label: 'block',
    kind: CompletionItemKind.Keyword,
    insertText: 'block ${1:Name} {\n\t$0\n}',
    insertTextFormat: 2,
    documentation: 'Defines an ECSS block',
  },
  {
    label: 'enum',
    kind: CompletionItemKind.Keyword,
    insertText: 'enum ${1:Name} {\n\tvalues: $0;\n}',
    insertTextFormat: 2,
    documentation: 'Defines an enum type',
  },
  {
    label: 'const',
    kind: CompletionItemKind.Keyword,
    insertText: 'const ${1:--name} ${2:string}: $0;',
    insertTextFormat: 2,
    documentation: 'Declares a typed constant',
  },
  {
    label: 'import',
    kind: CompletionItemKind.Keyword,
    insertText: "import { $1 } from '$0';",
    insertTextFormat: 2,
    documentation: 'Imports from another ECSS file',
  },
  {
    label: 'param',
    kind: CompletionItemKind.Keyword,
    insertText: 'param ${1:--name} ${2:string};',
    insertTextFormat: 2,
    documentation: 'Declares a block parameter',
  },
  {
    label: 'element',
    kind: CompletionItemKind.Keyword,
    insertText: 'element ${1:Name} {\n\t$0\n}',
    insertTextFormat: 2,
    documentation: 'Declares an element sub-component',
  },
  {
    label: 'external',
    kind: CompletionItemKind.Keyword,
    insertText: 'external ${1:Block} {\n\t$0\n}',
    insertTextFormat: 2,
    documentation: 'Applies styles to an external block',
  },
  {
    label: 'if',
    kind: CompletionItemKind.Keyword,
    insertText: 'if (${1:--condition}) {\n\t$0\n}',
    insertTextFormat: 2,
    documentation: 'Conditional block',
  },
  {
    label: 'elseif',
    kind: CompletionItemKind.Keyword,
    insertText: 'elseif (${1:--condition}) {\n\t$0\n}',
    insertTextFormat: 2,
  },
  {
    label: 'else',
    kind: CompletionItemKind.Keyword,
    insertText: 'else {\n\t$0\n}',
    insertTextFormat: 2,
  },
  {
    label: 'debug',
    kind: CompletionItemKind.Keyword,
    insertText: 'debug $0;',
    insertTextFormat: 2,
    documentation: 'Emits debug output at compile time',
  },
  {
    label: 'media',
    kind: CompletionItemKind.Keyword,
    insertText: 'media ${1:(max-width: 768px)} {\n\t$0\n}',
    insertTextFormat: 2,
  },
  {
    label: 'supports',
    kind: CompletionItemKind.Keyword,
    insertText: 'supports ${1:(display: grid)} {\n\t$0\n}',
    insertTextFormat: 2,
  },
  {
    label: 'keyframes',
    kind: CompletionItemKind.Keyword,
    insertText: 'keyframes ${1:name} {\n\t$0\n}',
    insertTextFormat: 2,
  },
  {
    label: 'layer',
    kind: CompletionItemKind.Keyword,
    insertText: 'layer ${1:name} {\n\t$0\n}',
    insertTextFormat: 2,
  },
];

export const PRIMITIVE_TYPES: CompletionItem[] = [
  'string',
  'number',
  'unit',
  'boolean',
  'null',
  'color',
].map((typeName) => ({
  label: typeName,
  kind: CompletionItemKind.TypeParameter,
  documentation: `ECSS primitive type: ${typeName}`,
}));
