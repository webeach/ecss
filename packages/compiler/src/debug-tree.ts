import { walkBlockItems } from './block-walker';
import type {
  BlockItem,
  ConditionExpression,
  DebugStmt,
  IfChain,
  ResolvedBlock,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/** One `@if` / `@elseif` branch with its guard and pruned body. */
export interface DebugBranch {
  body: DebugNode[];
  condition: ConditionExpression;
}

/**
 * An `@if` / `@elseif` / `@else` chain that retains at least one
 * `@debug` statement somewhere inside one of its branches.
 *
 * Branches that produce no debug output after pruning are dropped:
 *   - an `elseIf` clause whose body collapses to `[]` is removed;
 *   - an `else` clause whose body collapses to `[]` is `undefined`;
 *   - if every branch (`if` + `elseIf` + `else`) collapses to `[]`,
 *     the entire chain is dropped from the tree.
 */
export interface DebugIf {
  branches: DebugBranch[];
  /** Optional `else` body; absent when the source has no `@else` or the body pruned to empty. */
  elseBody?: DebugNode[];
  kind: 'if';
}

/** A single `@debug` statement. */
export interface DebugLeaf {
  kind: 'debug';
  /** Original `@debug` AST node (carries args and source span). */
  statement: DebugStmt;
}

/**
 * A pruned, runtime-shaped projection of a block's `@debug` statements.
 *
 * The shape mirrors the source `@if` / `@elseif` / `@else` chains the
 * `@debug` nodes are nested inside, but drops every other construct
 * (CSS declarations, qualified rules, raw at-rules, top-level vars).
 *
 * The js-emitter walks this tree to generate the body of a per-block
 * debug walker function (`(values) => { … }`).
 */
export type DebugNode = DebugIf | DebugLeaf;

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Walks a body in source order and produces the corresponding flat list
 * of `DebugNode`s, recursing through `@if` chains and qualified rules.
 *
 * Const-substitution has already folded statically-known `@if` branches
 * to `{ kind: 'static', value }` conditions; we honour that here:
 *
 *   - a `static` true condition collapses to its body's debug nodes
 *     (the rest of the chain becomes unreachable);
 *   - a `static` false condition contributes nothing.
 *
 * Without this, the runtime walker would spend time evaluating
 * conditions that the compiler already proved one way or the other.
 */
function collectDebugNodes(items: BlockItem[]): DebugNode[] {
  const out: DebugNode[] = [];
  walkBlockItems(items, {
    debug(statement) {
      out.push({ kind: 'debug', statement });
    },
    qualifiedRule(rule) {
      // Nested qualified rules are part of the CSS surface area only;
      // their bodies execute the same `@if` machinery during runtime
      // selector evaluation. For `@debug` we simply lift the nested
      // statements up to the parent level — there is no DOM context
      // to gate them on at the JS-runtime layer.
      out.push(...collectDebugNodes(rule.body));
      return { recurse: false };
    },
    ifChain(chain) {
      const node = foldIfChain(chain);
      if (node) {
        out.push(node);
      }
      return { recurse: false };
    },
    // @element and @external bodies are collected separately via
    // buildElementDebugTree — exclude them here to avoid duplication.
    element() {
      return { recurse: false };
    },
    external() {
      return { recurse: false };
    },
  });
  return out;
}

/**
 * Folds an `@if` chain into a single `DebugIf` node, dropping branches
 * that produce no debug output and collapsing statically-resolved
 * conditions where possible:
 *
 *   - `static false` branches are removed (they never contribute).
 *   - The first `static true` branch absorbs the chain's tail: it
 *     becomes the effective `else`, and every later branch becomes
 *     unreachable and is discarded.
 *   - Branches whose body has no `@debug` are dropped (their guards
 *     would otherwise still need runtime evaluation for nothing).
 *
 * Returns `null` when nothing in the chain emits any `@debug`.
 */
function foldIfChain(chain: IfChain): DebugNode | null {
  const rawBranches: DebugBranch[] = [
    {
      condition: chain.ifClause.condition,
      body: collectDebugNodes(chain.ifClause.body),
    },
    ...chain.elseIfClauses.map((clause) => ({
      condition: clause.condition,
      body: collectDebugNodes(clause.body),
    })),
  ];
  const rawElseBody = chain.elseBody ? collectDebugNodes(chain.elseBody) : [];

  const branches: DebugBranch[] = [];
  let elseBody: DebugNode[] | undefined =
    rawElseBody.length > 0 ? rawElseBody : undefined;

  for (const branch of rawBranches) {
    if (isStaticFalse(branch.condition)) {
      continue;
    }

    if (isStaticTrue(branch.condition)) {
      // Unconditional branch: it absorbs the rest of the chain. If
      // there are preceding dynamic guards we keep them and treat
      // this branch's body as the new `else`; otherwise the body
      // simply replaces any previous else.
      elseBody = branch.body.length > 0 ? branch.body : undefined;
      break;
    }

    if (branch.body.length > 0) {
      branches.push(branch);
    }
  }

  if (branches.length === 0 && (!elseBody || elseBody.length === 0)) {
    return null;
  }

  return { kind: 'if', branches, elseBody };
}

function isStaticFalse(expression: ConditionExpression): boolean {
  return expression.kind === 'static' && expression.value === false;
}

function isStaticTrue(expression: ConditionExpression): boolean {
  return expression.kind === 'static' && expression.value === true;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Builds the debug tree for a single resolved block.
 *
 * Returns `null` when the block has no reachable `@debug` statements
 * (the typical case in production code) — emitters use this to skip
 * the per-block descriptor's `d` field entirely.
 *
 * @param block The resolved block whose body is scanned for `@debug` statements.
 */
export function buildDebugTree(block: ResolvedBlock): DebugNode[] | null {
  const nodes = collectDebugNodes(block.body);
  return nodes.length > 0 ? nodes : null;
}

/**
 * Builds the debug tree for a single `@element` body.
 *
 * Accepts the raw `BlockItem[]` body of one element (or the merged bodies
 * from multiple same-name `@element` declarations) and returns the pruned
 * debug tree, or `null` when there are no reachable `@debug` statements.
 *
 * @param body The raw body items of the `@element` declaration(s) to scan.
 */
export function buildElementDebugTree(body: BlockItem[]): DebugNode[] | null {
  const nodes = collectDebugNodes(body);
  return nodes.length > 0 ? nodes : null;
}
