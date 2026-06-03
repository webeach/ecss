<div align="center">
  <h1>ECSS React Adapter</h1>
  <br>
  <img alt="@ecss/react-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/react-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/react-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/react-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/react-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>React adapter for ECSS. Generates typed React components from ECSS blocks and elements</p>
  <p>
    <a href="https://ecss.webea.ch/reference/adapters/react.html" style="font-size: 1.5em">📖 Documentation</a>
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
npm i -D @ecss/react-adapter
```

```bash
pnpm add -D @ecss/react-adapter
```

```bash
yarn add -D @ecss/react-adapter
```

---

## 🚀 Setup

Register the adapter in `ecss.config.ts` via `defineConfig` from `@ecss/config` — the config is not tied to any specific bundler; it's read by your bundler's ECSS plugin (`@ecss/vite-plugin` and others). `defaultAdapter` sets which adapter is applied to `.ecss` files by default; the React adapter's id is `'react'`:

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

Components are imported directly from the `.ecss` file — one per `@block`:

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

### The `params` prop

Block params are passed through a single `params` prop. TypeScript knows their types from the generated `{Block}Params` interface (e.g. `ButtonParams`), so passing an enum value that doesn't exist won't compile.

`params` is required exactly when the block has at least one required `@param` (without `?`). If every param is optional, or there are none at all, the prop can be omitted. This mirrors the check the runtime validator performs.

```tsx
// Button has a required @param variant → params is required
<EButton params={{ variant: 'primary' }} />

// Card's params are all optional → params can be omitted
<ECard />
```

### The `as` prop

By default a component renders as `<div>`. The `as` prop accepts any HTML tag and changes the root element. The component is generic over the chosen tag, so the set of allowed HTML attributes narrows automatically:

```tsx
<EButton as="button" type="submit" params={{ variant: 'primary' }}>
  Submit
</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>
  About
</EButton>
```

With `as="a"` you get `href`, `target` and the other `<a>` attributes; with `as="button"` — `type`, `disabled`, and so on.

### `className`, `style`, `ref` and other props

- `className` — concatenated with the block's class, never overwrites it.
- `style` — merged on top of the CSS variables generated from `params`.
- `ref` — forwarded to the root DOM element.
- All other props (`onClick`, `aria-*`, `data-*`, …) are forwarded to the root element as-is.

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
reactAdapter({
  componentNamePrefix: 'E', // default: 'E'
});
```

| Option                | Type     | Default | Description                                                                 |
| --------------------- | -------- | ------- | --------------------------------------------------------------------------- |
| `componentNamePrefix` | `string` | `'E'`   | Component name prefix. First char must be `[A-Z]`, the rest `[a-zA-Z0-9_]`. |

```ts
reactAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

An invalid prefix (one that doesn't match `/^[A-Z][a-zA-Z0-9_]*$/`) throws an error at build time.

---

## ⚛️ React version support

The adapter detects the major version of React installed in the project and adapts the generated code:

- **React 19+** — `ref` is passed as a regular prop.
- **React 18** — the component is wrapped in `forwardRef`.

The version is read from `react/package.json` relative to the project root and cached. If React can't be resolved, the adapter prints a warning and falls back to React 19.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
