<div align="center">
  <h1>ECSS Config</h1>
  <br>
  <img alt="@ecss/config" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/config">
       <img src="https://img.shields.io/npm/v/@ecss/config.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/config">
      <img src="https://img.shields.io/npm/dm/@ecss/config.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>ECSS configuration: <code>defineConfig</code>, the <code>ecss.config</code> loader and the project cache.</p>
  <p>
    <a href="https://ecss.webea.ch/reference/configuration/" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { reactAdapter } from '@ecss/react-adapter';

export default defineConfig({
  adapters: [reactAdapter()],
  defaultAdapter: 'react',
});
```

---

## 📦 Installation

```bash
npm i -D @ecss/config
```

```bash
pnpm add -D @ecss/config
```

```bash
yarn add -D @ecss/config
```

---

## 🚀 Usage

`@ecss/config` is the bundler-agnostic configuration layer for ECSS. `defineConfig` is used in `ecss.config.ts` and provides types and IDE autocompletion; bundler plugins (`@ecss/vite-plugin` and others) read the config via `loadConfig`.

Object form:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { reactAdapter } from '@ecss/react-adapter';

export default defineConfig({
  adapters: [reactAdapter()],
  defaultAdapter: 'react',
  aliases: { '#/*': './src/*' },
  globalImports: ['./src/tokens.ecss'],
});
```

Functional form — receives your bundler's env, handy for values that depend on the command:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import type { ConfigEnv } from 'vite';

export default defineConfig<ConfigEnv>(({ command }) => ({
  minifyNames: command === 'build',
  enableDebug: command === 'serve',
}));
```

Main config fields:

- `adapters` — framework adapters that generate wrapper code for ECSS blocks.
- `defaultAdapter` — `id` of the adapter applied to `.ecss` files by default (`null` means no wrappers).
- `aliases` — path alias mappings (support a `*` wildcard suffix), like TypeScript's `paths`.
- `globalImports` — files automatically injected as wildcard imports at the top of every `.ecss`.
- `generateDeclarations` — whether to write a `.d.ts` for each `.ecss` (default `true`).
- `enableDebug` — compile `@debug` statements to runtime `console.log` (default `false`).
- `minifyNames` — shorten generated identifiers to pure hashes (default `false`).
- `runtimeValidation` — enable runtime param validation via `console.warn` (default `false`).

See the [documentation](https://ecss.webea.ch/reference/configuration/) for the full reference of every field.

---

## 🧩 API

- `defineConfig(config)` / `defineConfig(env => config)` — helper for `ecss.config.*`: adds types and autocompletion, supports both the object and functional forms.
- `loadConfig(projectRoot, env?)` — finds and reads `ecss.config.{ts,js,mts,…}` in the given directory, returning an `EcssConfig` (or `{}` when no file exists). A functional config is invoked with the provided `env`.
- `readConfigCache(projectRoot)` / `writeConfigCache(projectRoot, config)` — read and write a serialized config snapshot at `<projectRoot>/.ecss/config.json`; consumed by editor tooling that cannot execute TypeScript.
- `EcssConfig` — the configuration object type.
- `EcssConfigAdapter` — the minimal adapter contract referenced by `EcssConfig.adapters`.
- `EcssConfigCache` — the config snapshot type (`aliases`, `globalImports`).

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
