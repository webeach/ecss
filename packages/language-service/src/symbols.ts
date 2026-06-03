import type { EcssStylesheet, ImportDecl } from '@ecss/compiler';

import type { DocSymbols } from './types';

// ─── Public API ───────────────────────────────────────────────────────────────

export function buildSymbols(ast: EcssStylesheet): {
  imports: ImportDecl[];
  symbols: DocSymbols;
} {
  const symbols: DocSymbols = {
    blocks: new Map(),
    enums: new Map(),
    topConsts: new Map(),
  };
  const imports: ImportDecl[] = [];
  for (const rule of ast.rules) {
    if (rule.kind === 'enum' && rule.enumDecl) {
      symbols.enums.set(rule.enumDecl.name, rule.enumDecl);
    } else if (rule.kind === 'block' && rule.block) {
      symbols.blocks.set(rule.block.name, rule.block);
    } else if (rule.kind === 'const' && rule.constDecl) {
      symbols.topConsts.set(rule.constDecl.name, rule.constDecl);
    } else if (rule.kind === 'import' && rule.importDecl) {
      imports.push(rule.importDecl);
    }
  }
  return { imports, symbols };
}

export function resolveEnumValues(
  enumName: string,
  symbols: DocSymbols,
  depth = 0,
): string[] {
  if (depth > 10) {
    return [];
  }
  const decl = symbols.enums.get(enumName);
  if (!decl) {
    return [];
  }
  const own = [...decl.values];
  if (decl.extends) {
    return [...resolveEnumValues(decl.extends, symbols, depth + 1), ...own];
  }
  return own;
}
