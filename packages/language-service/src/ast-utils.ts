import type {
  BlockDecl,
  BlockItem,
  EcssStylesheet,
  IfChain,
} from '@ecss/compiler';
import type { Range } from 'vscode-languageserver-types';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface HasSpan {
  span: { column: number; endColumn: number; endLine: number; line: number };
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function findEnclosingBlock(
  ast: EcssStylesheet,
  line0: number,
): BlockDecl | null {
  for (const rule of ast.rules) {
    if (
      rule.kind === 'block' &&
      rule.block &&
      spanContainsLine(rule.block, line0)
    ) {
      return rule.block;
    }
  }
  return null;
}

export function spanContainsLine(node: HasSpan, line0: number): boolean {
  return line0 >= node.span.line - 1 && line0 <= node.span.endLine - 1;
}

export function spanToRange(span: {
  column: number;
  endColumn: number;
  endLine: number;
  line: number;
}): Range {
  return {
    start: { line: span.line - 1, character: span.column - 1 },
    end: { line: span.endLine - 1, character: span.endColumn - 1 },
  };
}

export function walkItems(
  items: BlockItem[],
  line0: number,
  visitor: (item: BlockItem) => void,
): void {
  for (const item of items) {
    visitor(item);
    if (item.kind === 'qualified-rule' && item.qualifiedRule) {
      walkItems(item.qualifiedRule.body, line0, visitor);
    } else if (item.kind === 'if-chain' && item.ifChain) {
      const chain: IfChain = item.ifChain;
      walkItems(chain.ifClause.body, line0, visitor);
      for (const clause of chain.elseIfClauses) {
        walkItems(clause.body, line0, visitor);
      }
      if (chain.elseBody) {
        walkItems(chain.elseBody, line0, visitor);
      }
    } else if (item.kind === 'element' && item.element) {
      walkItems(item.element.body, line0, visitor);
    } else if (item.kind === 'external' && item.external) {
      walkItems(item.external.body, line0, visitor);
    }
  }
}
