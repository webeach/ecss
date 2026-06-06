# @ecss/grammar

TextMate grammar for [ECSS](https://ecss.webea.ch) — the syntax-highlighting
rules for `.ecss` files (`scopeName: source.ecss`).

This package is the single source of truth for ECSS highlighting. It is consumed by:

- the **VS Code extension** (`ecss-language-support`) via `contributes.grammars`;
- the **documentation site** ([ecss.webea.ch](https://ecss.webea.ch)), to highlight `.ecss` code blocks with Shiki.

## Usage

```ts
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ecssGrammar = require('@ecss/grammar/ecss.tmLanguage.json');
```

The published package contains a single file, `ecss.tmLanguage.json`.

## License

[MIT](https://github.com/webeach/ecss/blob/main/LICENSE)
