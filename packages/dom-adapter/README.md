<div align="center">
  <h1>ECSS DOM Adapter</h1>
  <br>
  <img alt="@ecss/dom-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/dom-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/dom-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/dom-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/dom-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>DOM adapter for ECSS. Generates vanilla JS/TS classes for ECSS blocks on top of the native DOM API — no framework</p>
  <p>
    <a href="https://ecss.webea.ch/reference/adapters/dom.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
import { EButton } from './Button.ecss';

const button = new EButton({
  as: 'button',
  params: { variant: 'primary' },
  content: 'Click me',
});

button
  .events({ onclick: () => console.log('clicked') })
  .appendTo(document.body);
```

---

## 📦 Installation

```bash
npm i -D @ecss/dom-adapter
```

```bash
pnpm add -D @ecss/dom-adapter
```

```bash
yarn add -D @ecss/dom-adapter
```

The adapter needs no framework and works with the plain browser DOM.

---

## 🚀 Setup

Register the adapter in `ecss.config.ts` via `defineConfig` from `@ecss/config` — the config is not tied to any specific bundler; it's read by your bundler's ECSS plugin (`@ecss/vite-plugin` and others). `defaultAdapter` sets which adapter is applied to `.ecss` files by default; the DOM adapter's id is `'dom'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { domAdapter } from '@ecss/dom-adapter';

export default defineConfig({
  adapters: [domAdapter()],
  defaultAdapter: 'dom',
});
```

---

## 🛠 Usage

Every `@block` becomes a class, imported directly from the `.ecss` file. You create an instance with `new`, and every method returns `this`, so calls can be chained:

```ts
import { EButton } from './Button.ecss';

const button = new EButton({
  as: 'button',
  params: { variant: 'primary' },
  content: 'Click me',
});

button.appendTo(document.body);
```

A class name is the prefix + the block name: `@block Button` → `EButton`, `@block Card` → `ECard`. The constructor options are `as` (tag), `params` (block params) and `content`.

### Params (`params`)

Param types come from the generated `{Block}Params` interface (e.g. `ButtonParams`), so passing an enum value that doesn't exist won't compile. If the block has at least one required `@param` (without `?`), `params` is required; otherwise it can be omitted.

Params can be changed after creation — each change re-renders the element's `class`, CSS variables and `data-*` attributes:

```ts
button.setParams({ variant: 'danger' }); // replace wholesale
button.setParams((prev) => ({ ...prev, size: 'lg' })); // functional updater
button.params.variant = 'ghost'; // live proxy → re-render
```

### Content (`content`)

`setContent` replaces the whole content; `append` / `prepend` add at the end / start. Strings, numbers, DOM nodes, other Ecss elements, arrays of those, and `null` are accepted:

```ts
button.setContent('Save'); // replace
button.append(icon, ' done'); // add (icon is another Ecss element)
button.setContent(null); // clear
```

### Events (`events`)

`events` bulk-assigns `on*` handlers (it sets the element property, not `addEventListener` — a repeated call replaces the handler). Inside a handler, `this` is the component instance, not the DOM node:

```ts
button.events({
  onclick() {
    this.setParams({ variant: 'danger' }); // this is the EButton instance
  },
});
```

The available handlers are typed by the `as` tag (`as: 'button'` → `HTMLButtonElement` events). `null` clears a previously assigned handler.

### Tag (`as`)

The `as` option sets the root element's HTML tag (defaults to `'div'`). It drives the precise typing of the `element` getter and of the handlers available in `events`. The DOM node is always reachable via `element`:

```ts
const button = new EButton({ as: 'button', params: { variant: 'primary' } });
button.element.disabled = true; // element is typed as HTMLButtonElement
```

---

## 🧩 Sub-elements (`@element`)

When a `@block` declares `@element`s, they're exposed as static properties of the class. They are standalone classes (no `params`) that you insert into the parent with the usual methods:

```ts
import { EButton } from './Button.ecss';

const button = new EButton({ as: 'button', params: { withIcon: true } });
const icon = new EButton.Icon({ as: 'span', content: '★' });

button.append(icon).appendTo(document.body);
```

---

## 📋 Methods

Every method except the `element` and `params` getters returns `this` (chainable):

| Method                              | Description                                                           |
| ----------------------------------- | --------------------------------------------------------------------- |
| `appendTo(parent)` / `prependTo()`  | insert the element into `parent` (a DOM node or another Ecss element) |
| `append(...children)` / `prepend()` | add children at the end / start                                       |
| `setContent(value)`                 | replace the whole content (`null` clears)                             |
| `setParams(obj \| updater)`         | update params and re-render (`@block` only)                           |
| `events(handlers)`                  | assign `on*` handlers                                                 |
| `remove()`                          | detach the element from the DOM                                       |
| `element`                           | getter — the native DOM node, typed by `as`                           |
| `params`                            | live params proxy (`btn.params.x = v` re-renders)                     |

---

## ⚙️ Options

```ts
domAdapter({
  componentNamePrefix: 'E', // default: 'E'
});
```

| Option                | Type     | Default | Description                                                             |
| --------------------- | -------- | ------- | ----------------------------------------------------------------------- |
| `componentNamePrefix` | `string` | `'E'`   | Class name prefix. First char must be `[A-Z]`, the rest `[a-zA-Z0-9_]`. |

```ts
domAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

An invalid prefix (one that doesn't match `/^[A-Z][a-zA-Z0-9_]*$/`) throws an error at build time.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
