<div align="center">
  <h1>ECSS Vite Plugin</h1>
  <br>
  <img alt="@ecss/vite-plugin" src="./assets/logo.svg" height="240">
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
      <img src="https://img.shields.io/npm/dm/@ecss/vite-plugin.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Vite-плагин для ECSS. Превращает `.ecss`-файлы в CSS + JS с поддержкой HMR.</p>
  <p>
    <a href="https://ecss.webea.ch/ru/guide/getting-started.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```ts
// vite.config.ts
import ecss from '@ecss/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [ecss(), react()],
});
```

---

## 📦 Установка

```bash
npm i -D @ecss/vite-plugin
```

```bash
pnpm add -D @ecss/vite-plugin
```

```bash
yarn add -D @ecss/vite-plugin
```

---

## 🚀 Подключение

Добавьте плагин в `vite.config.ts` — `ecss` импортируется как default export. Регистрируйте его **перед** плагином фреймворка, чтобы `.ecss`-файлы успевали скомпилироваться до того, как их подхватит, например, React:

```ts
// vite.config.ts
import ecss from '@ecss/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [ecss(), react()],
});
```

Сами адаптеры и `defaultAdapter` задаются в `ecss.config.ts` через `defineConfig` из `@ecss/config`. Конфиг не привязан к сборщику — плагин читает его из корня проекта. `defaultAdapter` указывает, какой адаптер применяется к `.ecss`-файлам по умолчанию (id React-адаптера — `'react'`):

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { reactAdapter } from '@ecss/react-adapter';

export default defineConfig({
  adapters: [reactAdapter()],
  defaultAdapter: 'react',
});
```

---

## 🛠 Использование

Импортируйте сгенерированные компоненты или базовые `blocks` напрямую из `.ecss`-файла — что именно экспортируется, зависит от активного адаптера:

```tsx
// с активным React-адаптером
import { EButton } from './Button.ecss';

function App() {
  return <EButton params={{ variant: 'primary' }}>Нажми меня</EButton>;
}
```

```ts
// без адаптера (defaultAdapter: null) экспортируется только базовый `blocks`
import { blocks } from './Button.ecss';
```

CSS подключается автоматически: плагин добавляет к JS виртуальный CSS-импорт, который Vite инжектирует через свой нативный CSS-пайплайн.

### HMR

`.ecss`-файлы поддерживают горячую перезагрузку. При сохранении плагин пере-компилирует изменённый файл, инвалидирует связанный виртуальный CSS-модуль и обновляет страницу без полной перезагрузки. Все импортёры изменённого файла пересобираются транзитивно, а ошибки компиляции показываются в overlay Vite.

### TypeScript

Плагин записывает точные `.d.ts` для каждого `.ecss`-файла в `<projectRoot>/.ecss/types/`, зеркаля структуру исходного дерева. Чтобы TypeScript разрешал `import './Button.ecss'`, добавьте этот каталог в `rootDirs`:

```json
{
  "compilerOptions": {
    "rootDirs": [".", "./.ecss/types"]
  }
}
```

Папка перегенерируется при каждом `vite dev` / `vite build`, поэтому добавьте `.ecss` в `.gitignore`.

---

## ⚙️ Конфигурация

`ecss()` не принимает аргументов — вся настройка задаётся в `ecss.config.ts` через `defineConfig` из `@ecss/config` (см. «Подключение» выше). Основные поля:

| Поле             | Тип              | По умолчанию | Описание                                                                            |
| ---------------- | ---------------- | ------------ | ----------------------------------------------------------------------------------- |
| `adapters`       | `EcssAdapter[]`  | —            | Адаптеры фреймворков, генерирующие обёртки для ECSS-блоков.                         |
| `defaultAdapter` | `string \| null` | `null`       | Адаптер по умолчанию для `.ecss`-файлов. При `null` экспортируется только `blocks`. |

Полный список полей конфига — в [документации](https://ecss.webea.ch/ru/reference/configuration/).

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
