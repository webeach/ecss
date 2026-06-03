<div align="center">
  <h1>ECSS Vue Adapter</h1>
  <br>
  <img alt="@ecss/vue-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/vue-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/vue-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/vue-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/vue-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Vue adapter for ECSS. Generates typed Vue 3 components from ECSS blocks and elements</p>
  <p>
    <a href="https://ecss.webea.ch/reference/adapters/vue.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```vue
<script setup lang="ts">
import { EButton } from './Button.ecss';
</script>

<template>
  <EButton as="button" :params="{ variant: 'primary' }" @click="onClick">
    Click me
  </EButton>
</template>
```

---

## 📦 Installation

```bash
npm i -D @ecss/vue-adapter
```

```bash
pnpm add -D @ecss/vue-adapter
```

```bash
yarn add -D @ecss/vue-adapter
```

Requires `vue` version 3.3 or higher to be installed.

---

## 🚀 Setup

Register the adapter in `ecss.config.ts` via `defineConfig` from `@ecss/config` — the config is not tied to any specific bundler; it's read by your bundler's ECSS plugin (`@ecss/vite-plugin` and others). `defaultAdapter` sets which adapter is applied to `.ecss` files by default; the Vue adapter's id is `'vue'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { vueAdapter } from '@ecss/vue-adapter';

export default defineConfig({
  adapters: [vueAdapter()],
  defaultAdapter: 'vue',
});
```

---

## 🛠 Usage

Every `@block` becomes a Vue 3 functional component, imported directly from the `.ecss` file:

```vue
<script setup lang="ts">
import { EButton } from './Button.ecss';
</script>

<template>
  <EButton as="button" :params="{ variant: 'primary' }"> Click me </EButton>
</template>
```

A component's name is the prefix + the block name: `@block Button` → `EButton`, `@block Card` → `ECard`. The component's content is passed through the default slot (everything between the tags).

### The `params` prop

Block params are passed through a single `params` prop (bound with `:params` in templates). TypeScript knows their types from the generated `{Block}Params` interface (e.g. `ButtonParams`), so passing an enum value that doesn't exist won't compile.

`params` is required exactly when the block has at least one required `@param` (without `?`). If every param is optional, or there are none at all, the prop can be omitted.

```vue
<!-- Button has a required @param variant → params is required -->
<EButton :params="{ variant: 'primary' }" />

<!-- Card's params are all optional → params can be omitted -->
<ECard />
```

### The `as` prop

By default a component renders as `<div>`. The `as` prop accepts any HTML tag and changes the root element. The component is generic over the chosen tag (via `IntrinsicElementAttributes`), so the set of allowed HTML attributes narrows automatically:

```vue
<EButton
  as="button"
  type="submit"
  :params="{ variant: 'primary' }"
>Submit</EButton>

<EButton as="a" href="/about" :params="{ variant: 'ghost' }">Link</EButton>
```

With `as="a"` you get `href`, `target` and the other `<a>` attributes; with `as="button"` — `type`, `disabled`, and so on.

### `class`, `style` and attributes

ECSS sets the block's class, the CSS variables generated from `params`, and `data-*` attributes on the root element. Anything the consumer passes is forwarded to the root element through Vue's default attribute fallthrough (`inheritAttrs`):

- `class` — the consumer's class is smart-merged with the block's class, never overwriting it;
- `style` — merged on top of the CSS variables generated from `params`;
- all other attributes and handlers (`id`, `aria-*`, `data-*`, `@click`, …) land on the root element as-is.

---

## 🧩 Sub-components (`@element`)

When a `@block` declares `@element`s, they become nested components exposed as static properties of the root component, accessible in templates via dot notation:

```vue
<EButton :params="{ withIcon: true }">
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
vueAdapter({
  componentNamePrefix: 'E', // default: 'E'
});
```

| Option                | Type     | Default | Description                                                                 |
| --------------------- | -------- | ------- | --------------------------------------------------------------------------- |
| `componentNamePrefix` | `string` | `'E'`   | Component name prefix. First char must be `[A-Z]`, the rest `[a-zA-Z0-9_]`. |

```ts
vueAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

An invalid prefix (one that doesn't match `/^[A-Z][a-zA-Z0-9_]*$/`) throws an error at build time.

---

## 🟢 Requirements

The adapter generates Vue 3 functional components. **Vue 3.3 or higher** is required: typing relies on `IntrinsicElementAttributes` and a generic functional-component signature, which `vue-tsc` resolves correctly inside templates starting from version 3.3.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
