<div align="center">
  <h1>ECSS Compiler</h1>
  <br>
  <img alt="@ecss/compiler" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/compiler">
       <img src="https://img.shields.io/npm/v/@ecss/compiler.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/compiler">
      <img src="https://img.shields.io/npm/dm/@ecss/compiler.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>The ECSS compiler. Turns the ECSS AST into static CSS, JS bindings and TypeScript declarations.</p>
  <p>
    <a href="https://ecss.webea.ch/" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

> **Low-level package.** You almost never need it directly — in a regular project ECSS is wired up through [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin), which already uses this compiler under the hood. Install `@ecss/compiler` by hand only if you're building your own tooling or adapter.

---

## 📦 Installation

```bash
npm i -D @ecss/compiler
```

```bash
pnpm add -D @ecss/compiler
```

```bash
yarn add -D @ecss/compiler
```

---

## 🧩 What is this

`@ecss/compiler` is the ECSS engine. It takes the AST of a `.ecss` file (produced by [`@ecss/parser`](https://www.npmjs.com/package/@ecss/parser)) and emits three artifacts:

- **static CSS** — every block, element and condition expanded into plain CSS rules;
- **a typed JS module** — what you import from a `.ecss` file; its runtime bindings rely on the helpers from the `@ecss/compiler/runtime` subpath;
- **`.d.ts` declarations** — types for blocks, params, enums and consts, for TypeScript.

It's what powers [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin). There's only one reason to reach for the compiler directly — when you're building your own build tool or adapter and need access to the analysis and codegen stages.

```ts
import { parse } from '@ecss/parser';
import { analyze, compile } from '@ecss/compiler';

const ast = parse(source);
const analysis = analyze(ast); // semantic check
const { css, js, dts } = compile(/* … */);
```

> The package handles both single modules and a module graph (`@import`), but it does not read files from disk or watch the build — that's the bundler plugin's job.

---

## 🛠 API

The main exports:

- **`compile`** — compiles a single parsed `.ecss` module into CSS, JS and `.d.ts`.
- **`compileModule`** — the same, but aware of a linked context (`@import`s from other modules).
- **`analyze`** / **`SemanticError`** — semantic analysis of the AST; `SemanticError` is thrown on errors (unknown enum, duplicate param, and so on).
- **`generateDts`** / **`generateSharedDts`** — generate the TypeScript declarations for a module and for the shared types.
- **`CodeBuilder`** — a low-level code builder with indentation and line tracking (`LineMapping`) for codegen.
- **`jsdocBlock`** — builds a JSDoc comment for generated code.
- **`buildAdapterInput`** — assembles the normalized adapter input (`AdapterInput`) from analysis results.
- **`buildModuleGraph`** / **`buildFileScope`** / **`buildModuleExports`** — module-graph helpers and cross-file `@import` resolution.
- **`substituteConsts`**, `literalToCss`, `buildSelector`, `normalizeColor`, `buildDebugTree`, sourcemap utilities — helpers for the individual compilation stages.
- **Types** — `EcssAdapter`, `AdapterInput`, `AdapterOutput`, `EcssStylesheet`, `BlockDecl`, `ResolvedBlock`, `ParamDecl`, `EnumDecl`, `CompileResult` and dozens of other AST nodes and adapter contracts.

### The `@ecss/compiler/runtime` subpath

```ts
import { createBlock, checkParams } from '@ecss/compiler/runtime';
```

Lightweight runtime helpers that the **generated** JS module calls at runtime: `createBlock` / `createBlockWithValidation` assemble a block result, `checkParams` validates the params passed in, and `ecssLog` / `ecssWarn` handle logging. You almost never import them yourself.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
