// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * A single named import specifier. `{ a }` produces `{ imported: 'a', local: 'a' }`;
 * `{ a as b }` produces `{ imported: 'a', local: 'b' }`.
 */
export interface NamedSpec {
  imported: string;
  local: string;
}

/**
 * Structured representation of a single-line ES module import statement.
 *
 * The compiler and adapters only ever emit single-line imports, so the parser
 * targets that subset only — it deliberately does not handle multi-line
 * imports with comments or unusual whitespace.
 */
export interface ParsedImport {
  /** `import F from 'x'` → `'F'`. */
  defaultLocal?: string;
  /** `import type …` (entire statement is a type-only import). */
  isTypeOnly: boolean;
  /** `import * as F from 'x'` → `'F'`. */
  namespaceLocal?: string;
  /** Named specifiers (`{ a, b as c }`). Empty when there are none. */
  named: NamedSpec[];
  /** `import 'x'` (no bindings at all). */
  sideEffectOnly: boolean;
  /** Module specifier — the string after `from`, or the bare specifier. */
  source: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Single-line import regex.
 *
 * Matches:
 *   - `import 'mod';`                       — side-effect only
 *   - `import type { A } from 'mod';`       — entire statement type-only
 *   - `import Foo from 'mod';`              — default
 *   - `import * as Foo from 'mod';`         — namespace
 *   - `import { a, b as c } from 'mod';`    — named
 *   - `import Foo, { a, b } from 'mod';`    — default + named
 *
 * Groups:
 *   1 — `'type'` if type-only, else `undefined`
 *   2 — default local name, if present
 *   3 — namespace local name, if present (mutually exclusive with named)
 *   4 — raw named specifiers string (inside braces), if present
 *   5 — module specifier (after `from`, or the bare side-effect form)
 */
const IMPORT_RE =
  /^import\s+(?:(type)\s+)?(?:(\w+)(?:\s*,\s*\{([^}]*)\})?|\*\s+as\s+(\w+)|\{([^}]*)\})?\s*(?:from\s+)?(["'])([^"']+)\6\s*;?\s*$/;

function parseNamedSpecs(raw: string): NamedSpec[] {
  const trimmed = raw.trim();

  if (trimmed === '') {
    return [];
  }

  return trimmed.split(',').map((part) => {
    const piece = part.trim();
    const asIdx = piece.indexOf(' as ');

    if (asIdx >= 0) {
      return {
        imported: piece.slice(0, asIdx).trim(),
        local: piece.slice(asIdx + 4).trim(),
      };
    }

    return { imported: piece, local: piece };
  });
}

function renderNamedSpecs(named: NamedSpec[]): string {
  return named
    .map((spec) =>
      spec.imported === spec.local
        ? spec.imported
        : `${spec.imported} as ${spec.local}`,
    )
    .join(', ');
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Merge a list of {@link ParsedImport}s, deduplicating by `(source, isTypeOnly)`.
 *
 * Within each group:
 *   - Named specifiers are unioned by `imported`. If two specifiers share
 *     the same `imported` but disagree on `local`, throws — caller-supplied
 *     imports are inconsistent.
 *   - `defaultLocal` is taken from the first import that has one; if a later
 *     import declares a different `defaultLocal` for the same source, throws.
 *   - `namespaceLocal` follows the same rule as `defaultLocal`.
 *   - A `sideEffectOnly` entry is absorbed when any non-side-effect entry
 *     exists for the same `(source, isTypeOnly)` group.
 *
 * `import type { X } from 'x'` and `import { X } from 'x'` are treated as
 * *different* groups (different `isTypeOnly`) and therefore not merged.
 *
 * Output order: first appearance of each `(source, isTypeOnly)` pair wins.
 *
 * @param imports Imports to merge.
 */
export function mergeImports(imports: ParsedImport[]): ParsedImport[] {
  const groups = new Map<string, ParsedImport>();
  const order: string[] = [];

  for (const imp of imports) {
    const key = `${imp.isTypeOnly ? 'T' : 'V'}::${imp.source}`;
    const existing = groups.get(key);

    if (!existing) {
      // Clone so callers can keep working with their inputs unchanged.
      groups.set(key, {
        ...imp,
        named: [...imp.named],
      });
      order.push(key);
      continue;
    }

    // Side-effect-only entry merges into any other entry of the same source
    // (absorbed). The presence of any non-side-effect data flips the merged
    // entry away from side-effect-only.
    if (imp.sideEffectOnly) {
      continue;
    }

    if (existing.sideEffectOnly) {
      existing.sideEffectOnly = false;
    }

    if (imp.defaultLocal !== undefined) {
      if (existing.defaultLocal === undefined) {
        existing.defaultLocal = imp.defaultLocal;
      } else if (existing.defaultLocal !== imp.defaultLocal) {
        throw new Error(
          `Conflicting default import for '${imp.source}': ` +
            `'${existing.defaultLocal}' vs '${imp.defaultLocal}'.`,
        );
      }
    }

    if (imp.namespaceLocal !== undefined) {
      if (existing.namespaceLocal === undefined) {
        existing.namespaceLocal = imp.namespaceLocal;
      } else if (existing.namespaceLocal !== imp.namespaceLocal) {
        throw new Error(
          `Conflicting namespace import for '${imp.source}': ` +
            `'* as ${existing.namespaceLocal}' vs '* as ${imp.namespaceLocal}'.`,
        );
      }
    }

    for (const spec of imp.named) {
      const dupe = existing.named.find(
        (item) => item.imported === spec.imported,
      );

      if (!dupe) {
        existing.named.push(spec);
        continue;
      }

      if (dupe.local !== spec.local) {
        throw new Error(
          `Conflicting local name for '{ ${spec.imported} }' from '${imp.source}': ` +
            `'${dupe.local}' vs '${spec.local}'.`,
        );
      }
    }
  }

  return order.map((key) => groups.get(key)!);
}

/**
 * Parse a single-line ES module import statement into a {@link ParsedImport}.
 *
 * Throws when the line is not a recognised single-line import form. The
 * compiler and adapters only ever emit single-line imports, so anything that
 * doesn't match is treated as a programming error worth surfacing.
 *
 * @param line Source text of a single import statement (with or without `;`).
 */
export function parseImport(line: string): ParsedImport {
  const trimmed = line.trim();
  const match = IMPORT_RE.exec(trimmed);

  if (!match) {
    throw new Error(
      `Failed to parse import statement: ${JSON.stringify(line)}`,
    );
  }

  const isTypeOnly = match[1] === 'type';
  const defaultLocal = match[2];
  const defaultNamedRaw = match[3];
  const namespaceLocal = match[4];
  const standaloneNamedRaw = match[5];
  const source = match[7];

  // Side-effect form: `import 'x';` — no bindings of any kind.
  const sideEffectOnly =
    defaultLocal === undefined &&
    namespaceLocal === undefined &&
    standaloneNamedRaw === undefined &&
    defaultNamedRaw === undefined;

  const namedRaw = defaultNamedRaw ?? standaloneNamedRaw;

  return {
    defaultLocal,
    isTypeOnly,
    namespaceLocal,
    named: namedRaw !== undefined ? parseNamedSpecs(namedRaw) : [],
    sideEffectOnly,
    source,
  };
}

/** Convenience: parse an array of single-line import statements. */
export function parseImports(lines: string[]): ParsedImport[] {
  return lines.map(parseImport);
}

/**
 * Render a {@link ParsedImport} back to a single-line ES import statement,
 * with a trailing `;`. Round-trips: `parseImport(renderImport(x))` ≡ `x` for
 * any valid `x` (modulo whitespace and irrelevant ordering of named specs).
 */
export function renderImport(imp: ParsedImport): string {
  const typePrefix = imp.isTypeOnly ? 'type ' : '';

  if (imp.sideEffectOnly) {
    return `import '${imp.source}';`;
  }

  const head: string[] = [];

  if (imp.defaultLocal !== undefined) {
    head.push(imp.defaultLocal);
  }

  if (imp.namespaceLocal !== undefined) {
    head.push(`* as ${imp.namespaceLocal}`);
  } else if (imp.named.length > 0) {
    head.push(`{ ${renderNamedSpecs(imp.named)} }`);
  }

  return `import ${typePrefix}${head.join(', ')} from '${imp.source}';`;
}
