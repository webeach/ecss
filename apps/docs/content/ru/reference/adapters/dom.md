# Vanilla JS (DOM)

`@ecss/dom-adapter` генерирует vanilla JS/TS-классы для ECSS-блоков поверх нативного DOM API — без фреймворков. `id` адаптера — `'dom'`.

Это **inline**-адаптер (как React/Vue): определения классов попадают прямо в скомпилированный `.ecss`-модуль, файлы на диск не пишутся. Адаптеру не нужен фреймворк — он работает с чистым DOM в браузере.

## Установка

::: code-group

```sh [npm]
npm i -D @ecss/dom-adapter
```

```sh [pnpm]
pnpm add -D @ecss/dom-adapter
```

```sh [yarn]
yarn add -D @ecss/dom-adapter
```

:::

## Подключение

Адаптер регистрируется в `ecss.config.ts` через `defineConfig` из `@ecss/config` — конфиг не привязан к конкретному сборщику, его читает ECSS-плагин вашего бандлера. `defaultAdapter` задаёт адаптер, применяемый к `.ecss`-файлам по умолчанию:

```ts
// ecss.config.ts
import { defineConfig } from '@ecss/config';
import { domAdapter } from '@ecss/dom-adapter';

export default defineConfig({
  adapters: [domAdapter()],
  defaultAdapter: 'dom',
});
```

## Использование

Каждый `@block` превращается в класс, который импортируется напрямую из `.ecss`-файла. Экземпляр создаётся через `new`, а методы возвращают `this` — их можно объединять в цепочку. Имя класса формируется как `{префикс}{BlockName}` (по умолчанию префикс `E`): `@block Button` → `EButton`.

```ts
import { EButton } from './Button.ecss';

const button = new EButton({
  as: 'button',
  params: { variant: 'primary' },
  content: 'Нажми меня',
});

button.appendTo(document.body);
```

Опции конструктора: `as` (тег), `params` (параметры блока) и `content` (содержимое).

### Параметры (`params`)

Типы параметров берутся из сгенерированного интерфейса `{Block}Params` (например `ButtonParams`), поэтому передать несуществующее значение [`@enum`](/ru/reference/directives/enum) не получится. Если у блока есть хотя бы один обязательный [`@param`](/ru/reference/directives/param) (без `?`), `params` обязателен; иначе его можно опустить.

Параметры можно менять после создания — каждое изменение перерисовывает `class`, CSS-переменные и `data`-атрибуты:

```ts
button.setParams({ variant: 'danger' }); // заменить целиком
button.setParams((prev) => ({ ...prev, size: 'lg' })); // функциональный апдейтер
button.params.variant = 'ghost'; // живой прокси → ре-рендер
```

### Содержимое (`content`)

`setContent` заменяет всё содержимое, `append` / `prepend` добавляют в конец / начало. Принимаются строки, числа, DOM-узлы, другие Ecss-элементы, массивы этих значений и `null`:

```ts
button.setContent('Сохранить'); // заменить
button.append(icon, ' готово'); // добавить (icon — другой Ecss-элемент)
button.setContent(null); // очистить
```

### События (`events`)

`events` массово назначает `on*`-обработчики (присваивает свойство элемента, а не `addEventListener` — повторный вызов заменяет обработчик). Внутри обработчика `this` — это сам экземпляр компонента, а не DOM-узел:

```ts
button.events({
  onclick() {
    this.setParams({ variant: 'danger' }); // this — экземпляр EButton
  },
});
```

Набор доступных обработчиков типизирован по тегу из `as` (`as: 'button'` → события `HTMLButtonElement`). `null` сбрасывает ранее назначенный обработчик.

### Тег (`as`)

Опция `as` задаёт HTML-тег корневого элемента (по умолчанию `'div'`). От неё зависит точная типизация геттера `element` и доступных в `events` обработчиков. Сам DOM-узел всегда доступен через `element`:

```ts
const button = new EButton({ as: 'button', params: { variant: 'primary' } });
button.element.disabled = true; // element типизирован как HTMLButtonElement
```

## Суб-элементы (`@element`)

Если в `@block` объявлены [`@element`](/ru/reference/directives/element), они доступны как статические свойства класса. Это самостоятельные классы (без `params`), которые вставляются в родителя обычными методами:

```ts
import { EButton } from './Button.ecss';

const button = new EButton({ as: 'button', params: { withIcon: true } });
const icon = new EButton.Icon({ as: 'span', content: '★' });

button.append(icon).appendTo(document.body);
```

## Методы

Все методы, кроме геттеров `element` и `params`, возвращают `this` (поддерживают цепочки):

| Метод                               | Описание                                                       |
| ----------------------------------- | -------------------------------------------------------------- |
| `appendTo(parent)` / `prependTo()`  | вставить элемент в `parent` (DOM-узел или другой Ecss-элемент) |
| `append(...children)` / `prepend()` | добавить детей в конец / начало                                |
| `setContent(value)`                 | заменить всё содержимое (`null` — очистить)                    |
| `setParams(obj \| updater)`         | обновить параметры и перерисовать (только у `@block`)          |
| `events(handlers)`                  | назначить `on*`-обработчики                                    |
| `remove()`                          | удалить элемент из DOM                                         |
| `element`                           | геттер — нативный DOM-узел, типизированный по `as`             |
| `params`                            | живой прокси параметров (`btn.params.x = v` перерисовывает)    |

## Опции

Единственная опция фабрики — `componentNamePrefix` (префикс имени класса, по умолчанию `'E'`): `domAdapter({ componentNamePrefix: 'My' })` → `MyButton`. Подробнее — в [обзоре адаптеров](/ru/reference/adapters/).

## См. также

- [Конфигурация](/ru/reference/configuration/) — опции `adapters` и `defaultAdapter`
- [`@block`](/ru/reference/directives/block) — объявление блоков
- [`@element`](/ru/reference/directives/element) — суб-элементы
- [`@param`](/ru/reference/directives/param) — параметры и их типы
- [Типы данных](/ru/reference/types) — типы значений параметров
