import { assertNever } from './assert';
import type {
  BlockItem,
  ConstDecl,
  CssDeclaration,
  CssQualifiedRule,
  CssRawAtRule,
  DebugStmt,
  ElementDecl,
  ExternalDecl,
  IfChain,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Visitor callbacks for `walkBlockItems`. Container kinds (`qualifiedRule`,
 * `ifChain`, `element`, `external`) may return `{ recurse: false }` to
 * suppress automatic recursive descent into their children. Returning `void`
 * (or providing no handler at all) lets the walker recurse automatically.
 */
export interface BlockItemVisitor {
  atRule?(rule: CssRawAtRule): void;
  const?(declaration: ConstDecl): void;
  debug?(statement: DebugStmt): void;
  declaration?(declaration: CssDeclaration): void;
  element?(element: ElementDecl): { recurse: boolean } | void;
  external?(external: ExternalDecl): { recurse: boolean } | void;
  ifChain?(chain: IfChain): { recurse: boolean } | void;
  qualifiedRule?(rule: CssQualifiedRule): { recurse: boolean } | void;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Walks a flat `BlockItem[]` in source order, invoking visitor callbacks for
 * each item. Container kinds are recursed into automatically unless the
 * handler returns `{ recurse: false }`.
 *
 * @param items   The list of block body items to walk.
 * @param visitor Visitor callbacks invoked for each item kind encountered.
 */
export function walkBlockItems(
  items: BlockItem[],
  visitor: BlockItemVisitor,
): void {
  for (const item of items) {
    switch (item.kind) {
      case 'at-rule': {
        visitor.atRule?.(item.atRule);
        break;
      }
      case 'const': {
        visitor.const?.(item.constDecl);
        break;
      }
      case 'debug': {
        visitor.debug?.(item.debug);
        break;
      }
      case 'declaration': {
        visitor.declaration?.(item.declaration);
        break;
      }
      case 'element': {
        const result = visitor.element?.(item.element);

        if (result?.recurse !== false) {
          walkBlockItems(item.element.body, visitor);
        }
        break;
      }
      case 'external': {
        const result = visitor.external?.(item.external);

        if (result?.recurse !== false) {
          walkBlockItems(item.external.body, visitor);
        }
        break;
      }
      case 'if-chain': {
        const result = visitor.ifChain?.(item.ifChain);

        if (result?.recurse !== false) {
          walkBlockItems(item.ifChain.ifClause.body, visitor);

          for (const clause of item.ifChain.elseIfClauses) {
            walkBlockItems(clause.body, visitor);
          }

          if (item.ifChain.elseBody) {
            walkBlockItems(item.ifChain.elseBody, visitor);
          }
        }
        break;
      }
      case 'qualified-rule': {
        const result = visitor.qualifiedRule?.(item.qualifiedRule);

        if (result?.recurse !== false) {
          walkBlockItems(item.qualifiedRule.body, visitor);
        }
        break;
      }
      default: {
        assertNever(item, 'Unexpected block item');
      }
    }
  }
}
