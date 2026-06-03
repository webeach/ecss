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
  <p>Языковой сервис ECSS: диагностика, автодополнение, hover, переход к определению, поиск ссылок и символы для `.ecss`-файлов.</p>
  <p>
    <a href="https://ecss.webea.ch/ru/reference/editors.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
import { createLanguageService } from '@ecss/language-service';
import { parseEcss } from '@ecss/parser';

const service = createLanguageService({ parse: parseEcss });
const diagnostics = service.getDiagnostics(uri, source);
```

---

## 📦 Установка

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

## 🧩 Что это

`@ecss/language-service` — это бэкенд языковой поддержки для ECSS, не зависящий от конкретного редактора и фреймворка. Он реализует логику диагностики, автодополнения, hover, переходов и поиска ссылок, но ничего не знает о транспорте, протоколе или UI редактора.

На нём построено расширение для VS Code (`ecss-language-support`), и поверх него можно собрать любую интеграцию с LSP или другим редактором: вы подключаете сервис к своему слою документов и сообщений, а он отвечает готовыми результатами в терминах типов LSP (`Diagnostic`, `CompletionItem`, `Hover`, `Location`, `DocumentSymbol`).

Сервис принимает функцию `parse` (например, `parseEcss` из `@ecss/parser`), поэтому не привязан к конкретной реализации парсера.

---

## 🛠 Использование

Создайте экземпляр сервиса через `createLanguageService`, передав функцию парсинга, и вызывайте нужные методы:

```ts
import { createLanguageService } from '@ecss/language-service';
import { parseEcss } from '@ecss/parser';

const service = createLanguageService({ parse: parseEcss });

// Диагностика для открытого документа
const diagnostics = service.getDiagnostics(uri, source);

// Автодополнение в позиции курсора
const completions = service.getCompletions(uri, source, position);

// При изменении документа — пере-парсинг и свежая диагностика
service.updateDocument(uri, source, version);

// При закрытии документа — очистка кэша
service.removeDocument(uri);
```

`createLanguageService` принимает опции:

| Опция         | Тип               | Описание                                                                |
| ------------- | ----------------- | ----------------------------------------------------------------------- |
| `parse`       | `ParseFn`         | Функция парсинга ECSS-исходника в AST (`parseEcss` из `@ecss/parser`).  |
| `config`      | `EcssConfigCache` | Разрешённый конфиг проекта (алиасы, глобальные импорты). Необязательно. |
| `projectRoot` | `string`          | Корень проекта для разрешения путей импортов. Необязательно.            |

Конфиг можно обновить в любой момент через `service.updateConfig(config)`.

---

## ✨ Возможности

Экземпляр `LanguageService` предоставляет:

- **Диагностика** — `getDiagnostics(uri, source)` возвращает ошибки и предупреждения для `.ecss`-файла.
- **Автодополнение** — `getCompletions(uri, source, position)` предлагает подсказки в позиции курсора.
- **Hover** — `getHover(uri, source, position)` отдаёт всплывающую информацию о символе под курсором.
- **Переход к определению** — `getDefinition(uri, source, position)` находит определение символа.
- **Поиск ссылок** — `getReferences(uri, source, position)` находит все использования символа.
- **Символы документа** — `getDocumentSymbols(uri)` возвращает структуру блоков, enum-ов и констант файла.

Управление состоянием:

- **`updateDocument(uri, source, version?)`** — пере-парсит документ, обновляет кэш и возвращает свежую диагностику.
- **`removeDocument(uri)`** — удаляет документ из кэша.
- **`updateConfig(config)`** — обновляет разрешённый конфиг проекта.

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
