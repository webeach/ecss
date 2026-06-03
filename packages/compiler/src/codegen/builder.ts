import type { SourceMapping } from '../sourcemap';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * Configuration accepted by the {@link CodeBuilder} constructor.
 */
export interface CodeBuilderOptions {
  /** Width of one indent level, in spaces. Defaults to `2`. */
  indentSpaces?: number;
}

/**
 * Mapping target for a single generated line: either a {@link SourceMapping}
 * (line maps back to a position in the source `.ecss` file) or `null` when
 * the line has no source attribution (boilerplate, prologue, etc.).
 */
export type LineMapping = SourceMapping | null;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Line-oriented code-generation buffer with a parallel array of per-line
 * source-map mapping targets.
 *
 * Owns the invariant `lines.length === mappings.length` — every API that
 * appends a line also appends exactly one mapping slot, so the two arrays
 * can never drift apart. This replaces the legacy pattern of two manually
 * synchronised `string[] + (SourceMapping|null)[]` arrays.
 *
 * @example Build a small module
 * ```ts
 * const cb = new CodeBuilder();
 * cb.line(`import { x } from 'lib';`);
 * cb.blank();
 * cb.line(`export function foo() {`, { sourceLine: 4, sourceColumn: 0 });
 * cb.indent((inner) => inner.line(`return x + 1;`));
 * cb.line(`}`);
 * const code = cb.toSource();
 * const maps = cb.toMappings();
 * ```
 */
export class CodeBuilder {
  private readonly out: string[] = [];
  private readonly maps: LineMapping[] = [];
  private readonly tab: string;

  private defaultSpan: LineMapping = null;
  private depth = 0;

  constructor(options: CodeBuilderOptions = {}) {
    this.tab = ' '.repeat(options.indentSpaces ?? 2);
  }

  /** Number of lines currently in the builder. */
  public get lineCount(): number {
    return this.out.length;
  }

  /** Read-only view of the lines (parallel to {@link mappings}). */
  public get lines(): readonly string[] {
    return this.out;
  }

  /** Read-only view of mappings (parallel to {@link lines}). */
  public get mappings(): readonly LineMapping[] {
    return this.maps;
  }

  /**
   * Append every (line, mapping) pair from `other` verbatim. Lines from
   * `other` keep their own indentation — they are not re-indented to this
   * builder's depth.
   */
  public append(other: CodeBuilder): this {
    const otherLines = other.out;
    const otherMaps = other.maps;

    for (let i = 0; i < otherLines.length; i++) {
      this.out.push(otherLines[i]);
      this.maps.push(otherMaps[i]);
    }

    return this;
  }

  /** Append a blank line (always unmapped). */
  public blank(): this {
    return this.line('');
  }

  /**
   * Run `fn` with the supplied `span` installed as the default mapping for
   * any subsequent `.line(text)` call that doesn't pass its own span. The
   * previous default is restored even if `fn` throws.
   */
  public block(span: LineMapping, fn: (builder: this) => void): this {
    const previousSpan = this.defaultSpan;

    this.defaultSpan = span;

    try {
      fn(this);
    } finally {
      this.defaultSpan = previousSpan;
    }

    return this;
  }

  /**
   * Run `fn` at one extra indent level; the previous depth is restored
   * even if `fn` throws (so a bug in caller code can't leave the builder
   * indented for subsequent writes).
   */
  public indent(fn: (builder: this) => void): this {
    this.depth++;

    try {
      fn(this);
    } finally {
      this.depth--;
    }

    return this;
  }

  /**
   * Append one line, prefixed with the current indent. An empty string is
   * emitted verbatim (no indent), matching the convention that blank lines
   * have no leading whitespace.
   *
   * @param text Line contents (without trailing `\n`).
   * @param span Optional explicit mapping target. When omitted, the current
   *             {@link block} default is used (which itself defaults to `null`).
   */
  public line(text: string, span?: LineMapping): this {
    const prefix = text === '' ? '' : this.tab.repeat(this.depth);

    this.out.push(prefix + text);
    this.maps.push(span ?? this.defaultSpan);

    return this;
  }

  /** Returns a snapshot copy of the mappings array. */
  public toMappings(): LineMapping[] {
    return this.maps.slice();
  }

  /** Returns the joined source text (no trailing newline). */
  public toSource(): string {
    return this.out.join('\n');
  }
}
