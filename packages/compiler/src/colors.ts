/**
 * Shared color literal helpers used by both the transformer (compile-time)
 * and the runtime (validation + normalisation of caller-supplied values).
 *
 * Mirrors `packages/parser/src/colors.rs`. Keep both lists in sync when
 * adding new functions.
 */

// ─── Internal ─────────────────────────────────────────────────────────────────

const COLOR_FUNCTIONS = [
  'color',
  'color-mix',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'rgb',
  'rgba',
] as const;

/**
 * Regular expression used at runtime to validate `color`-typed parameter values.
 *
 * Matches either:
 * - a hex color literal: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`
 * - a recognised CSS color function call, such as `rgb(...)` or `oklch(...)`
 *
 * This is intentionally a lightweight recogniser, not a full CSS value parser.
 * Function arguments are checked only structurally: the value must end with `)`.
 */
const COLOR_REGEXP = new RegExp(
  `^(?:#(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})|(?:${COLOR_FUNCTIONS.map(escapeRegExp).join('|')})\\(.*\\))$`,
  'i',
);

const HEX_BODY_REGEXP =
  /^(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function expandShortHex(body: string): string {
  return [...body].map((ch) => ch + ch).join('');
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Allowed CSS color function names, stored in canonical lower-case form. */
export const KNOWN_COLOR_FUNCTIONS = COLOR_FUNCTIONS;

/**
 * Returns the regular expression used to validate `color`-typed parameter values.
 *
 * The returned regexp has no stateful flags like `g` or `y`, so sharing it is safe.
 */
export function getColorRegExp(): RegExp {
  return COLOR_REGEXP;
}

/**
 * Returns `true` when `value` is recognised as a color literal.
 *
 * Supported forms:
 * - hex notation: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`
 * - calls to one of {@link KNOWN_COLOR_FUNCTIONS}
 *
 * Matching is case-insensitive.
 */
export function isValidColor(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && COLOR_REGEXP.test(value)
  );
}

/**
 * Returns `true` when `body` is a syntactically valid hex color body,
 * without the leading `#`.
 */
export function isValidHexBody(body: string): boolean {
  return HEX_BODY_REGEXP.test(body);
}

/**
 * Normalises a color value to its canonical form.
 *
 * - Hex literals are normalised via {@link normalizeHex}.
 * - Color function names are lower-cased.
 * - Function arguments are preserved as-is.
 * - Non-string values are returned unchanged.
 * - String values without a function call are lower-cased.
 */
export function normalizeColor<T>(value: T): T | string {
  if (typeof value !== 'string') {
    return value;
  }

  if (value.startsWith('#')) {
    return normalizeHex(value);
  }

  const openParen = value.indexOf('(');

  if (openParen > 0) {
    const name = value.slice(0, openParen).toLowerCase();
    const rest = value.slice(openParen);

    return `${name}${rest}`;
  }

  return value.toLowerCase();
}

/**
 * Normalises a hex color literal into its canonical lower-case form.
 *
 * Accepts only values with a leading `#`.
 * Returns the input unchanged when it is not a recognised hex shape.
 *
 * Rules:
 * - `#rgb`      -> `#rrggbb`
 * - `#rgba`     -> `#rrggbbaa`
 * - `#rrggbb`   -> `#rrggbb`
 * - `#rrggbbaa` -> `#rrggbbaa`
 *
 * If alpha is `ff`, it is omitted.
 */
export function normalizeHex(input: string): string {
  if (!input.startsWith('#')) {
    return input;
  }

  const body = input.slice(1);

  if (!isValidHexBody(body)) {
    return input.toLowerCase();
  }

  const hex = body.toLowerCase();
  const expanded = hex.length <= 4 ? expandShortHex(hex) : hex;
  const rgba = expanded.length === 6 ? `${expanded}ff` : expanded;

  return rgba.endsWith('ff') ? `#${rgba.slice(0, 6)}` : `#${rgba}`;
}
