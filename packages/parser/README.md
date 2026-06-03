<div align="center">
  <h1>ECSS Parser</h1>
  <br>
  <img alt="@ecss/parser" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/parser">
       <img src="https://img.shields.io/npm/v/@ecss/parser.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/parser">
      <img src="https://img.shields.io/npm/dm/@ecss/parser.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>A high-performance ECSS parser written in Rust (napi-rs). Parses ECSS source into an AST.</p>
  <p>
    <a href="https://ecss.webea.ch/" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
import { parseEcss } from '@ecss/parser';

const ast = parseEcss(source);
```

---

## 📦 Installation

```bash
npm i @ecss/parser
```

```bash
pnpm add @ecss/parser
```

```bash
yarn add @ecss/parser
```

This is a native package: the core is written in Rust and compiled to a Node addon via [napi-rs](https://napi.rs/). Prebuilt binaries are wired up automatically for your platform through `optionalDependencies` — one package per target (`darwin-arm64`, `darwin-x64`, `linux-x64-gnu`, `win32-x64-msvc`). No compile step at install time.

---

## 🧩 What is this

`@ecss/parser` is the native Rust ECSS parser and the **first stage** of the ECSS pipeline:

```
.ecss source  →  parseEcss()  →  AST  →  compiler
```

The parser only turns text into an [AST](#-api) (an `EcssStylesheet` tree) — it does not resolve `@import`, substitute `@const`, expand inheritance, or emit CSS. All of that happens in later stages.

The package is **low-level and internal**. You rarely need it directly: in a normal project you use [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin) (or another bundler plugin), which calls the parser under the hood. Reach for `@ecss/parser` by hand only when building your own tooling on top of the ECSS pipeline.

---

## 🛠 API

### `parseEcss(source: string): EcssStylesheet`

Parses a string of ECSS source and returns the AST — an `EcssStylesheet` object with a `rules` field. The AST types (`EcssStylesheet`, `EcssRule`, `BlockDecl`, `EnumDecl`, …) are exported by the package and available in TypeScript.

```ts
import { parseEcss } from '@ecss/parser';

const ast = parseEcss(`
  @block Button {
    @param --variant: enum(Variant);

    color: red;
  }
`);

ast.rules; // array of top-level rules
```

On a syntax error the function **throws**. The message is prefixed with the source location in `[line:column]` form:

```ts
try {
  parseEcss('@block {');
} catch (error) {
  // e.g. [1:8] expected block name
  console.error((error as Error).message);
}
```

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
