import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  external: [
    '@ecss/compiler',
    '@ecss/config',
    'vscode-css-languageservice',
    'vscode-languageserver-textdocument',
    'vscode-languageserver-types',
  ],
});
