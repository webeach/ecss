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
  <p>Высокопроизводительный парсер ECSS на Rust (napi-rs). Разбирает исходный код ECSS в AST.</p>
  <p>
    <a href="https://ecss.webea.ch/ru/" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
import { parseEcss } from '@ecss/parser';

const ast = parseEcss(source);
```

---

## 📦 Установка

```bash
npm i @ecss/parser
```

```bash
pnpm add @ecss/parser
```

```bash
yarn add @ecss/parser
```

Это нативный пакет: основная логика написана на Rust и скомпилирована в Node-аддон через [napi-rs](https://napi.rs/). Готовые бинарники подключаются автоматически под вашу платформу через `optionalDependencies` — отдельный пакет на каждую цель (`darwin-arm64`, `darwin-x64`, `linux-x64-gnu`, `win32-x64-msvc`). Шаг компиляции при установке не требуется.

---

## 🧩 Что это

`@ecss/parser` — нативный парсер ECSS на Rust и **первый этап** конвейера ECSS:

```
исходный код .ecss  →  parseEcss()  →  AST  →  компилятор
```

Парсер только превращает текст в [AST](#-api) (дерево `EcssStylesheet`) — он не резолвит `@import`, не подставляет `@const`, не разворачивает наследование и не генерирует CSS. Всё это происходит на последующих этапах.

Пакет **низкоуровневый и внутренний**. Напрямую он нужен редко: в обычном проекте вы подключаете [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin) (или другой плагин сборщика), который сам вызывает парсер под капотом. Тянуть `@ecss/parser` руками стоит, только если вы пишете собственный инструмент поверх ECSS-конвейера.

---

## 🛠 API

### `parseEcss(source: string): EcssStylesheet`

Разбирает строку с исходным кодом ECSS и возвращает AST — объект `EcssStylesheet` с полем `rules`. Типы AST (`EcssStylesheet`, `EcssRule`, `BlockDecl`, `EnumDecl`, …) экспортируются пакетом и доступны в TypeScript.

```ts
import { parseEcss } from '@ecss/parser';

const ast = parseEcss(`
  @block Button {
    @param --variant: enum(Variant);

    color: red;
  }
`);

ast.rules; // массив правил верхнего уровня
```

При синтаксической ошибке функция **бросает** исключение. Сообщение начинается с позиции в исходнике в формате `[строка:столбец]`:

```ts
try {
  parseEcss('@block {');
} catch (error) {
  // например: [1:8] expected block name
  console.error((error as Error).message);
}
```

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
