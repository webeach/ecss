/**
 * `import x from './file?raw'` — returns the file's contents as a string.
 *
 * Handled natively by vitest (via Vite) and by the custom `raw-loader`
 * esbuild plugin in `tsup.config.ts` for the production build.
 */
declare module '*?raw' {
  const content: string;
  export default content;
}
