import { buildUniformSourceMap, SemanticError } from '@ecss/compiler';
import type { ErrorPayload } from 'vite';

import errorStubTemplate from './error-stub.template.js?raw';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Structured location parsed from an ECSS error. */
export interface EcssErrorLocation {
  /** 0-based column. */
  column: number;
  /** 1-based line. */
  line: number;
}

/** Result of stub generation: ESM source plus an inline source-mapped variant. */
export interface StubModule {
  /** Plain stub code without a sourceMappingURL comment. */
  code: string;
  /** Source-map JSON string (V3) suitable for returning from a Rollup `transform` hook. */
  map: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/** Maximum number of context lines on each side of the offending line. */
const FRAME_CONTEXT_LINES = 2;

/**
 * Matches the `[line:col]` prefix produced by both `@ecss/parser` (Rust
 * `ParseError::Display`) and `@ecss/compiler` (`SemanticError`) error
 * messages.
 */
const LOC_PREFIX_RE = /^\[(\d+):(\d+)\]\s*/;

/**
 * Line count of the rendered stub. Computed once from the template — the
 * `__ECSS_PAYLOAD__` / `__ECSS_HEADLINE__` placeholders are replaced with
 * single-line JSON strings, so the rendered line count always matches.
 */
const STUB_TEMPLATE_LINE_COUNT = errorStubTemplate.split('\n').length;

/**
 * Builds a `babel-code-frame`-style snippet of the source around the offending
 * location. The Vite client overlay renders this in monospace, which makes
 * the error feel native compared to ESBuild / Vite's own diagnostics.
 *
 * @param source   Full ECSS source text.
 * @param location 1-based line, 0-based column of the error.
 */
function buildCodeFrame(source: string, location: EcssErrorLocation): string {
  const lines = source.split(/\r?\n/);
  const lineIndex = location.line - 1;
  const start = Math.max(0, lineIndex - FRAME_CONTEXT_LINES);
  const end = Math.min(lines.length - 1, lineIndex + FRAME_CONTEXT_LINES);
  const gutterWidth = String(end + 1).length;

  const out: string[] = [];

  for (let i = start; i <= end; i++) {
    const lineLabel = String(i + 1).padStart(gutterWidth, ' ');
    const marker = i === lineIndex ? '>' : ' ';

    out.push(`${marker} ${lineLabel} | ${lines[i] ?? ''}`);

    if (i === lineIndex) {
      const pad = ' '.repeat(gutterWidth + 4 + Math.max(0, location.column));
      out.push(`${pad}^`);
    }
  }

  return out.join('\n');
}

/**
 * Extracts a `{line, column}` pair from an ECSS error.
 *
 * Prefers the structured `span` property carried by {@link SemanticError};
 * falls back to parsing the `[line:col]` prefix in the message string for
 * `@ecss/parser` errors that arrive as plain `Error` instances over NAPI.
 */
function extractLocation(error: unknown): EcssErrorLocation | undefined {
  if (error instanceof SemanticError && error.span) {
    return { column: error.span.column, line: error.span.line };
  }

  const message = error instanceof Error ? error.message : String(error);
  const match = LOC_PREFIX_RE.exec(message);

  if (match) {
    return { column: Number(match[2]), line: Number(match[1]) };
  }

  return undefined;
}

/**
 * Builds a V3 source map for the stub module that maps **every generated line**
 * to the same `(line, column)` position in the original `.ecss` file.
 *
 * Why uniform mapping: the stub is synthetic JS that has no structural
 * correspondence with the source. The only useful behaviour is "wherever the
 * browser blames a line in the stub, send the user back to the offending
 * ECSS position". With this map, clicking the console error frame in DevTools
 * jumps straight to the source location instead of the stub file.
 *
 * If the error has no `loc` (rare — e.g. a thrown plain `Error` without a
 * `[line:col]` prefix), the map points at the file's first character.
 *
 * Implementation lives in `@ecss/compiler/sourcemap.ts` so the JS
 * emitter (per-block `@debug` walker functions) can share the same VLQ
 * machinery.
 */
function makeStubSourceMap(
  filePath: string,
  source: string,
  loc: ErrorPayload['err']['loc'],
  generatedLineCount: number,
): string {
  return buildUniformSourceMap(filePath, source, loc, generatedLineCount);
}

/**
 * Strips the redundant `[line:col]` prefix from an error message once the
 * location has been extracted into a structured `loc` object — the Vite
 * overlay renders `loc.file:loc.line:loc.column` itself, so duplicating it in
 * the message is noisy.
 */
function stripLocPrefix(message: string): string {
  return message.replace(LOC_PREFIX_RE, '');
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Converts any thrown ECSS error into a Vite-overlay-compatible
 * {@link ErrorPayload['err']} object.
 *
 * The resulting payload carries:
 *   - `loc.file` / `loc.line` / `loc.column` so the overlay shows a clickable
 *     editor link pointing at the exact source position;
 *   - `frame` for the highlighted code snippet;
 *   - `id` (the same as `loc.file`) for navigation via Vite's source map;
 *   - `plugin = 'ecss'` for visual attribution in the overlay.
 */
export function formatEcssError(
  error: unknown,
  filePath: string,
  source: string,
): ErrorPayload['err'] {
  const location = extractLocation(error);
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error);
  const message = stripLocPrefix(rawMessage);
  const stack = error instanceof Error && error.stack ? error.stack : '';

  const payload: ErrorPayload['err'] = {
    id: filePath,
    message,
    plugin: 'ecss',
    stack,
  };

  if (location) {
    payload.loc = {
      column: location.column,
      file: filePath,
      line: location.line,
    };
    payload.frame = buildCodeFrame(source, location);
  }

  return payload;
}

/**
 * Generates a JS module that, when loaded by the browser, displays the Vite
 * error overlay using the same payload shape Vite sends over WebSocket.
 *
 * Why we render the overlay client-side too:
 *   1. On a cold page load the dev-server `ws.send` may fire before the
 *      client WebSocket handshake completes, so the overlay broadcast can be
 *      lost. Displaying it from the stub module guarantees the user always
 *      sees the error.
 *   2. The Vite client registers a `<vite-error-overlay>` custom element that
 *      already understands `loc.file:line:column` and turns it into a
 *      clickable link (opens the file at the exact position via the
 *      `__open-in-editor` endpoint, or jumps in DevTools Sources).
 *
 * Returning *valid* JS instead of letting `transform` throw is what keeps the
 * Network response at HTTP 200 — the broken module resolves successfully but
 * its default export is a Proxy that rethrows on every access, so any
 * component using the stylesheet still fails loudly.
 */
export function makeErrorStubModule(
  error: ErrorPayload['err'],
  filePath: string,
  source = '',
): StubModule {
  // The payload uses the exact field names `<vite-error-overlay>` reads.
  // We pass it as a JSON literal so the browser side has zero parsing logic.
  const overlayPayload = JSON.stringify({
    frame: error.frame,
    id: error.id ?? filePath,
    loc: error.loc,
    message: error.message,
    plugin: error.plugin ?? 'ecss',
    stack: error.stack ?? '',
  });

  const locSuffix = error.loc ? `:${error.loc.line}:${error.loc.column}` : '';
  const headline = `[ECSS] ${filePath}${locSuffix}\n${error.message}`;
  const headlineJs = JSON.stringify(headline);

  // Two literal placeholders in `error-stub.template.js` are swapped for the
  // runtime values. Both replacements are single-line JSON strings — newlines
  // inside `message` / `frame` are escaped as `\n` by `JSON.stringify`, so
  // the line count of the rendered stub always matches the template's.
  const code = errorStubTemplate
    .replace('__ECSS_PAYLOAD__', overlayPayload)
    .replace('__ECSS_HEADLINE__', headlineJs);

  return {
    code,
    map: makeStubSourceMap(
      filePath,
      source,
      error.loc,
      STUB_TEMPLATE_LINE_COUNT,
    ),
  };
}
