/** Project-level configuration read from an `ecss.config.*` file. */
export interface EcssConfig {
  /**
   * Framework adapters that generate wrapper code for ECSS blocks. Bundler
   * plugins (`@ecss/vite-plugin`, future rspack/webpack plugins) read this
   * field and run each adapter during the build.
   *
   * @example
   * ```ts
   * import { reactAdapter } from '@ecss/react-adapter';
   * defineConfig({ adapters: [reactAdapter()], defaultAdapter: 'react' });
   * ```
   */
  adapters?: EcssConfigAdapter[];
  /**
   * `id` of the adapter applied to `.ecss` files when no `?<id>` query suffix
   * is present. When `null` (the default), only the base `blocks` map is
   * exported — no framework wrappers.
   * @default null
   */
  defaultAdapter?: string | null;
  /**
   * Path alias mappings, similar to TypeScript's `paths` or Vite's `resolve.alias`.
   *
   * Keys may contain a `*` wildcard suffix (e.g. `'#/*'`). Matching imports
   * are rewritten to the configured target path, which is resolved relative to
   * the config file directory.
   *
   * @example
   * ```ts
   * aliases: { '#/*': './src/*' }
   * ```
   */
  aliases?: Record<string, string>;
  /**
   * Paths of files that are automatically injected as wildcard ECSS imports
   * at the top of every processed `.ecss` file.
   *
   * @example
   * ```ts
   * globalImports: ['./src/tokens.ecss', './src/reset.css']
   * ```
   */
  globalImports?: string[];
  /**
   * When `true` (default), the build plugin writes a `.d.ts` declaration file
   * for each processed `.ecss` source.
   * @default true
   */
  generateDeclarations?: boolean;
  /**
   * When `true`, `@debug` statements compile to a runtime `console.log(...)`.
   * @default false
   */
  enableDebug?: boolean;
  /**
   * When `true`, generated identifiers are shortened to pure hashes.
   * @default false
   */
  minifyNames?: boolean;
  /**
   * When `true`, the generated JS imports `_hValidate` for runtime param
   * validation via `console.warn(...)`.
   * @default false
   */
  runtimeValidation?: boolean;
}

/**
 * Minimal framework-adapter contract referenced by {@link EcssConfig.adapters}.
 *
 * The full adapter type — including the `generate()` method — lives in
 * `@ecss/compiler` as `EcssAdapter`. It is described structurally here so that
 * `@ecss/config` does not depend on `@ecss/compiler` (which depends on this
 * package; importing it back would be a circular dependency). Adapter factories
 * such as `reactAdapter()` return the full type, which satisfies this contract.
 */
export interface EcssConfigAdapter {
  /** Stable lowercase id: `'react'`, `'vue'`, `'svelte'`, … */
  id: string;
}

/**
 * Brand symbol attached by `defineConfig` to verify that the config file
 * export passed through it.
 *
 * Uses the global symbol registry so the same key is shared across module
 * instances — necessary when jiti re-executes the source while loading a
 * config file.
 */
const ecssConfigBrand = Symbol.for('ecss-config');

/**
 * Helper that provides TypeScript types and IDE autocompletion for
 * `ecss.config.ts` / `ecss.config.js` files.
 *
 * The generic `TEnv` lets callers type the env parameter themselves without
 * pulling in framework-specific types into this package.
 *
 * @example — object form
 * ```ts
 * import { defineConfig } from '@ecss/config';
 * export default defineConfig({ minifyNames: true });
 * ```
 *
 * @example — functional form with Vite env
 * ```ts
 * import { defineConfig } from '@ecss/config';
 * import type { ConfigEnv } from 'vite';
 *
 * export default defineConfig<ConfigEnv>(({ command }) => ({
 *   minifyNames: command === 'build',
 * }));
 * ```
 */
export function defineConfig(config: EcssConfig): EcssConfig;
export function defineConfig<TEnv = unknown>(
  fn: (env: TEnv) => EcssConfig,
): (env: TEnv) => EcssConfig;
export function defineConfig<TEnv = unknown>(
  input: EcssConfig | ((env: TEnv) => EcssConfig),
): EcssConfig | ((env: TEnv) => EcssConfig) {
  if (typeof input === 'function') {
    Reflect.set(input, ecssConfigBrand, true);
    return input;
  }
  return { ...input, [ecssConfigBrand]: true } as EcssConfig;
}

export { ecssConfigBrand };
