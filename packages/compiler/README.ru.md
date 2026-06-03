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
  <p>Компилятор ECSS. Превращает AST ECSS в статический CSS, JS-привязки и декларации TypeScript.</p>
  <p>
    <a href="https://ecss.webea.ch/ru/" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

> **Низкоуровневый пакет.** Напрямую он почти никому не нужен — в обычном проекте ECSS подключается через [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin), который уже использует этот компилятор под капотом. Ставьте `@ecss/compiler` вручную, только если пишете собственный тулинг или адаптер.

---

## 📦 Установка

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

## 🧩 Что это

`@ecss/compiler` — это движок ECSS. На вход он принимает AST `.ecss`-файла (его строит [`@ecss/parser`](https://www.npmjs.com/package/@ecss/parser)), а на выход выдаёт три артефакта:

- **статический CSS** — все блоки, элементы и условия, развёрнутые в обычные CSS-правила;
- **типизированный JS-модуль** — то, что импортируется из `.ecss`-файла; его рантайм-привязки опираются на хелперы из подпути `@ecss/compiler/runtime`;
- **декларации `.d.ts`** — типы блоков, параметров, enum'ов и констант для TypeScript.

Именно на нём построен [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin). Обращаться к компилятору напрямую имеет смысл лишь в одном случае — когда вы строите собственный инструмент сборки или адаптер и вам нужен доступ к стадиям анализа и кодогенерации.

```ts
import { parse } from '@ecss/parser';
import { analyze, compile } from '@ecss/compiler';

const ast = parse(source);
const analysis = analyze(ast); // семантическая проверка
const { css, js, dts } = compile(/* … */);
```

> Пакет работает как с одиночными модулями, так и с графом модулей (`@import`), но не читает файлы с диска и не следит за сборкой — это задача плагина бандлера.

---

## 🛠 API

Основные экспорты:

- **`compile`** — компилирует один разобранный `.ecss`-модуль в CSS, JS и `.d.ts`.
- **`compileModule`** — то же, но с учётом связанного контекста (`@import` из других модулей).
- **`analyze`** / **`SemanticError`** — семантический анализ AST; `SemanticError` бросается при ошибках (неизвестный enum, дубликат параметра и т.п.).
- **`generateDts`** / **`generateSharedDts`** — генерация деклараций TypeScript для модуля и общих (shared) типов.
- **`CodeBuilder`** — низкоуровневый билдер кода с отступами и трекингом строк (`LineMapping`) для кодогенерации.
- **`jsdocBlock`** — формирует JSDoc-комментарий для генерируемого кода.
- **`buildAdapterInput`** — собирает нормализованный вход адаптера (`AdapterInput`) из результатов анализа.
- **`buildModuleGraph`** / **`buildFileScope`** / **`buildModuleExports`** — хелперы графа модулей и разрешения `@import` между файлами.
- **`substituteConsts`**, `literalToCss`, `buildSelector`, `normalizeColor`, `buildDebugTree`, сорсмап-утилиты — вспомогательные функции отдельных стадий компиляции.
- **Типы** — `EcssAdapter`, `AdapterInput`, `AdapterOutput`, `EcssStylesheet`, `BlockDecl`, `ResolvedBlock`, `ParamDecl`, `EnumDecl`, `CompileResult` и десятки других узлов AST и контрактов адаптера.

### Подпуть `@ecss/compiler/runtime`

```ts
import { createBlock, checkParams } from '@ecss/compiler/runtime';
```

Лёгкие рантайм-хелперы, которые вызывает **сгенерированный** JS-модуль во время выполнения: `createBlock` / `createBlockWithValidation` собирают результат блока, `checkParams` валидирует переданные параметры, `ecssLog` / `ecssWarn` — логирование. Отдельно их импортировать почти никогда не нужно.

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
