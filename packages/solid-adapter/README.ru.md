<div align="center">
  <h1>ECSS SolidJS Adapter</h1>
  <br>
  <img alt="@ecss/solid-adapter" src="./assets/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://www.npmjs.com/package/@ecss/solid-adapter">
       <img src="https://img.shields.io/npm/v/@ecss/solid-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm package" />
    </a>
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://www.npmjs.com/package/@ecss/solid-adapter">
      <img src="https://img.shields.io/npm/dm/@ecss/solid-adapter.svg?color=c856c6&labelColor=a440a4" alt="npm downloads" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>SolidJS-адаптер для ECSS. Генерирует типизированные компоненты SolidJS на основе ECSS блоков/элементов</p>
  <p>
    <a href="https://ecss.webea.ch/ru/reference/adapters/solid.html" style="font-size: 1.5em">📖 Documentation</a>
  </p>
</div>

```tsx
import { EButton } from './Button.ecss';

<EButton as="button" params={{ variant: 'primary' }} onClick={onClick}>
  Нажми меня
</EButton>;
```

---

## 📦 Установка

```bash
npm i -D @ecss/solid-adapter
```

```bash
pnpm add -D @ecss/solid-adapter
```

```bash
yarn add -D @ecss/solid-adapter
```

Требуется установленный `solid-js` версии 1.8 или выше.

---

## 🚀 Подключение

Адаптер регистрируется в `ecss.config.ts` через `defineConfig` из `@ecss/config` — конфиг не привязан к конкретному сборщику, его читает ECSS-плагин вашего бандлера (`@ecss/vite-plugin` и др.). `defaultAdapter` указывает, какой адаптер применяется к `.ecss`-файлам по умолчанию; id Solid-адаптера — `'solid'`:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { solidAdapter } from '@ecss/solid-adapter';

export default defineConfig({
  adapters: [solidAdapter()],
  defaultAdapter: 'solid',
});
```

---

## 🛠 Использование

Каждый `@block` превращается в компонент SolidJS, который импортируется напрямую из `.ecss`-файла:

```tsx
import { EButton } from './Button.ecss';

function App() {
  return (
    <EButton as="button" params={{ variant: 'primary' }}>
      Нажми меня
    </EButton>
  );
}
```

Имя компонента — это префикс + имя блока: `@block Button` → `EButton`, `@block Card` → `ECard`.

> В отличие от React/Vue-адаптеров, Solid-адаптер **module-based**: он генерирует настоящие `.jsx`-файлы в каталоге `.ecss/`, потому что JSX компилируется через `vite-plugin-solid` (только `.jsx`/`.tsx`). Для вас это прозрачно — импортируйте компонент как обычно.

### Проп `params`

Параметры блока передаются единственным пропом `params`. TypeScript знает их типы из сгенерированного интерфейса `{Block}Params` (например `ButtonParams`), поэтому передать несуществующее значение enum не получится.

`params` обязателен ровно тогда, когда у блока есть хотя бы один обязательный `@param` (без `?`). Если все параметры опциональны или их нет вовсе — проп можно не передавать.

```tsx
// у Button есть обязательный @param variant → params обязателен
<EButton params={{ variant: 'primary' }} />

// у Card все параметры опциональны → params можно опустить
<ECard />
```

### Проп `as`

По умолчанию компонент рендерится как `<div>`. Проп `as` принимает любой HTML-тег и меняет корневой элемент (под капотом — Solid `<Dynamic>`). Компонент типизирован generic-параметром по выбранному тегу, поэтому набор допустимых HTML-атрибутов сужается автоматически:

```tsx
<EButton as="button" type="submit" params={{ variant: 'primary' }}>Отправить</EButton>

<EButton as="a" href="/about" params={{ variant: 'ghost' }}>Ссылка</EButton>
```

При `as="a"` становятся доступны `href`, `target` и прочие атрибуты `<a>`; при `as="button"` — `type`, `disabled` и т.д.

### `class`, `style` и атрибуты

ECSS задаёт корневому элементу класс блока, CSS-переменные из `params` и `data`-атрибуты. То, что передаёт потребитель, объединяется с этими значениями:

- `class` — потребительский класс добавляется к классу блока (Solid использует `class`, а не `className`);
- `style` — мёрджится поверх CSS-переменных из `params`; потребитель может передать как объект `JSX.CSSProperties`, так и строку CSS — поддерживаются оба варианта;
- остальные атрибуты и обработчики (`onClick`, `aria-*`, `data-*`, …) прокидываются на корневой элемент и выигрывают при коллизии с `data`-атрибутами.

Компонент реактивен: блок пересчитывается при изменении `params`.

---

## 🧩 Суб-компоненты (`@element`)

Если в `@block` объявлены `@element`, они становятся вложенными компонентами через статические свойства корневого компонента:

```tsx
import { EButton } from './Button.ecss';

<EButton params={{ withIcon: true }}>
  <EButton.Icon>
    <svg>{/* … */}</svg>
  </EButton.Icon>
  <EButton.Text>Нажми меня</EButton.Text>
</EButton>;
```

Суб-компоненты поддерживают тот же проп `as` (по умолчанию `<div>`), но не принимают `params`.

---

## ⚙️ Опции

```ts
solidAdapter({
  componentNamePrefix: 'E', // по умолчанию 'E'
});
```

| Опция                 | Тип      | По умолчанию | Описание                                                                       |
| --------------------- | -------- | ------------ | ------------------------------------------------------------------------------ |
| `componentNamePrefix` | `string` | `'E'`        | Префикс имени компонента. Первый символ — `[A-Z]`, остальные — `[a-zA-Z0-9_]`. |

```ts
solidAdapter({ componentNamePrefix: 'My' }); // → MyButton, MyCard
```

Некорректный префикс (не подходящий под `/^[A-Z][a-zA-Z0-9_]*$/`) приводит к ошибке на этапе сборки.

---

## 🔵 Требования

Требуется SolidJS (`solid-js`) версии 1.8 или выше — адаптер использует `splitProps`, `createMemo` и `Dynamic`.

Сгенерированные компоненты — обычный `.jsx` (без TypeScript); все типы живут в `.ecss.d.ts`, поэтому адаптер одинаково работает и в JS-, и в TS-проектах.

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](./LICENSE).
