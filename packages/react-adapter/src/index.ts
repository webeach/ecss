import type { EcssAdapter } from '@ecss/compiler';

import { generateReactModule } from './generator';
import { readReactMajor } from './version';

export type { EcssAdapter } from '@ecss/compiler';

// ─── Types ───────────────────────────────────────────────────────────────────

/** Options for the React adapter factory. */
export interface ReactAdapterOptions {
  /**
   * Component name prefix. First char must be `[A-Z]`, rest `[a-zA-Z0-9_]`.
   * @default 'E'
   */
  componentNamePrefix?: string;
}

// ─── Internal ─────────────────────────────────────────────────────────────────

const PREFIX_RE = /^[A-Z][a-zA-Z0-9_]*$/;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Creates an ECSS adapter for React.
 *
 * Generates React components from ECSS blocks, with support for
 * sub-components (`@element`), React 18 (`forwardRef`) vs 19+ (native ref),
 * and configurable `tagName` / component prefix.
 */
export function reactAdapter(opts: ReactAdapterOptions = {}): EcssAdapter {
  const prefix = opts.componentNamePrefix ?? 'E';

  if (!PREFIX_RE.test(prefix)) {
    throw new Error(
      `@ecss/react-adapter: invalid componentNamePrefix "${prefix}". ` +
        `Must match /^[A-Z][a-zA-Z0-9_]*$/.`,
    );
  }

  const reactMajor = readReactMajor(process.cwd());

  return {
    generate(input) {
      return generateReactModule(input, { prefix, reactMajor });
    },
    id: 'react',
  };
}
