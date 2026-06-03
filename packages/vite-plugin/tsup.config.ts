import type { Plugin } from 'esbuild';
import { defineConfig } from 'tsup';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Resolves `import x from './file?raw'` to the file's text contents.
 *
 * Mirrors Vite/vitest's native `?raw` query so test runs and bundled builds
 * agree on the same import semantics.
 */
const rawLoader: Plugin = {
  name: 'raw-loader',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: resolve(args.resolveDir, args.path.replace(/\?raw$/, '')),
      namespace: 'raw',
    }));
    build.onLoad({ filter: /.*/, namespace: 'raw' }, (args) => ({
      contents: readFileSync(args.path, 'utf8'),
      loader: 'text',
    }));
  },
};

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  external: ['@ecss/parser'],
  esbuildPlugins: [rawLoader],
});
