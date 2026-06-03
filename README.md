<div align="center">
  <h1>ECSS</h1>
  <br>
  <img alt="ECSS" src="./assets/logo.svg" height="240">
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
      <img src="https://img.shields.io/npm/dw/@ecss/vite-plugin.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Extended CSS — write typed, component-oriented styles in <code>.ecss</code> files and compile them to plain CSS plus framework components</p>
  <p>
    <a href="https://ecss.webea.ch" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

You write a `.ecss` file:

```ecss
@enum Variant {
  values: "primary", "ghost";
}

@block Button {
  @param --variant Variant;

  padding: 8px 16px;
  border-radius: 6px;
  cursor: pointer;

  @if (--variant == "primary") {
    background: #6c2bd9;
    color: white;
  }
}
```

…and get a fully typed component, backed by plain CSS:

```tsx
import { EButton } from './Button.ecss';

<EButton as="button" params={{ variant: 'primary' }} onClick={onClick}>
  Click me
</EButton>;
```

---

## ✨ Highlights

- **Typed components from styles** — `@block`, `@element`, `@param` and `@enum` compile to framework components with full TypeScript types. Passing an enum value that doesn't exist won't compile.
- **Real CSS output** — `.ecss` compiles to plain, modern CSS files. Typed params become CSS custom properties at runtime; there is no CSS-in-JS style engine.
- **Conditional styling** — `@if` / `@else` over typed params, resolved through CSS custom properties.
- **Reusable building blocks** — `@const`, `@enum`, `@import`, `@external` and project-wide `globalImports`.
- **Framework adapters** — React, Vue, Svelte, Solid, Astro and vanilla DOM share the same `.ecss` sources.
- **Fast** — the parser is written in Rust (napi-rs) with a WebAssembly fallback.
- **First-class tooling** — a Vite plugin with HMR and a VS Code extension (diagnostics, completion, hover, go-to-definition).

---

## 📦 Packages

### Core

| Package                                                          | Description                                                                        |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`@ecss/parser`](https://www.npmjs.com/package/@ecss/parser)     | High-performance parser written in Rust (napi-rs); parses ECSS source into an AST. |
| [`@ecss/compiler`](https://www.npmjs.com/package/@ecss/compiler) | Converts ECSS source to CSS, JS bindings and TypeScript declarations.              |
| [`@ecss/config`](https://www.npmjs.com/package/@ecss/config)     | Config schema, `defineConfig` helper, loader and project cache.                    |

### Bundler integration

| Package                                                                | Description                                              |
| ---------------------------------------------------------------------- | -------------------------------------------------------- |
| [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin) | Transforms `.ecss` files into CSS + JS with HMR support. |

### Framework adapters

| Package                                                                      | Description                                                           |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [`@ecss/react-adapter`](https://www.npmjs.com/package/@ecss/react-adapter)   | Generates typed React components from ECSS blocks.                    |
| [`@ecss/vue-adapter`](https://www.npmjs.com/package/@ecss/vue-adapter)       | Generates Vue 3 components from ECSS blocks.                          |
| [`@ecss/svelte-adapter`](https://www.npmjs.com/package/@ecss/svelte-adapter) | Generates Svelte 4/5 components from ECSS blocks.                     |
| [`@ecss/solid-adapter`](https://www.npmjs.com/package/@ecss/solid-adapter)   | Generates SolidJS components from ECSS blocks.                        |
| [`@ecss/astro-adapter`](https://www.npmjs.com/package/@ecss/astro-adapter)   | Generates Astro components from ECSS blocks.                          |
| [`@ecss/dom-adapter`](https://www.npmjs.com/package/@ecss/dom-adapter)       | Vanilla JS/TS components wrapping ECSS blocks via the native DOM API. |

### Editor tooling

| Package                                                                          | Description                                                                            |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [`@ecss/language-service`](https://www.npmjs.com/package/@ecss/language-service) | Diagnostics, completions, hover, definition, references and symbols for `.ecss` files. |
| **ECSS — Extended CSS** (VS Code)                                                | Editor extension built on the language service. Available on the VS Code Marketplace.  |

---

## 🚀 Quick start

Using Vite + React as an example.

**1. Install**

```bash
npm install -D @ecss/vite-plugin @ecss/config @ecss/react-adapter
```

**2. Register the plugin** in `vite.config.ts`:

```ts
import ecss from '@ecss/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), ecss()],
});
```

**3. Configure ECSS** in `ecss.config.ts` — the config is bundler-agnostic and read by the plugin:

```ts
import { defineConfig } from '@ecss/config';
import { reactAdapter } from '@ecss/react-adapter';

export default defineConfig({
  adapters: [reactAdapter()],
  defaultAdapter: 'react',
});
```

**4. Write a block** in `Button.ecss`:

```ecss
@block Button {
  padding: 8px 16px;
  border-radius: 6px;
}
```

**5. Use the generated component:**

```tsx
import { EButton } from './Button.ecss';

export function App() {
  return <EButton as="button">Click me</EButton>;
}
```

The component name is the prefix + the block name (`@block Button` → `EButton`).

---

## 📖 Documentation

Full guides and reference live at **[ecss.webea.ch](https://ecss.webea.ch)** — directives (`@block`, `@enum`, `@param`, `@if`, `@const`, `@import`, `@external`, …), configuration and per-adapter docs.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](https://github.com/webeach/ecss/blob/main/LICENSE).
