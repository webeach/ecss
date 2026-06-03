/**
 * Shared Source Map V3 helpers used by:
 *
 *   - the JS emitter (per-block `@debug` walker functions, where each
 *     generated line is mapped back to the originating `@debug` statement
 *     in the `.ecss` source so console-logged messages appear with
 *     readable origins in DevTools);
 *   - the Vite plugin's error stub generator (where every generated line
 *     of the stub points back to the offending source position).
 *
 * Both producers feed the same V3 sourcemap shape; this module owns the
 * encoding details so neither call site has to know about VLQ or the
 * `mappings` segment grammar.
 */

// ─── Types ───────────────────────────────────────────────────────────────────

/** A single (generated → source) mapping target line/column pair. */
export interface SourceMapping {
  /** 0-based column in the original source. */
  sourceColumn: number;
  /** 0-based line in the original source the entire generated line maps to. */
  sourceLine: number;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

const BASE64 =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_VLQ_INTEGER = Math.floor(Number.MAX_SAFE_INTEGER / 2);
const VLQ_BASE = 32;
const VLQ_CONTINUATION_BIT = VLQ_BASE;

function assertNonNegativeSafeInteger(value: number, name: string): void {
  assertSafeInteger(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be non-negative`);
  }
}

function assertNonNegativeVlqInteger(value: number, name: string): void {
  assertVlqInteger(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be non-negative`);
  }
}

function assertSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer`);
  }
}

function assertVlqInteger(value: number, name: string): void {
  assertSafeInteger(value, name);
  if (Math.abs(value) > MAX_VLQ_INTEGER) {
    throw new RangeError(`${name} is too large to encode safely`);
  }
}

function validateMapping(mapping: SourceMapping | null, name: string): void {
  if (!mapping) {
    return;
  }
  assertNonNegativeVlqInteger(mapping.sourceLine, `${name}.sourceLine`);
  assertNonNegativeVlqInteger(mapping.sourceColumn, `${name}.sourceColumn`);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Builds a V3 source map JSON string in which each generated line is
 * mapped to a single source position from `mappings[i]`. Entries may be
 * `null` to indicate "no mapping for this generated line" — DevTools
 * will then either fall back to the script's own URL or skip the line
 * entirely when computing console-frame attributions.
 *
 * If `mappings.length` is shorter than `generatedLineCount`, remaining
 * lines map back to the same position as the last non-null entry (this
 * matches the behaviour the error-stub generator relied on previously).
 *
 * Generated columns always start at zero (`genCol = 0`).
 */
export function buildLineSourceMap(
  filePath: string,
  source: string | null | undefined,
  mappings: ReadonlyArray<SourceMapping | null>,
  generatedLineCount: number,
): string {
  assertNonNegativeSafeInteger(generatedLineCount, 'generatedLineCount');

  for (let i = 0; i < mappings.length; i++) {
    validateMapping(mappings[i], `mappings[${i}]`);
  }

  if (generatedLineCount === 0) {
    return JSON.stringify({
      file: filePath,
      mappings: '',
      names: [],
      sources: [filePath],
      sourcesContent: [source ?? null],
      version: 3,
    });
  }

  // Last *non-null* mapping seen — used both as a fallback for trailing
  // lines past `mappings.length` and as the baseline for VLQ deltas.
  let trailingFallbackTarget: SourceMapping | null = null;

  for (let i = mappings.length - 1; i >= 0; i--) {
    const mapping = mappings[i];
    if (mapping) {
      trailingFallbackTarget = mapping;
      break;
    }
  }

  const segments: string[] = [];
  let prevSrcLine = 0;
  let prevSrcCol = 0;

  for (let i = 0; i < generatedLineCount; i++) {
    let target: SourceMapping | null;

    if (i < mappings.length) {
      target = mappings[i] ?? null;
    } else {
      // Past the supplied range: extend with the last known mapping so
      // trailing generated lines still resolve to a sensible source
      // location (matches pre-existing error-stub behaviour).
      target = trailingFallbackTarget;
    }

    if (!target) {
      // Empty segment — DevTools treats this generated line as unmapped.
      segments.push('');
      continue;
    }

    const dLine = target.sourceLine - prevSrcLine;
    const dCol = target.sourceColumn - prevSrcCol;

    // Each generated line carries exactly one segment starting at column 0,
    // pointing at sources[0]. Deltas are relative to the previous segment.
    segments.push(`${vlq(0)}${vlq(0)}${vlq(dLine)}${vlq(dCol)}`);
    prevSrcLine = target.sourceLine;
    prevSrcCol = target.sourceColumn;
  }

  return JSON.stringify({
    file: filePath,
    mappings: segments.join(';'),
    names: [],
    sources: [filePath],
    sourcesContent: [source ?? null],
    version: 3,
  });
}

/**
 * Convenience for the common case where every generated line maps to the
 * same `(line, column)` in the source. Used by the error-stub generator.
 *
 * Pass `loc = undefined` for "no known position" — the map points at the
 * file's first character.
 */
export function buildUniformSourceMap(
  filePath: string,
  source: string,
  loc: { line?: number; column?: number } | undefined,
  generatedLineCount: number,
): string {
  // `loc.line` is 1-based to match Vite's `ErrorPayload['err'].loc`.
  const sourceLine = loc?.line ? loc.line - 1 : 0;
  const sourceColumn = loc?.column ?? 0;
  return buildLineSourceMap(
    filePath,
    source,
    [{ sourceColumn, sourceLine }],
    generatedLineCount,
  );
}

/**
 * Encodes a JSON-serialised V3 source map as a `data:application/json;base64,...`
 * URL ready to be appended after `//# sourceMappingURL=`.
 */
export function toBase64DataUrl(mapJson: string): string {
  const base64 =
    typeof Buffer !== 'undefined'
      ? Buffer.from(mapJson, 'utf-8').toString('base64')
      : btoa(
          Array.from(new TextEncoder().encode(mapJson), (byte) =>
            String.fromCharCode(byte),
          ).join(''),
        );

  return `data:application/json;charset=utf-8;base64,${base64}`;
}

/**
 * Encodes a single signed integer using Source Map V3 base64 VLQ.
 *
 * The encoding shifts the absolute value left by one bit, uses bit 0 as
 * the sign flag, then emits 5-bit groups (least-significant first)
 * base64-encoded with a continuation bit on every non-final group.
 */
export function vlq(num: number): string {
  assertVlqInteger(num, 'num');

  let bits = num < 0 ? -num * 2 + 1 : num * 2;
  let out = '';

  do {
    let digit = bits % VLQ_BASE;
    bits = Math.floor(bits / VLQ_BASE);

    if (bits > 0) {
      digit += VLQ_CONTINUATION_BIT;
    }

    out += BASE64[digit];
  } while (bits > 0);

  return out;
}
