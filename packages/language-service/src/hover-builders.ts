import type {
  BlockDecl,
  BlockItem,
  ConstDecl,
  EnumDecl,
  ParamDecl,
} from '@ecss/compiler';
import type { Position, Range } from 'vscode-languageserver-types';

import { resolveEnumValues } from './symbols';
import type { DocSymbols } from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

// ElementDecl is not exported from @ecss/compiler — extract it from BlockItem
type ElementDecl = Extract<BlockItem, { kind: 'element' }>['element'];

// ─── Public API ───────────────────────────────────────────────────────────────

export function buildBlockHover(block: BlockDecl): string {
  const extendsLabel = block.extends ? ` extends ${block.extends}` : '';
  const lines: string[] = [
    '```ecss',
    `@block ${block.name}${extendsLabel}`,
    '```',
  ];
  if (block.docComment) {
    lines.push('', block.docComment);
  }
  if (block.params.length) {
    lines.push(
      '',
      '**Parameters:**',
      ...block.params.map((blockParam) => {
        const optional = blockParam.optional ? '?' : '';
        const defaultLabel = blockParam.defaultValue
          ? ` = ${literalValueLabel(blockParam.defaultValue)}`
          : '';
        return `- \`${blockParam.name}${optional}\` — ${paramTypeLabel(blockParam)}${defaultLabel}`;
      }),
    );
  }
  return lines.join('\n');
}

export function buildConstHover(decl: ConstDecl): string {
  const typeLabel =
    decl.valueType === 'enum' ? (decl.enumName ?? '?') : decl.valueType;
  return [
    '```ecss',
    `@const ${decl.name} ${typeLabel}: ${literalValueLabel(decl.value)}`,
    '```',
  ].join('\n');
}

export function buildElementHover(element: ElementDecl): string {
  return [
    '```ecss',
    `@element ${element.name}`,
    '```',
    '',
    `Body: ${element.body.length} item(s)`,
  ].join('\n');
}

export function buildEnumHover(decl: EnumDecl, symbols: DocSymbols): string {
  const extendsLabel = decl.extends ? ` extends ${decl.extends}` : '';
  const values = resolveEnumValues(decl.name, symbols);
  const lines: string[] = [
    '```ecss',
    `@enum ${decl.name}${extendsLabel}`,
    '```',
  ];
  if (decl.docComment) {
    lines.push('', decl.docComment);
  }
  if (values.length) {
    lines.push(
      '',
      `**Values:** ${values.map((value) => `\`"${value}"\``).join(' | ')}`,
    );
  }
  return lines.join('\n');
}

export function buildParamHover(param: ParamDecl, symbols: DocSymbols): string {
  const typeLabel = paramTypeLabel(param);
  const optional = param.optional ? '?' : '';
  const defaultLabel = param.defaultValue
    ? ` = ${literalValueLabel(param.defaultValue)}`
    : '';
  const lines: string[] = [
    '```ecss',
    `@param ${param.name}${optional} ${typeLabel}${defaultLabel}`,
    '```',
  ];
  if (param.docComment) {
    lines.push('', param.docComment);
  }
  if (param.paramType === 'enum' && param.enumName) {
    const values = resolveEnumValues(param.enumName, symbols);
    if (values.length) {
      lines.push(
        '',
        `**Values:** ${values.map((value) => `\`"${value}"\``).join(' | ')}`,
      );
    }
  }
  return lines.join('\n');
}

export function literalValueLabel(
  value:
    | {
        boolean?: boolean;
        color?: string;
        kind: string;
        number?: number;
        string?: string;
        unitSuffix?: string;
      }
    | undefined,
): string {
  if (!value) {
    return '';
  }
  switch (value.kind) {
    case 'string':
      return `"${value.string ?? ''}"`;
    case 'number':
      return String(value.number ?? 0);
    case 'unit':
      return `${value.number ?? 0}${value.unitSuffix ?? ''}`;
    case 'boolean':
      return String(value.boolean);
    case 'null':
      return 'null';
    case 'color':
      return value.color ?? '';
    default:
      return '';
  }
}

export function paramRangeAtCursor(
  text: string,
  position: Position,
  word: string,
): Range {
  const lines = text.split('\n');
  const line = lines[position.line] ?? '';
  const index = line.lastIndexOf(word, position.character);
  const start = index >= 0 ? index : position.character;
  return {
    start: { line: position.line, character: start },
    end: { line: position.line, character: start + word.length },
  };
}

export function paramTypeLabel(param: ParamDecl): string {
  return param.paramType === 'enum' ? (param.enumName ?? '?') : param.paramType;
}
