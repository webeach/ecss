<div align="center">
  <h1>ECSS Config</h1>
  <br>
  <img alt="@ecss/config" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/config">
       <img src="https://img.shields.io/npm/v/@ecss/config.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/config">
      <img src="https://img.shields.io/npm/dm/@ecss/config.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Конфигурация ECSS: <code>defineConfig</code>, загрузчик <code>ecss.config</code> и кеш проекта.</p>
  <p>
    <a href="https://ecss.webea.ch/ru/reference/configuration/" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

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

## 📦 Установка

```bash
npm i -D @ecss/config
```

```bash
pnpm add -D @ecss/config
```

```bash
yarn add -D @ecss/config
```

---

## 🚀 Использование

`@ecss/config` — это слой конфигурации ECSS, не привязанный к конкретному сборщику. `defineConfig` используется в `ecss.config.ts` и даёт типы и автодополнение в IDE; плагины бандлеров (`@ecss/vite-plugin` и др.) читают конфиг через `loadConfig`.

Объектная форма:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { reactAdapter } from '@ecss/react-adapter';

export default defineConfig({
  adapters: [reactAdapter()],
  defaultAdapter: 'react',
  aliases: { '#/*': './src/*' },
  globalImports: ['./src/tokens.ecss'],
});
```

Функциональная форма — получает env вашего сборщика, что удобно для значений, зависящих от команды:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import type { ConfigEnv } from 'vite';

export default defineConfig<ConfigEnv>(({ command }) => ({
  minifyNames: command === 'build',
  enableDebug: command === 'serve',
}));
```

Основные поля конфига:

- `adapters` — адаптеры фреймворков, генерирующие обёртки для ECSS-блоков.
- `defaultAdapter` — `id` адаптера, применяемого к `.ecss`-файлам по умолчанию (`null` — без обёрток).
- `aliases` — алиасы путей (поддерживают суффикс-маску `*`), как `paths` в TypeScript.
- `globalImports` — файлы, автоматически подключаемые как wildcard-импорты в начало каждого `.ecss`.
- `generateDeclarations` — писать ли `.d.ts` для каждого `.ecss` (по умолчанию `true`).
- `enableDebug` — компилировать `@debug` в рантайм-`console.log` (по умолчанию `false`).
- `minifyNames` — сокращать сгенерированные идентификаторы до хешей (по умолчанию `false`).
- `runtimeValidation` — включать рантайм-валидацию параметров через `console.warn` (по умолчанию `false`).

Полное описание всех полей — в [документации](https://ecss.webea.ch/ru/reference/configuration/).

---

## 🧩 API

- `defineConfig(config)` / `defineConfig(env => config)` — хелпер для `ecss.config.*`: добавляет типы и автодополнение, поддерживает объектную и функциональную формы.
- `loadConfig(projectRoot, env?)` — находит и читает `ecss.config.{ts,js,mts,…}` в указанном каталоге, возвращает `EcssConfig` (или `{}`, если файла нет). Функциональный конфиг вызывается с переданным `env`.
- `readConfigCache(projectRoot)` / `writeConfigCache(projectRoot, config)` — чтение и запись сериализованного снапшота конфига в `<projectRoot>/.ecss/config.json`; используется редакторным тулингом, которое не исполняет TypeScript.
- `EcssConfig` — тип объекта конфигурации.
- `EcssConfigAdapter` — минимальный контракт адаптера, на который ссылается `EcssConfig.adapters`.
- `EcssConfigCache` — тип снапшота конфига (`aliases`, `globalImports`).

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
