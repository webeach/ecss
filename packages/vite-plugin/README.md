<div align="center">
  <h1>ECSS Vite Plugin</h1>
  <br>
  <img alt="@ecss/vite-plugin" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/vite-plugin">
       <img src="https://img.shields.io/npm/v/@ecss/vite-plugin.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/vite-plugin">
      <img src="https://img.shields.io/npm/dm/@ecss/vite-plugin.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>The Vite plugin for ECSS. Turns `.ecss` files into CSS + JS with HMR support.</p>
  <p>
    <a href="https://ecss.webea.ch/guide/getting-started.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
// vite.config.ts
import ecss from '@ecss/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [ecss(), react()],
});
```

---

## 📦 Installation

```bash
npm i -D @ecss/vite-plugin
```

```bash
pnpm add -D @ecss/vite-plugin
```

```bash
yarn add -D @ecss/vite-plugin
```

---

## 🚀 Setup

Add the plugin to `vite.config.ts` — `ecss` is the default export. Register it **before** your framework plugin so `.ecss` files are compiled before, say, React picks them up:

```ts
// vite.config.ts
import ecss from '@ecss/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [ecss(), react()],
});
```

The adapters and `defaultAdapter` themselves are declared in `ecss.config.ts` via `defineConfig` from `@ecss/config`. The config isn't tied to any bundler — the plugin reads it from the project root. `defaultAdapter` sets which adapter is applied to `.ecss` files by default (the React adapter's id is `'react'`):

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

## 🛠 Usage

Import the generated components, or the base `blocks`, directly from a `.ecss` file — what's exported depends on the active adapter:

```tsx
// with the React adapter active
import { EButton } from './Button.ecss';

function App() {
  return <EButton params={{ variant: 'primary' }}>Click me</EButton>;
}
```

```ts
// with no adapter (defaultAdapter: null) only the base `blocks` is exported
import { blocks } from './Button.ecss';
```

The CSS is wired up automatically: the plugin appends a virtual CSS import to the JS, which Vite injects through its native CSS pipeline.

### HMR

`.ecss` files support hot module replacement. On save the plugin re-compiles the changed file, invalidates the associated virtual CSS module, and updates the page without a full reload. Every importer of the changed file is re-compiled transitively, and compile errors are surfaced in the Vite overlay.

### TypeScript

The plugin writes precise `.d.ts` files for every `.ecss` file into `<projectRoot>/.ecss/types/`, mirroring the source tree. To let TypeScript resolve `import './Button.ecss'`, add that directory to `rootDirs`:

```json
{
  "compilerOptions": {
    "rootDirs": [".", "./.ecss/types"]
  }
}
```

The folder is regenerated on every `vite dev` / `vite build`, so add `.ecss` to your `.gitignore`.

---

## ⚙️ Configuration

`ecss()` takes no arguments — everything is configured in `ecss.config.ts` via `defineConfig` from `@ecss/config` (see “Setup” above). The main fields:

| Field            | Type             | Default | Description                                                                     |
| ---------------- | ---------------- | ------- | ------------------------------------------------------------------------------- |
| `adapters`       | `EcssAdapter[]`  | —       | Framework adapters that generate wrapper code for ECSS blocks.                  |
| `defaultAdapter` | `string \| null` | `null`  | Default adapter for `.ecss` files. When `null`, only base `blocks` is exported. |

See the [documentation](https://ecss.webea.ch/reference/configuration/) for the full list of config fields.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
