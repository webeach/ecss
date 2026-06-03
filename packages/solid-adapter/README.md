<div align="center">
  <h1>ECSS SolidJS Adapter</h1>
  <br>
  <img alt="@ecss/solid-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/solid-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/solid-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/solid-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/solid-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>SolidJS adapter for ECSS. Generates typed SolidJS components from ECSS blocks and elements</p>
  <p>
    <a href="https://ecss.webea.ch/reference/adapters/solid.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```tsx
import { EButton } from './Button.ecss';

<EButton as="button" params={{ variant: 'primary' }} onClick={onClick}>
  Click me
</EButton>;
```

---

## 📦 Installation

```bash
npm i -D @ecss/solid-adapter
```

```bash
pnpm add -D @ecss/solid-adapter
```

```bash
yarn add -D @ecss/solid-adapter
```

Requires `solid-js` version 1.8 or higher to be installed.

---

## 🚀 Setup

Register the adapter in `ecss.config.ts` via `defineConfig` from `@ecss/config` — the config is not tied to any specific bundler; it's read by your bundler's ECSS plugin (`@ecss/vite-plugin` and others). `defaultAdapter` sets which adapter is applied to `.ecss` files by default; the Solid adapter's id is `'solid'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { solidAdapter } from '@ecss/solid-adapter';

export default defineConfig({
  adapters: [solidAdapter()],
  defaultAdapter: 'solid',
});
```

---

## 🛠 Usage

Every `@block` becomes a SolidJS component, imported directly from the `.ecss` file:

```tsx
import { EButton } from './Button.ecss';

function App() {
  return (
    <EButton as="button" params={{ variant: 'primary' }}>
      Click me
    </EButton>
  );
}
```

A component's name is the prefix + the block name: `@block Button` → `EButton`, `@block Card` → `ECard`.

> Unlike the React/Vue adapters, the Solid adapter is **module-based**: it emits real `.jsx` files into the `.ecss/` directory, because JSX is compiled by `vite-plugin-solid` (which only processes `.jsx`/`.tsx`). This is transparent to you — import the component as usual.

### The `params` prop

Block params are passed through a single `params` prop. TypeScript knows their types from the generated `{Block}Params` interface (e.g. `ButtonParams`), so passing an enum value that doesn't exist won't compile.

`params` is required exactly when the block has at least one required `@param` (without `?`). If every param is optional, or there are none at all, the prop can be omitted.

```tsx
// Button has a required @param variant → params is required
<EButton params={{ variant: 'primary' }} />

// Card's params are all optional → params can be omitted
<ECard />
```

### The `as` prop

By default a component renders as `<div>`. The `as` prop accepts any HTML tag and changes the root element (under the hood, Solid's `<Dynamic>`). The component is generic over the chosen tag, so the set of allowed HTML attributes narrows automatically:

```tsx
<EButton as="button" type="submit" params={{ variant: 'primary' }}>Submit</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>Link</EButton>
```

With `as="a"` you get `href`, `target` and the other `<a>` attributes; with `as="button"` — `type`, `disabled`, and so on.

### `class`, `style` and attributes

ECSS sets the block's class, the CSS variables generated from `params`, and `data-*` attributes on the root element. Whatever the consumer passes is merged with these values:

- `class` — the consumer's class is appended to the block's class (Solid uses `class`, not `className`);
- `style` — merged on top of the CSS variables generated from `params`; the consumer may pass either a `JSX.CSSProperties` object or a raw CSS string — both are supported;
- all other attributes and handlers (`onClick`, `aria-*`, `data-*`, …) are forwarded to the root element and win over a colliding `data` attribute.

The component is reactive: the block recomputes whenever `params` change.

---

## 🧩 Sub-components (`@element`)

When a `@block` declares `@element`s, they become nested components exposed as static properties of the root component:

```tsx
import { EButton } from './Button.ecss';

<EButton params={{ withIcon: true }}>
  <EButton.Icon>
    <svg>{/* … */}</svg>
  </EButton.Icon>
  <EButton.Text>Click me</EButton.Text>
</EButton>;
```

Sub-components support the same `as` prop (defaulting to `<div>`) but don't accept `params`.

---

## ⚙️ Options

```ts
solidAdapter({
  componentNamePrefix: 'E', // default: 'E'
});
```

| Option                | Type     | Default | Description                                                                 |
| --------------------- | -------- | ------- | --------------------------------------------------------------------------- |
| `componentNamePrefix` | `string` | `'E'`   | Component name prefix. First char must be `[A-Z]`, the rest `[a-zA-Z0-9_]`. |

```ts
solidAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

An invalid prefix (one that doesn't match `/^[A-Z][a-zA-Z0-9_]*$/`) throws an error at build time.

---

## 🔵 Requirements

Requires SolidJS (`solid-js`) version 1.8 or higher — the adapter uses `splitProps`, `createMemo` and `Dynamic`.

The generated components are plain `.jsx` (no TypeScript); all types live in the `.ecss.d.ts`, so the adapter works the same whether the consuming project is JS or TS.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
