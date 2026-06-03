<div align="center">
  <h1>ECSS Svelte Adapter</h1>
  <br>
  <img alt="@ecss/svelte-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/svelte-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/svelte-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/svelte-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/svelte-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Svelte adapter for ECSS. Generates typed Svelte (4 and 5) components from ECSS blocks and elements</p>
  <p>
    <a href="https://ecss.webea.ch/reference/adapters/svelte.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```svelte
<script lang="ts">
  import { EButton } from './Button.ecss';
</script>

<EButton as="button" params={{ variant: 'primary' }} onclick={onClick}>
  Click me
</EButton>
```

---

## 📦 Installation

```bash
npm i -D @ecss/svelte-adapter
```

```bash
pnpm add -D @ecss/svelte-adapter
```

```bash
yarn add -D @ecss/svelte-adapter
```

Requires `svelte` version 4 or higher to be installed.

---

## 🚀 Setup

Register the adapter in `ecss.config.ts` via `defineConfig` from `@ecss/config` — the config is not tied to any specific bundler; it's read by your bundler's ECSS plugin (`@ecss/vite-plugin` and others). `defaultAdapter` sets which adapter is applied to `.ecss` files by default; the Svelte adapter's id is `'svelte'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { svelteAdapter } from '@ecss/svelte-adapter';

export default defineConfig({
  adapters: [svelteAdapter()],
  defaultAdapter: 'svelte',
});
```

---

## 🛠 Usage

Every `@block` becomes a Svelte component, imported directly from the `.ecss` file:

```svelte
<script lang="ts">
  import { EButton } from './Button.ecss';
</script>

<EButton as="button" params={{ variant: 'primary' }}>
  Click me
</EButton>
```

A component's name is the prefix + the block name: `@block Button` → `EButton`, `@block Card` → `ECard`. The component's content is passed through the default slot (everything between the tags).

> Unlike the React/Vue adapters, the Svelte adapter is **module-based**: it emits real `.svelte` files into the `.ecss/` directory, and `./X.ecss` imports are redirected to them automatically. This is transparent to you — import the component as usual.

### The `params` prop

Block params are passed through a single `params` prop. TypeScript knows their types from the generated `{Block}Params` interface (e.g. `ButtonParams`), so passing an enum value that doesn't exist won't compile.

`params` is required exactly when the block has at least one required `@param` (without `?`). If every param is optional, or there are none at all, the prop can be omitted.

```svelte
<!-- Button has a required @param variant → params is required -->
<EButton params={{ variant: 'primary' }} />

<!-- Card's params are all optional → params can be omitted -->
<ECard />
```

### The `as` prop

By default a component renders as `<div>`. The `as` prop accepts any HTML tag and changes the root element. On Svelte 5 the type narrows to the chosen tag (via `generics` + `SvelteHTMLElements`), so the matching attributes become available:

```svelte
<EButton as="button" type="submit" params={{ variant: 'primary' }}>Submit</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>Link</EButton>
```

With `as="a"` you get `href`, `target` and the other `<a>` attributes; with `as="button"` — `type`, `disabled`, and so on.

### `class`, `style` and attributes

ECSS sets the block's class, the CSS variables generated from `params`, and `data-*` attributes on the root element. Whatever the consumer passes is merged with these values:

- `class` — the consumer's class is appended to the block's class, never overwriting it;
- `style` — appended to the CSS variables generated from `params`;
- all other attributes and handlers (`id`, `aria-*`, `onclick`, `href`, …) are forwarded to the root element and win over a colliding `data` attribute.

---

## 🧩 Sub-components (`@element`)

When a `@block` declares `@element`s, they become nested components exposed as static properties of the root component, accessible in templates via dot notation:

```svelte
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
svelteAdapter({
  componentNamePrefix: 'E', // default: 'E'
});
```

| Option                | Type     | Default | Description                                                                 |
| --------------------- | -------- | ------- | --------------------------------------------------------------------------- |
| `componentNamePrefix` | `string` | `'E'`   | Component name prefix. First char must be `[A-Z]`, the rest `[a-zA-Z0-9_]`. |

```ts
svelteAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

An invalid prefix (one that doesn't match `/^[A-Z][a-zA-Z0-9_]*$/`) throws an error at build time.

---

## 🟠 Svelte version support

The adapter detects the major version of Svelte installed in the project and generates the matching code:

- **Svelte 5** — rune-based components (`$props`, `$derived`), slot via `{@render children?.()}`; events are plain attributes (`onclick`, `oninput`, …).
- **Svelte 4** — `export let` + `$:` reactive declarations, slot via `<slot />`; all `on:*` events (`on:click`, `on:input`, …) are forwarded to the root element automatically.

The version is read from `svelte/package.json` relative to the project root and cached. If Svelte can't be resolved, the adapter prints a warning and falls back to Svelte 5.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
