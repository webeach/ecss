<div align="center">
  <h1>ECSS Astro Adapter</h1>
  <br>
  <img alt="@ecss/astro-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/astro-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/astro-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/astro-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/astro-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Astro-адаптер для ECSS. Генерирует типизированные компоненты Astro на основе ECSS блоков/элементов</p>
  <p>
    <a href="https://ecss.webea.ch/ru/reference/adapters/astro.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```astro
---
import { EButton } from './Button.ecss';
---

<EButton as="button" params={{ variant: 'primary' }}>
  Нажми меня
</EButton>
```

---

## 📦 Установка

```bash
npm i -D @ecss/astro-adapter
```

```bash
pnpm add -D @ecss/astro-adapter
```

```bash
yarn add -D @ecss/astro-adapter
```

Требуется установленный `astro` версии 4 или 5.

---

## 🚀 Подключение

Адаптер регистрируется в `ecss.config.ts` через `defineConfig` из `@ecss/config` — конфиг не привязан к конкретному сборщику, его читает ECSS-плагин вашего бандлера (`@ecss/vite-plugin` и др.). `defaultAdapter` указывает, какой адаптер применяется к `.ecss`-файлам по умолчанию; id Astro-адаптера — `'astro'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { astroAdapter } from '@ecss/astro-adapter';

export default defineConfig({
  adapters: [astroAdapter()],
  defaultAdapter: 'astro',
});
```

---

## 🛠 Использование

Каждый `@block` превращается в компонент Astro, который импортируется напрямую из `.ecss`-файла:

```astro
---
import { EButton } from './Button.ecss';
---

<EButton as="button" params={{ variant: 'primary' }}>
  Нажми меня
</EButton>
```

Имя компонента — это префикс + имя блока: `@block Button` → `EButton`, `@block Card` → `ECard`. Содержимое передаётся через слот по умолчанию (всё, что между тегами).

> В отличие от React/Vue-адаптеров, Astro-адаптер **module-based**: он генерирует настоящие `.astro`-файлы в каталоге `.ecss/`, а импорт `./X.ecss` перенаправляется на них автоматически. Для вас это прозрачно — импортируйте компонент как обычно.

### Проп `params`

Параметры блока передаются единственным пропом `params`. TypeScript знает их типы из сгенерированного интерфейса `{Block}Params` (например `ButtonParams`), поэтому передать несуществующее значение enum не получится.

`params` обязателен ровно тогда, когда у блока есть хотя бы один обязательный `@param` (без `?`). Если все параметры опциональны или их нет вовсе — проп можно не передавать.

```astro
<!-- у Button есть обязательный @param variant → params обязателен -->
<EButton params={{ variant: 'primary' }} />

<!-- у Card все параметры опциональны → params можно опустить -->
<ECard />
```

### Проп `as`

По умолчанию компонент рендерится как `<div>`. Проп `as` принимает имя любого HTML-тега и меняет корневой элемент:

```astro
<EButton as="button" type="submit" params={{ variant: 'primary' }}>Отправить</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>Ссылка</EButton>
```

Любые HTML-атрибуты передаются на корневой элемент как есть (типизация пропускает любой атрибут; пер-тег сужения здесь нет).

### `class`, `style` и атрибуты

ECSS задаёт корневому элементу класс блока, CSS-переменные из `params` и `data`-атрибуты. То, что передаёт потребитель, объединяется с этими значениями:

- `class` — потребительский класс добавляется к классу блока, не затирая его;
- `style` — добавляется к CSS-переменным, сгенерированным из `params`;
- остальные атрибуты (`id`, `aria-*`, `data-*`, `href`, …) прокидываются на корневой элемент и выигрывают при коллизии с `data`-атрибутами.

---

## 🧩 Суб-компоненты (`@element`)

Если в `@block` объявлены `@element`, они становятся вложенными компонентами через статические свойства корневого компонента и доступны в шаблоне через точечную нотацию:

```astro
<EButton params={{ withIcon: true }}>
  <EButton.Icon>
    <svg><!-- … --></svg>
  </EButton.Icon>
  <EButton.Text>Нажми меня</EButton.Text>
</EButton>
```

Суб-компоненты поддерживают тот же проп `as` (по умолчанию `<div>`), но не принимают `params`.

---

## ⚙️ Опции

```ts
astroAdapter({
  componentNamePrefix: 'E', // по умолчанию 'E'
});
```

| Опция                 | Тип      | По умолчанию | Описание                                                                       |
| --------------------- | -------- | ------------ | ------------------------------------------------------------------------------ |
| `componentNamePrefix` | `string` | `'E'`        | Префикс имени компонента. Первый символ — `[A-Z]`, остальные — `[a-zA-Z0-9_]`. |

```ts
astroAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

Некорректный префикс (не подходящий под `/^[A-Z][a-zA-Z0-9_]*$/`) приводит к ошибке на этапе сборки.

---

## 🪐 Серверный рендеринг

Компоненты Astro рендерятся на сервере — по умолчанию в браузер не уходит ни байта клиентского JS. Класс блока, CSS-переменные и `data`-атрибуты вычисляются один раз во фронтматтере и инлайнятся прямо в HTML на этапе сборки/SSR, а стили подключаются как `<style>`. Идеально для статических страниц.

JS попадёт в браузер только если вы явно пометите остров директивой `client:*`.

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
