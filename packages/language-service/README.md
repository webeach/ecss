<div align="center">
  <h1>ECSS Language Service</h1>
  <br>
  <img alt="@ecss/language-service" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/language-service">
       <img src="https://img.shields.io/npm/v/@ecss/language-service.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/language-service">
      <img src="https://img.shields.io/npm/dm/@ecss/language-service.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>The ECSS language service: diagnostics, completions, hover, go-to-definition, references and symbols for `.ecss` files.</p>
  <p>
    <a href="https://ecss.webea.ch/reference/editors.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
import { createLanguageService } from '@ecss/language-service';
import { parseEcss } from '@ecss/parser';

const service = createLanguageService({ parse: parseEcss });
const diagnostics = service.getDiagnostics(uri, source);
```

---

## 📦 Installation

```bash
npm i @ecss/language-service
```

```bash
pnpm add @ecss/language-service
```

```bash
yarn add @ecss/language-service
```

---

## 🧩 What is this

`@ecss/language-service` is the editor- and framework-agnostic language-support backend for ECSS. It implements the logic for diagnostics, completions, hover, go-to-definition and references, but knows nothing about transport, protocol or editor UI.

It powers the VS Code extension (`ecss-language-support`), and you can build any LSP or editor integration on top of it: wire the service into your own document and message layer, and it answers with ready results expressed in LSP types (`Diagnostic`, `CompletionItem`, `Hover`, `Location`, `DocumentSymbol`).

The service takes a `parse` function (e.g. `parseEcss` from `@ecss/parser`), so it isn't tied to any specific parser implementation.

---

## 🛠 Usage

Create a service instance with `createLanguageService`, passing a parse function, then call the methods you need:

```ts
import { createLanguageService } from '@ecss/language-service';
import { parseEcss } from '@ecss/parser';

const service = createLanguageService({ parse: parseEcss });

// Diagnostics for an open document
const diagnostics = service.getDiagnostics(uri, source);

// Completions at the cursor position
const completions = service.getCompletions(uri, source, position);

// On document change — re-parse and get fresh diagnostics
service.updateDocument(uri, source, version);

// On document close — clear the cache
service.removeDocument(uri);
```

`createLanguageService` accepts these options:

| Option        | Type              | Description                                                                        |
| ------------- | ----------------- | ---------------------------------------------------------------------------------- |
| `parse`       | `ParseFn`         | Function that parses an ECSS source into an AST (`parseEcss` from `@ecss/parser`). |
| `config`      | `EcssConfigCache` | Resolved project config (aliases, global imports). Optional.                       |
| `projectRoot` | `string`          | Project root used to resolve import paths. Optional.                               |

The config can be updated at any time via `service.updateConfig(config)`.

---

## ✨ Features

A `LanguageService` instance provides:

- **Diagnostics** — `getDiagnostics(uri, source)` returns errors and warnings for a `.ecss` file.
- **Completions** — `getCompletions(uri, source, position)` suggests items at the cursor position.
- **Hover** — `getHover(uri, source, position)` returns hover information for the symbol under the cursor.
- **Go-to-definition** — `getDefinition(uri, source, position)` locates a symbol's definition.
- **References** — `getReferences(uri, source, position)` finds all usages of a symbol.
- **Document symbols** — `getDocumentSymbols(uri)` returns the file's structure of blocks, enums and consts.

State management:

- **`updateDocument(uri, source, version?)`** — re-parses the document, updates the cache and returns fresh diagnostics.
- **`removeDocument(uri)`** — removes a document from the cache.
- **`updateConfig(config)`** — updates the resolved project config.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](./LICENSE).
