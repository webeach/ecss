<div align="center">
  <h1>ECSS Astro Adapter</h1>
  <br>
  <img alt="@ecss/astro-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/astro-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/astro-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/astro-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/astro-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Astro adapter for ECSS. Generates typed Astro components from ECSS blocks and elements</p>
  <p>
    <a href="https://ecss.webea.ch/reference/adapters/astro.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```astro
---
import { EButton } from './Button.ecss';
---

<EButton as="button" params={{ variant: 'primary' }}>
  Click me
</EButton>
```

---

## 📦 Installation

```bash
npm i -D @ecss/astro-adapter
```

```bash
pnpm add -D @ecss/astro-adapter
```

```bash
yarn add -D @ecss/astro-adapter
```

Requires `astro` version 4 or 5 to be installed.

---

## 🚀 Setup

Register the adapter in `ecss.config.ts` via `defineConfig` from `@ecss/config` — the config is not tied to any specific bundler; it's read by your bundler's ECSS plugin (`@ecss/vite-plugin` and others). `defaultAdapter` sets which adapter is applied to `.ecss` files by default; the Astro adapter's id is `'astro'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { astroAdapter } from '@ecss/astro-adapter';

export default defineConfig({
  adapters: [astroAdapter()],
  defaultAdapter: 'astro',
});
```

---

## 🛠 Usage

Every `@block` becomes an Astro component, imported directly from the `.ecss` file:

```astro
---
import { EButton } from './Button.ecss';
---

<EButton as="button" params={{ variant: 'primary' }}>
  Click me
</EButton>
```

A component's name is the prefix + the block name: `@block Button` → `EButton`, `@block Card` → `ECard`. The component's content is passed through the default slot (everything between the tags).

> Unlike the React/Vue adapters, the Astro adapter is **module-based**: it emits real `.astro` files into the `.ecss/` directory, and `./X.ecss` imports are redirected to them automatically. This is transparent to you — import the component as usual.

### The `params` prop

Block params are passed through a single `params` prop. TypeScript knows their types from the generated `{Block}Params` interface (e.g. `ButtonParams`), so passing an enum value that doesn't exist won't compile.

`params` is required exactly when the block has at least one required `@param` (without `?`). If every param is optional, or there are none at all, the prop can be omitted.

```astro
<!-- Button has a required @param variant → params is required -->
<EButton params={{ variant: 'primary' }} />

<!-- Card's params are all optional → params can be omitted -->
<ECard />
```

### The `as` prop

By default a component renders as `<div>`. The `as` prop accepts any HTML tag name and changes the root element:

```astro
<EButton as="button" type="submit" params={{ variant: 'primary' }}>Submit</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>Link</EButton>
```

Any HTML attribute is forwarded to the root element as-is (the typing accepts any attribute; there is no per-tag narrowing here).

### `class`, `style` and attributes

ECSS sets the block's class, the CSS variables generated from `params`, and `data-*` attributes on the root element. Whatever the consumer passes is merged with these values:

- `class` — the consumer's class is appended to the block's class, never overwriting it;
- `style` — appended to the CSS variables generated from `params`;
- all other attributes (`id`, `aria-*`, `data-*`, `href`, …) are forwarded to the root element and win over a colliding `data` attribute.

---

## 🧩 Sub-components (`@element`)

When a `@block` declares `@element`s, they become nested components exposed as static properties of the root component, accessible in templates via dot notation:

```astro
<EButton params={{ withIcon: true }}>
  <EButton.Icon>
    <svg><!-- … --></svg>
  </EButton.Icon>
  <EButton.Text>Click me</EButton.Text>
</EButton>
```

Sub-components support the same `as` prop (defaulting to `<div>`) but don't accept `params`.

---

## ⚙️ Options

```ts
astroAdapter({
  componentNamePrefix: 'E', // default: 'E'
});
```

| Option                | Type     | Default | Description                                                                 |
| --------------------- | -------- | ------- | --------------------------------------------------------------------------- |
| `componentNamePrefix` | `string` | `'E'`   | Component name prefix. First char must be `[A-Z]`, the rest `[a-zA-Z0-9_]`. |

```ts
astroAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

An invalid prefix (one that doesn't match `/^[A-Z][a-zA-Z0-9_]*$/`) throws an error at build time.

---

## 🪐 Server rendering

Astro components are server-rendered — by default not a single byte of client JS is shipped to the browser. The block's class, the CSS variables and `data-*` attributes are computed once in the frontmatter and inlined directly into the HTML at build/SSR time, with styles injected as a `<style>` tag. Perfect for static pages.

JS only reaches the browser if you explicitly opt a component into an island with a `client:*` directive.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
