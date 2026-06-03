// ─── Internal ─────────────────────────────────────────────────────────────────

const blockStyle = css`
  background: #646fe1;
  color: #ffffff;
  font-weight: bold;
  padding: 2px 8px;
`;

const ecssStyle = css`
  background: #9b7aef;
  border-radius: 4px 0 0 4px;
  color: #ffffff;
  font-weight: bold;
  padding: 2px 8px;
`;

const elementStyle = css`
  background: #8ea1f1;
  color: #ffffff;
  font-weight: bold;
  padding: 2px 8px;
`;

const warnStyle = css`
  background: #fff3cd;
  color: #856404;
  font-weight: bold;
  padding: 2px 8px 2px 0;
`;

/** Strips indentation from a CSS template literal so it can be inlined in console.log %c styles. */
function css(strings: TemplateStringsArray): string {
  return strings[0]
    .replace(/(^|:)\s+/gm, '$1')
    .replace(/\n/g, '')
    .trim();
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Builds the `console.log` argument list for a styled ECSS debug line.
 *
 * Returns an array suitable for `console.log(...ecssLog(...))`:
 * ```
 * [formatStr, ecssStyle, blockStyle, [elementStyle,] arrowStyle, ...args]
 * ```
 *
 * Rendering in DevTools (element is optional):
 * ```
 * [ECSS] [Block] [Element] → value1 value2
 * ```
 *
 * @param blockName   Block name.
 * @param elementName Element name, or `null` for block-level `@debug` statements.
 * @param args        Debug arg values (string literals are already wrapped with `"…"`
 *                    by the code generator; runtime values are passed as-is).
 */
export function ecssLog(
  blockName: string,
  elementName: string | null,
  ...args: unknown[]
): unknown[] {
  const arrowStyle = 'color:#9b7aef;font-weight:bold';

  if (elementName !== null) {
    return [
      `%cECSS%c${blockName}%c${elementName}%c → `,
      ecssStyle,
      blockStyle,
      elementStyle,
      arrowStyle,
      ...args,
    ];
  }

  return [
    `%cECSS%c${blockName}%c → `,
    ecssStyle,
    blockStyle,
    arrowStyle,
    ...args,
  ];
}

/**
 * Builds the `console.log` argument list for a styled ECSS warning line.
 *
 * The warning message is rendered as a yellow badge that visually merges
 * with the ECSS / Block / Element prefix badges. No arrow is shown.
 *
 * Returns an array suitable for `console.log(...ecssWarn(...))`.
 *
 * @param blockName   Block name.
 * @param elementName Element name, or `null` for block-level warnings.
 * @param message     Warning message embedded directly into the format string.
 */
export function ecssWarn(
  blockName: string,
  elementName: string | null,
  message: string,
): unknown[] {
  if (elementName !== null) {
    return [
      `%cECSS%c${blockName}%c${elementName}%c ⚠️ ${message}`,
      ecssStyle,
      blockStyle,
      elementStyle,
      warnStyle,
    ];
  }

  return [
    `%cECSS%c${blockName}%c ⚠️ ${message}`,
    ecssStyle,
    blockStyle,
    warnStyle,
  ];
}
