<div align="center">
  <h1>ECSS</h1>
  <br>
  <img alt="ECSS" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/vite-plugin">
       <img src="https://img.shields.io/npm/v/@ecss/vite-plugin.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/vite-plugin">
      <img src="https://img.shields.io/npm/dw/@ecss/vite-plugin.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Extended CSS — пишите типизированные, компонентно-ориентированные стили в <code>.ecss</code>-файлах и компилируйте их в обычный CSS плюс компоненты фреймворков</p>
  <p>
    <a href="https://ecss.webea.ch" style="font-size: 1.5em">📖 Документация</a>
  </p>
</div>

Вы пишете `.ecss`-файл:

```ecss
@enum Variant {
  values: "primary", "ghost";
}

@block Button {
  @param --variant Variant;

  padding: 8px 16px;
  border-radius: 6px;
  cursor: pointer;

  @if (--variant == "primary") {
    background: #6c2bd9;
    color: white;
  }
}
```

…и получаете полностью типизированный компонент поверх обычного CSS:

```tsx
import { EButton } from './Button.ecss';

<EButton as="button" params={{ variant: 'primary' }} onClick={onClick}>
  Click me
</EButton>;
```

---

## ✨ Ключевое

- **Типизированные компоненты из стилей** — `@block`, `@element`, `@param` и `@enum` компилируются в компоненты фреймворков с полными типами TypeScript. Передать несуществующее значение enum'а просто не скомпилируется.
- **Настоящий CSS на выходе** — `.ecss` компилируется в обычные современные CSS-файлы. Типизированные параметры превращаются в CSS-переменные в рантайме; никакого CSS-in-JS движка нет.
- **Условные стили** — `@if` / `@else` по типизированным параметрам, разрешаются через CSS-переменные.
- **Переиспользуемые примитивы** — `@const`, `@enum`, `@import`, `@external` и общие на весь проект `globalImports`.
- **Адаптеры под фреймворки** — React, Vue, Svelte, Solid, Astro и нативный DOM работают с одними и теми же `.ecss`-исходниками.
- **Быстро** — парсер написан на Rust (napi-rs) с WebAssembly-фолбэком.
- **Инструменты из коробки** — Vite-плагин с HMR и расширение для VS Code (диагностика, автодополнение, hover, go-to-definition).

---

## 📦 Пакеты

### Ядро

| Пакет                                                            | Описание                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [`@ecss/parser`](https://www.npmjs.com/package/@ecss/parser)     | Высокопроизводительный парсер на Rust (napi-rs); разбирает ECSS-исходник в AST. |
| [`@ecss/compiler`](https://www.npmjs.com/package/@ecss/compiler) | Превращает ECSS-исходник в CSS, JS-биндинги и декларации TypeScript.            |
| [`@ecss/config`](https://www.npmjs.com/package/@ecss/config)     | Схема конфига, хелпер `defineConfig`, загрузчик и кэш проекта.                  |

### Интеграция со сборщиком

| Пакет                                                                  | Описание                                               |
| ---------------------------------------------------------------------- | ------------------------------------------------------ |
| [`@ecss/vite-plugin`](https://www.npmjs.com/package/@ecss/vite-plugin) | Преобразует `.ecss`-файлы в CSS + JS с поддержкой HMR. |

### Адаптеры под фреймворки

| Пакет                                                                        | Описание                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [`@ecss/react-adapter`](https://www.npmjs.com/package/@ecss/react-adapter)   | Генерирует типизированные React-компоненты из ECSS-блоков.          |
| [`@ecss/vue-adapter`](https://www.npmjs.com/package/@ecss/vue-adapter)       | Генерирует Vue 3 компоненты из ECSS-блоков.                         |
| [`@ecss/svelte-adapter`](https://www.npmjs.com/package/@ecss/svelte-adapter) | Генерирует Svelte 4/5 компоненты из ECSS-блоков.                    |
| [`@ecss/solid-adapter`](https://www.npmjs.com/package/@ecss/solid-adapter)   | Генерирует SolidJS-компоненты из ECSS-блоков.                       |
| [`@ecss/astro-adapter`](https://www.npmjs.com/package/@ecss/astro-adapter)   | Генерирует Astro-компоненты из ECSS-блоков.                         |
| [`@ecss/dom-adapter`](https://www.npmjs.com/package/@ecss/dom-adapter)       | Vanilla JS/TS компоненты поверх ECSS-блоков через нативный DOM API. |

### Инструменты для редактора

| Пакет                                                                            | Описание                                                                                 |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [`@ecss/language-service`](https://www.npmjs.com/package/@ecss/language-service) | Диагностика, автодополнение, hover, definition, references и символы для `.ecss`-файлов. |
| **ECSS — Extended CSS** (VS Code)                                                | Расширение редактора на базе language service. Доступно в VS Code Marketplace.           |

---

## 🚀 Быстрый старт

На примере Vite + React.

**1. Установка**

```bash
npm install -D @ecss/vite-plugin @ecss/config @ecss/react-adapter
```

**2. Подключите плагин** в `vite.config.ts`:

```ts
import ecss from '@ecss/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), ecss()],
});
```

**3. Настройте ECSS** в `ecss.config.ts` — конфиг не привязан к сборщику и читается плагином:

```ts
import { defineConfig } from '@ecss/config';
import { reactAdapter } from '@ecss/react-adapter';

export default defineConfig({
  adapters: [reactAdapter()],
  defaultAdapter: 'react',
});
```

**4. Напишите блок** в `Button.ecss`:

```ecss
@block Button {
  padding: 8px 16px;
  border-radius: 6px;
}
```

**5. Используйте сгенерированный компонент:**

```tsx
import { EButton } from './Button.ecss';

export function App() {
  return <EButton as="button">Click me</EButton>;
}
```

Имя компонента — это префикс + имя блока (`@block Button` → `EButton`).

---

## 📖 Документация

Полные руководства и справочник — на **[ecss.webea.ch](https://ecss.webea.ch)**: директивы (`@block`, `@enum`, `@param`, `@if`, `@const`, `@import`, `@external`, …), конфигурация и документация по каждому адаптеру.

---

## 👨‍💻 Автор

Разработка и поддержка — [Ruslan Martynov](https://github.com/ruslan-mart)

Нашли баг или есть предложение? Откройте issue или отправьте pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](https://github.com/webeach/ecss/blob/main/LICENSE).
