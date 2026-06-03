<div align="center">
  <h1>ECSS Svelte Adapter</h1>
  <br>
  <img alt="@ecss/svelte-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/svelte-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/svelte-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/svelte-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/svelte-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Svelte-адаптер для ECSS. Генерирует типизированные компоненты Svelte (4 и 5) на основе ECSS блоков/элементов</p>
  <p>
    <a href="https://ecss.webea.ch/ru/reference/adapters/svelte.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```svelte
<script lang="ts">
  import { EButton } from './Button.ecss';
</script>

<EButton as="button" params={{ variant: 'primary' }} onclick={onClick}>
  Нажми меня
</EButton>
```

---

## 📦 Установка

```bash
npm i -D @ecss/svelte-adapter
```

```bash
pnpm add -D @ecss/svelte-adapter
```

```bash
yarn add -D @ecss/svelte-adapter
```

Требуется установленный `svelte` версии 4 или выше.

---

## 🚀 Подключение

Адаптер регистрируется в `ecss.config.ts` через `defineConfig` из `@ecss/config` — конфиг не привязан к конкретному сборщику, его читает ECSS-плагин вашего бандлера (`@ecss/vite-plugin` и др.). `defaultAdapter` указывает, какой адаптер применяется к `.ecss`-файлам по умолчанию; id Svelte-адаптера — `'svelte'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { svelteAdapter } from '@ecss/svelte-adapter';

export default defineConfig({
  adapters: [svelteAdapter()],
  defaultAdapter: 'svelte',
});
```

---

## 🛠 Использование

Каждый `@block` превращается в компонент Svelte, который импортируется напрямую из `.ecss`-файла:

```svelte
<script lang="ts">
  import { EButton } from './Button.ecss';
</script>

<EButton as="button" params={{ variant: 'primary' }}>
  Нажми меня
</EButton>
```

Имя компонента — это префикс + имя блока: `@block Button` → `EButton`, `@block Card` → `ECard`. Содержимое передаётся через слот по умолчанию (всё, что между тегами).

> В отличие от React/Vue-адаптеров, Svelte-адаптер **module-based**: он генерирует настоящие `.svelte`-файлы в каталоге `.ecss/`, а импорт `./X.ecss` перенаправляется на них автоматически. Для вас это прозрачно — импортируйте компонент как обычно.

### Проп `params`

Параметры блока передаются единственным пропом `params`. TypeScript знает их типы из сгенерированного интерфейса `{Block}Params` (например `ButtonParams`), поэтому передать несуществующее значение enum не получится.

`params` обязателен ровно тогда, когда у блока есть хотя бы один обязательный `@param` (без `?`). Если все параметры опциональны или их нет вовсе — проп можно не передавать.

```svelte
<!-- у Button есть обязательный @param variant → params обязателен -->
<EButton params={{ variant: 'primary' }} />

<!-- у Card все параметры опциональны → params можно опустить -->
<ECard />
```

### Проп `as`

По умолчанию компонент рендерится как `<div>`. Проп `as` принимает любой HTML-тег и меняет корневой элемент. В Svelte 5 тип сужается по выбранному тегу (через `generics` + `SvelteHTMLElements`), поэтому доступны соответствующие атрибуты:

```svelte
<EButton as="button" type="submit" params={{ variant: 'primary' }}>Отправить</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>Ссылка</EButton>
```

При `as="a"` доступны `href`, `target` и прочие атрибуты `<a>`; при `as="button"` — `type`, `disabled` и т.д.

### `class`, `style` и атрибуты

ECSS задаёт корневому элементу класс блока, CSS-переменные из `params` и `data`-атрибуты. То, что передаёт потребитель, объединяется с этими значениями:

- `class` — потребительский класс добавляется к классу блока, не затирая его;
- `style` — добавляется к CSS-переменным, сгенерированным из `params`;
- остальные атрибуты и обработчики (`id`, `aria-*`, `onclick`, `href`, …) прокидываются на корневой элемент и выигрывают при коллизии с `data`-атрибутами.

---

## 🧩 Суб-компоненты (`@element`)

Если в `@block` объявлены `@element`, они становятся вложенными компонентами через статические свойства корневого компонента и доступны в шаблоне через точечную нотацию:

```svelte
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
svelteAdapter({
  componentNamePrefix: 'E', // по умолчанию 'E'
});
```

| Опция                 | Тип      | По умолчанию | Описание                                                                       |
| --------------------- | -------- | ------------ | ------------------------------------------------------------------------------ |
| `componentNamePrefix` | `string` | `'E'`        | Префикс имени компонента. Первый символ — `[A-Z]`, остальные — `[a-zA-Z0-9_]`. |

```ts
svelteAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

Некорректный префикс (не подходящий под `/^[A-Z][a-zA-Z0-9_]*$/`) приводит к ошибке на этапе сборки.

---

## 🟠 Поддержка версий Svelte

Адаптер определяет мажорную версию Svelte, установленного в проекте, и генерирует соответствующий код:

- **Svelte 5** — компоненты на рунах (`$props`, `$derived`), слот через `{@render children?.()}`; события — обычные атрибуты (`onclick`, `oninput`, …).
- **Svelte 4** — `export let` + реактивные объявления `$:`, слот через `<slot />`; все события (`on:click`, `on:input`, …) автоматически перенаправляются на корневой элемент.

Версия читается из `svelte/package.json` относительно корня проекта и кешируется. Если Svelte не удаётся разрешить, адаптер выводит предупреждение и использует Svelte 5 как значение по умолчанию.

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
