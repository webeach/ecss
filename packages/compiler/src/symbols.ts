import type { Span } from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * A single entry in an {@link EcssSymbolMap}: maps a DTS identifier back
 * to its source location in the original `.ecss` file.
 */
export interface EcssSymbolLocation {
  /** Absolute path to the `.ecss` source file. */
  ecssFile: string;
  /** Source span inside that file. */
  span: Span;
}

/**
 * Maps DTS identifier keys to their `.ecss` source locations.
 *
 * Key format:
 * - Top-level type / const:   `"Button"`, `"ButtonParams"`, `"Theme"`
 * - Interface member:         `"ButtonParams.isActive"`, `"EButtonParams.theme"`
 */
export type EcssSymbolMap = Map<string, EcssSymbolLocation>;
