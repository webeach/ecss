# Спецификация языка ECSS

> Версия документа: 0.2
> Соответствует пакету `@ecss/parser`

ECSS (Extended CSS) — это надмножество CSS, расширяющее его типизированными
параметрами, перечислениями, константами, условной компиляцией и системой
блоков/элементов. Файлы ECSS компилируются в обычный CSS на этапе сборки;
рантайма у языка нет, кроме точечной поддержки динамических ветвей `@if`.

Документ описывает только синтаксис и статическую семантику ECSS, как они
видны парсеру. Поведение трансформера (раскрытие блоков, генерация CSS,
подстановка `@const`, источники имён классов) специфицируется отдельно.

---

## Содержание

1. [Общие соглашения](#1-общие-соглашения)
2. [Лексическая структура](#2-лексическая-структура)
3. [Структура файла](#3-структура-файла)
4. [Типы данных и литералы](#4-типы-данных-и-литералы)
5. [Идентификаторы](#5-идентификаторы)
6. [Модули и импорты](#6-модули-и-импорты)
7. [Перечисления `@enum`](#7-перечисления-enum)
8. [Константы `@const`](#8-константы-const)
9. [Блоки `@block`](#9-блоки-block)
10. [Параметры `@param`](#10-параметры-param)
11. [Элементы `@element`](#11-элементы-element)
12. [Внешние селекторы `@external`](#12-внешние-селекторы-external)
13. [Условная компиляция `@if` / `@elseif` / `@else`](#13-условная-компиляция-if--elseif--else)
14. [Отладка `@debug`](#14-отладка-debug)
15. [CSS-объявления](#15-css-объявления)
16. [Квалифицированные правила и вложенность](#16-квалифицированные-правила-и-вложенность)
17. [Нативные at-rules](#17-нативные-at-rules)
18. [Доктринальные комментарии (JSDoc)](#18-доктринальные-комментарии-jsdoc)
19. [Грамматика (сводный EBNF)](#19-грамматика-сводный-ebnf)
20. [Сводка ошибок](#20-сводка-ошибок)

---

## 1. Общие соглашения

### 1.1. Кодировка

Исходный файл ECSS — это UTF-8 текст. Многобайтные символы допустимы в
строковых литералах, в идентификаторах перечислений и блоков (только если
они являются ASCII буквами/цифрами; см. §5), в комментариях и в значениях
CSS-объявлений.

### 1.2. Регистр

- Все ECSS-ключевые слова (`@enum`, `@block`, `@const`, `@param`,
  `@element`, `@external`, `@import`, `@if`, `@elseif`, `@else`,
  `@debug`, `extends`, `from`, `as`, `values`, `true`, `false`, `null`)
  **регистрозависимы** и пишутся в нижнем регистре.
- Имена блоков, элементов и перечислений пишутся в `PascalCase`.
- Имена параметров и констант — это CSS custom-properties, начинающиеся с
  префикса `--` и состоящие из ASCII-букв, цифр и дефисов.
- Суффиксы единиц измерения (`px`, `rem`, `vh`, …) обязаны быть в нижнем
  регистре. Любая прописная буква в суффиксе — ошибка `InvalidUnitCase`.

### 1.3. Позиции и диагностика

Парсер сохраняет для каждого узла AST позицию в исходнике (`Span`):
1-based номер строки, 1-based колонка начала и конца. Ошибки парсинга
бросаются в формате `[line:column] описание` и пригодны для подсветки в
редакторе.

---

## 2. Лексическая структура

### 2.1. Пробельные символы

Пробельными считаются `' '`, `'\t'`, `'\n'`, `'\r'`. Между токенами они
игнорируются (за исключением случаев, где они являются разделителями
внутри значений CSS-объявлений и сохраняются в выходе).

### 2.2. Комментарии

Поддерживаются две формы:

```ecss
// строчный комментарий — до конца строки
/* блочный комментарий, может занимать
   несколько строк */
/** JSDoc-стиль:
 *  поддерживается на @block / @enum / @param.
 */
```

Семантика:

- `//` начинает комментарий, если он не находится внутри строки, не внутри
  блочного комментария, не внутри `url(...)` (без кавычек) и не экранирован
  обратным слэшем.
- Блочные комментарии не вкладываются.
- Перевод строки внутри строкового литерала прекращает строку (см. §4).

Комментарии не порождают узлов AST; однако ведущие комментарии перед
объявлениями `@block`, `@enum`, `@param` сохраняются в поле `docComment`
этих объявлений (см. §18).

### 2.3. Строковые литералы

Строки — `"..."` или `'...'`. Поддерживается экранирование обратным
слэшем: байт после `\` всегда трактуется буквально. Перевод строки
внутри строкового литерала недопустим и завершает (некорректную) строку.

### 2.4. Числовые литералы

Распознаются как в CSS:

- `<number>` — `42`, `-3.14`, `1e5`.
- `<dimension>` = `<number>` + лексический суффикс (`16px`, `1.5rem`, `90deg`).
- Процент `<percentage>` (`50%`) допустим только в контексте `value` CSS
  и в литералах типа `unit` (см. §4.4).

### 2.5. CSS-токены

Синтаксический ввод соответствует семейству токенов CSS Syntax Level 3
(идентификаторы, hash, at-keyword, дельта-токены, скобочные группы и
т. д.). ECSS не вводит собственных токенов — он только интерпретирует
уже существующие в новых контекстах.

---

## 3. Структура файла

Файл ECSS — это последовательность правил верхнего уровня:

```ebnf
stylesheet      = top_level_rule* ;
top_level_rule  = import_decl
                | enum_decl
                | block_decl
                | const_decl
                | qualified_rule
                | native_at_rule ;
```

Дополнительные ограничения:

- `@param`, `@element`, `@external`, `@debug`, `@if` / `@elseif` / `@else`
  на верхнем уровне **запрещены** и приводят к ошибкам.
- `@import` (ECSS-форма) допустим только до открытия любых `{ ... }`,
  но порядок относительно `@enum`/`@block` в исходнике значения не имеет —
  парсер при сборке AST переносит все импорты в начало.

---

## 4. Типы данных и литералы

ECSS оперирует строго типизированной системой литералов с 6 встроенными
типами и одним пользовательским типом — перечислением. Любой из них
допустим как тип `@param`, тип `@const` и как операнд сравнения в `@if`.

| Тип          | Литералы                               |
| ------------ | -------------------------------------- |
| `string`     | `"text"`, `'text'`                     |
| `number`     | `42`, `-1.5`                           |
| `unit`       | `16px`, `1.5rem`, `50%`                |
| `boolean`    | `true`, `false`                        |
| `null`       | `null`                                 |
| `color`      | `#fff`, `rgb(...)`, `oklch(...)`, …    |
| `<EnumName>` | строковый литерал из множества `@enum` |

### 4.1. `string`

Строки заключаются в одинарные или двойные кавычки. Тип значения,
полученного из `@enum`, при сравнении ведёт себя как `string`.

### 4.2. `number`

Безразмерное число. Допустимы целые и десятичные дроби, экспоненциальная
форма `1e5`. Знак минус перед литералом — часть числа (`-3`).

### 4.3. `boolean`

Только два литерала: `true` и `false`. Других «истинных» значений в
синтаксисе нет (см. §13.4 про неявную truthiness).

### 4.4. `unit`

Литерал = число + один из разрешённых суффиксов. Полный список единиц,
поддерживаемых ECSS:

- **Абсолютные:** `px`, `cm`, `mm`, `q`, `in`, `pt`, `pc`.
- **Шрифтовые:** `em`, `rem`, `ex`, `rex`, `cap`, `rcap`, `ch`, `rch`,
  `ic`, `ric`, `lh`, `rlh`.
- **Вьюпортные:** `vw`, `vh`, `vmin`, `vmax`, `vi`, `vb`, `svw`, `svh`,
  `lvw`, `lvh`, `dvw`, `dvh`.
- **Container query units:** `cqw`, `cqh`, `cqi`, `cqb`, `cqmin`, `cqmax`.
- **Углы:** `deg`, `grad`, `rad`, `turn`.
- **Время:** `s`, `ms`.
- **Частота:** `hz`, `khz`.
- **Разрешение:** `dpi`, `dpcm`, `dppx`, `x`.
- **Сетка:** `fr`.
- **Процент:** `%`.

Любой другой суффикс отклоняется (`UnknownUnit`). Любая прописная буква
в суффиксе отклоняется (`InvalidUnitCase`).

### 4.5. `null`

Единственный литерал — `null`. Считается «отсутствием значения». В
сравнениях равен только самому себе.

### 4.6. `color`

Цветовой литерал в одном из двух видов:

- **Hex:** `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` (регистронезависимо).
  Значения с альфой `ff` нормализуются до 6-значной формы. Все hex
  приводятся к нижнему регистру в каноническом представлении.
- **Цветовая функция:** один из `rgb`, `rgba`, `hsl`, `hsla`, `hwb`,
  `lab`, `lch`, `oklab`, `oklch`, `color`, `color-mix`. Содержимое
  скобок передаётся как сырой текст (валидация формальных аргументов
  не выполняется на уровне парсинга).

> **Замечание.** Именованные цвета CSS (`red`, `blue`, …) **не**
> являются литералами ECSS — на уровне `@param` / `@const` / `@if`
> они отвергаются. Внутри сырых значений CSS-объявлений они допустимы.

### 4.7. Пользовательские типы — перечисления

Имя `@enum` (например, `Theme`) служит типом параметра или константы.
Значение такого типа — строковый литерал, входящий во множество
`values: …` соответствующего `@enum` (с учётом наследования через
`extends`).

---

## 5. Идентификаторы

В ECSS используется два класса идентификаторов:

### 5.1. PascalCase-идентификаторы

Имена `@enum`, `@block`, `@element`, целевых блоков `@external` и
имён родителей `extends`. Правила:

- Должны начинаться с заглавной ASCII-буквы `A`–`Z`.
- Допускаются только ASCII-буквы и цифры.
- Знаки подчёркивания и дефисы запрещены.

Нарушение → ошибка `ExpectedPascalCase(<имя>)`.

### 5.2. CSS custom-property имена

Имена `@param`, `@const` и переменных, на которые ссылаются в условиях и
значениях — это CSS custom-properties. Правила:

- Префикс `--` обязателен.
- Тело — `[A-Za-z_-]` и десятичные цифры.
- Регистр сохраняется как есть.

Префикс `--` пишется без пробела перед именем переменной во всех
позициях (`--my-name`, `--variant`).

---

## 6. Модули и импорты

ECSS поддерживает собственный синтаксис импорта, более выразительный, чем
нативный CSS `@import url(...)`. Обе формы — отдельные правила.

### 6.1. Именованный импорт

```ecss
@import { Foo, Bar as Baz } from './tokens.ecss';
@import { --my-color, --bg as --page-bg } from './theme.ecss';
```

- Имя в фигурных скобках — это либо PascalCase-идентификатор (импорт
  блока/перечисления), либо `--name` (импорт константы).
- Конструкция `as` переименовывает локальную привязку. По умолчанию
  имя совпадает с импортируемым.
- Дублирование локальных привязок в одном `@import` запрещено
  (`Duplicate import binding ...`).
- Завершающая запятая разрешена.
- Пустой список (`@import {} from ...`) — ошибка.

### 6.2. Пространственный импорт

```ecss
@import * from './tokens.ecss';
```

Импортирует все экспортируемые сущности из файла. Конкретная семантика
«экспортируемости» определяется трансформером — парсер просто фиксирует
факт `kind: "namespace"`.

### 6.3. Ограничения

- `@import` ECSS-формы допустим только на верхнем уровне; внутри тела
  правила — ошибка `ImportInBody`.
- Источник (`'./...'`) — обязательный одно- или двухкавычный строковый
  литерал.
- Парсер не интерпретирует путь и не выполняет I/O — это задача
  трансформера.

### 6.4. Нативный CSS `@import`

Нативная форма (`@import "...";` или `@import url(...);`) распознаётся
как стандартный at-rule (см. §17) и проходит через AST без
преобразований.

---

## 7. Перечисления `@enum`

Объявление перечисления:

```ecss
@enum Theme {
  values: "light", "dark";
}
```

С наследованием:

```ecss
@enum BaseSize {
  values: "sm", "md", "lg";
}

@enum ButtonSize extends BaseSize {
  values: "xl";
}
```

Правила:

- Имя — PascalCase.
- Тело содержит **ровно одну** секцию `values: <строки>;`.
- Значения — строковые литералы (`"..."` или `'...'`). Использование
  идентификаторов (`light`, `dark`) — ошибка `ExpectedQuotedString`.
- Запятые между значениями разрешены, завершающая запятая — тоже.
- `extends ParentName` опционально; если присутствует, родитель должен
  быть PascalCase. Семантика наследования (объединение множеств,
  переопределение) задаётся трансформером.
- Перед `@enum` может стоять JSDoc-комментарий (см. §18).

---

## 8. Константы `@const`

Синтаксис:

```ecss
@const --gap unit: 4px;
@const --label string: "Hello";
@const --primary color: #4a90e2;
@const --enabled boolean: true;
@const --variant Theme: "dark";
```

Правила:

- Имя начинается с `--`.
- Тип обязателен и идёт сразу после имени (`string`, `number`, `unit`,
  `boolean`, `null`, `color` или имя `@enum`).
- После двоеточия — литерал соответствующего типа.
- Декларация заканчивается точкой с запятой `;`. Блок `{ … }` после
  `@const` запрещён (`@const must end with ';', not a block`).

`@const` допустим:

- На верхнем уровне файла.
- Внутри тела `@block`, `@element`, `@external`, ветви `@if`,
  квалифицированного правила.

Областью видимости и подстановкой `@const` занимается трансформер.

---

## 9. Блоки `@block`

Блок — основная единица композиции в ECSS:

```ecss
@block Card {
  @param --is-active boolean: false;
  @param --theme Theme: "light";

  background: white;
  border-radius: 8px;

  &:hover {
    box-shadow: 0 0 0 2px var(--ring);
  }

  @element Title {
    font-weight: 700;
  }

  @if (--is-active) {
    border-color: var(--accent);
  }
}
```

Правила:

- Имя блока — PascalCase.
- Опциональный `extends ParentBlockName` (тоже PascalCase) активирует
  наследование. Родитель должен быть объявлен в этом же файле либо
  импортирован.
- Тело начинается с **последовательности** `@param`-объявлений (см. §10).
  Они должны идти в самом начале тела; стоящий после любого другого
  элемента `@param` — ошибка `ParamAfterBody`.
- После параметров идёт основное тело — последовательность элементов
  `BlockItem` (см. §9.1).

### 9.1. Элементы тела блока

```
BlockItem =
    declaration              // CSS-объявление: prop: value;
  | qualified_rule           // селектор { ... }
  | if_chain                 // @if/@elseif/@else
  | const_decl               // @const --x ...
  | element_decl             // @element Name { ... }
  | external_decl            // @external Block, Block.Element { ... }
  | debug_stmt               // @debug ...;
  | native_at_rule           // @media, @supports, @container, ...
```

`@param` после первого не-`@param` элемента запрещён в любой ветке
(включая `@if`, `@element`, `@external` и обычные селекторы).

---

## 10. Параметры `@param`

```ecss
@param --is-active boolean: true;
@param --theme    Theme: "light";
@param --size     number: 16;
@param --radius   unit: 6px;
@param --label?   string;
@param --tag?     string: "div";
```

Правила:

- Идут только в начале тела `@block` (см. §9).
- Имя начинается с `--`.
- Опциональный знак `?` сразу после имени помечает параметр как
  необязательный.
- Тип обязателен. Допустимые значения:
  - примитивы: `string`, `number`, `unit`, `boolean`, `null`, `color`;
  - имя перечисления — PascalCase идентификатор (трактуется как
    `paramType: "enum"`, поле `enumName` хранит имя).
- После двоеточия — литерал соответствующего типа.
- Завершается точкой с запятой `;`. Блок `{ … }` запрещён.
- Внутри `@element` и `@external` объявление `@param` запрещено
  (`ParamInsideElement`, `ParamInsideExternal`).

JSDoc-комментарий перед `@param` сохраняется в поле `docComment`.

---

## 11. Элементы `@element`

```ecss
@block Button {
  @element Text { color: var(--fg); }
  @element Icon { display: inline-flex; }
}
```

Правила:

- Имя элемента — PascalCase, уникальное в пределах блока.
- Допускается **список** имён через запятую (без хвостовой запятой),
  тогда тело применяется к каждому имени по отдельности:
  `@element Text, Caption { … }` — синтаксический сахар, в AST
  раскладывается в N узлов с одинаковым телом. Дублирование имён в
  списке — ошибка.
- Тело — `BlockItem*` (см. §9.1) **с двумя ограничениями**:
  - `@param` запрещён;
  - вложенный `@element` запрещён.
- `@element` на верхнем уровне файла (`@element ... { ... }` без
  обрамляющего `@block`) — ошибка `ElementOutsideBlock`.
- Допускается размещение `@element` в произвольном квалифицированном
  правиле (`&:hover`, селектор), внутри `@if`, внутри `@external`.

---

## 12. Внешние селекторы `@external`

`@external` применяет стили к указанному внешнему блоку (или его
элементу), оставаясь в контексте текущего блока:

```ecss
@block Sidebar {
  @external Button {
    margin-bottom: 8px;
  }

  @external Card.Title, Card.Caption {
    color: var(--fg-muted);
  }

  &:hover {
    @external Button { opacity: 0.8; }
  }
}
```

Синтаксис цели:

- `BlockName` — все экземпляры блока.
- `BlockName.ElementName` — конкретный элемент блока.

Правила:

- Допустим только внутри `@block` (или вложенно в `@if`, в
  квалифицированном правиле, в другом `@external`).
- На верхнем уровне — ошибка `ExternalOutsideBlock`.
- Список целей разделяется запятыми. Хвостовая запятая запрещена.
  Дубликаты целей запрещены (`@external: duplicate target`).
- Минимум одна цель обязательна.
- В теле `@external` запрещён `@param`. `@element` и вложенные
  `@external` разрешены.

---

## 13. Условная компиляция `@if` / `@elseif` / `@else`

```ecss
@block Button {
  @param --variant Theme: "light";
  @param --disabled boolean: false;

  @if (--disabled) {
    opacity: 0.4;
    cursor: not-allowed;
  } @elseif (--variant == "dark") {
    background: black;
  } @else {
    background: white;
  }
}
```

### 13.1. Структура цепочки

- `@if (<условие>) { … }` — обязательная ветвь.
- `@elseif (<условие>) { … }` — ноль или более.
- `@else { … }` — необязательная финальная ветвь.

`@elseif` после `@else` — ошибка. Дублирующийся `@else` — ошибка.
`@elseif`/`@else` без предшествующего `@if` — ошибка `UnexpectedElse`.

### 13.2. Контекст

`@if`-цепочка допустима везде, где разрешён `BlockItem`: в теле блока,
в `@element`, в `@external`, в квалифицированном правиле, во вложенных
`@if`. Тело каждой ветви — `BlockItem*` с теми же ограничениями
наследуемого контекста.

### 13.3. Грамматика условий

```ebnf
expression   = or_expr ;
or_expr      = and_expr ( "||" and_expr )* ;
and_expr     = unary    ( "&&" unary    )* ;
unary        = "!" unary | compare ;
compare      = "(" expression ")"
             | operand ( ( "==" | "!=" ) operand )? ;
operand      = literal | "--" ident ;
literal      = quoted_string
             | <number>
             | <dimension>
             | hex_color
             | color_function "(" raw ")"
             | "true" | "false" | "null" ;
```

### 13.4. Семантика

- Сравнения `==` / `!=` определены для совместимых типов:
  - `string` ↔ `string` (включая значения `@enum`),
  - `number` ↔ `number`,
  - `unit` ↔ `unit` (равенство по числу и суффиксу),
  - `boolean` ↔ `boolean`,
  - `null` ↔ `null`,
  - `color` ↔ `color` (по канонической форме).
- `&&` и `||` соответствуют логическим И/ИЛИ. Ассоциативность — слева
  направо. Приоритет: `!` > `&&` > `||`.
- Голый операнд (без оператора сравнения) — это **проверка
  truthiness в стиле JS**:
  - Голая переменная `--name` → присутствие/«истинность» в рантайме
    (или статическое сворачивание, если переменная — `@const`).
  - Голый литерал → статическое булево значение, вычисляемое
    трансформером.
- Скобки используются для группировки.

Пример вложенных условий:

```ecss
@if ((--a == "x" || --a == "y") && !--disabled) { … }
```

---

## 14. Отладка `@debug`

```ecss
@block Card {
  @param --variant string: "primary";

  @debug "rendering card", --variant, 16px, true, null;
}
```

Правила:

- Допустим только в теле `@block` или в любой вложенной ветви
  (`@if`, `@element`, `@external`, селектор). На верхнем уровне —
  ошибка `DebugAtTopLevel`.
- Аргументы — это типизированные литералы или ссылки на переменные
  (`--name`).
- Минимум один аргумент. Пустой `@debug;` — ошибка `EmptyDebugArgs`.
- Завершается точкой с запятой `;`. Блок `{ … }` запрещён.
- Поведение в рантайме описывается трансформером (как правило, при
  включённом флаге отладки эмитится `console.log` с переданными
  аргументами).

---

## 15. CSS-объявления

Внутри тела блока, элемента, внешнего селектора, квалифицированного
правила и ветвей `@if` могут располагаться обычные CSS-объявления:

```ecss
property-name: value;
property-name: value !important;
```

Особенности:

- Значение токенизируется в массив `valueTokens`. ECSS-переменные
  (`--name`, без обёртки `var()`) превращаются в токен типа
  `ecss-var`; всё остальное (включая нативный `var(--x)`) сохраняется
  как сырой текст в токенах типа `raw`.
- Литерал `!important` распознаётся в любом регистре в конце значения
  (с пробелом или без) и поднимается во флаг `important: true`.
- Префикс свойства не валидируется; `-webkit-…`, `--custom`,
  `unicode-range` и т. п. проходят как есть.

Пример:

```ecss
@block Foo {
  @param --gap unit: 8px;
  padding: --gap 12px;          // [ecss-var "--gap"][raw " 12px"]
  background: var(--external);  // [raw "var(--external)"]
  color: red !important;        // important = true
}
```

---

## 16. Квалифицированные правила и вложенность

ECSS поддерживает **CSS Nesting** в полном объёме (как в современном
CSS). Селектор сохраняется как сырая строка и передаётся в выход без
интерпретации:

```ecss
@block Card {
  &:hover { … }
  & .badge { … }
  > * + * { … }
  [data-state="open"] { … }
}
```

Правила:

- Тело квалифицированного правила — `BlockItem*` с обычными
  ограничениями (без `@param`).
- Селектор может содержать любые CSS-токены, включая функции
  (`:is(...)`, `:has(...)`), скобочные группы, строки и числа.
- На верхнем уровне файла квалифицированное правило тоже допустимо
  (но обычно стили инкапсулируются в `@block`).

---

## 17. Нативные at-rules

ECSS строго ограничивает множество at-rules. Любое имя `@xxx`, не
являющееся ECSS-конструкцией и не входящее в список ниже, — ошибка
`UnknownAtRule`.

### 17.1. Только верхний уровень

- `@charset`
- `@import` (нативная форма; ECSS-импорты — отдельный случай, см. §6)
- `@namespace`

### 17.2. Можно вкладывать

- `@media`
- `@supports`
- `@container`
- `@layer`
- `@scope`
- `@starting-style`
- `@page`
- `@font-face`
- `@keyframes`
- `@counter-style`
- `@font-feature-values`
- `@font-palette-values`
- `@property`
- `@view-transition`
- `@position-try`

### 17.3. Vendor-префиксы

`@-webkit-...`, `@-moz-...`, `@-ms-...` и т. п. **не поддерживаются**
парсером и приводят к ошибке. Кросс-браузерные хитрости должны
выражаться через стандартные конструкции либо генерироваться внешним
PostCSS-этапом.

### 17.4. ECSS-специфичные

Сводный список ECSS at-rules:

- Верхний уровень: `@import`, `@enum`, `@block`, `@const`.
- Тело правил: `@if`, `@elseif`, `@else`, `@const`, `@debug`, `@param`,
  `@element`, `@external`.

---

## 18. Доктринальные комментарии (JSDoc)

Парсер связывает ведущие комментарии с тремя видами объявлений:

- `@block`,
- `@enum`,
- `@param`.

Связывание происходит, если последовательность комментариев непрерывна:

- Между концом комментария и началом объявления нет пустых строк
  (между ними допустимы только пробелы и максимум один перевод строки).
- Цепочка из нескольких подряд идущих комментариев (`//` + `//`,
  `/* */` + `//`, и т. д.) тоже привязывается, если между соседними
  комментариями не более одной пустой строки.

Текст комментария нормализуется:

- Маркеры `//`, `/*`, `*/` удаляются.
- В блочных комментариях у каждой строки удаляется ведущий `*` и до
  одного пробела после него (как в JSDoc).
- Внешние пустые строки обрезаются.

Пример:

```ecss
/**
 * Кнопка сайта.
 * Тёмная тема активируется автоматически.
 */
@block Button {
  /** Включает анимацию при наведении. */
  @param --animated boolean: true;
}
```

В AST `BlockDecl.docComment === "Кнопка сайта.\nТёмная тема активируется
автоматически."`, `ParamDecl.docComment === "Включает анимацию при
наведении."`.

---

## 19. Грамматика (сводный EBNF)

Терминалы записаны в одинарных кавычках. Регулярные элементы CSS Syntax
(`<ident>`, `<number>`, `<dimension>`, `<string>`, `<hash>`) приведены в
угловых скобках без раскрытия.

```ebnf
stylesheet        = top_level* ;

top_level         = import_decl
                  | enum_decl
                  | block_decl
                  | const_decl
                  | qualified_rule
                  | native_at_rule ;

(* === Imports ===================================================== *)

import_decl       = '@import' import_body ';' ;
import_body       = '{' specifier_list '}' 'from' <string>
                  | '*' 'from' <string> ;
specifier_list    = specifier ( ',' specifier )* ','? ;
specifier         = import_name ( 'as' import_name )? ;
import_name       = pascal_ident | custom_property_name ;

(* === Enum ======================================================== *)

enum_decl         = jsdoc? '@enum' pascal_ident extends_clause?
                    '{' 'values' ':' enum_values ';'? '}' ;
extends_clause    = 'extends' pascal_ident ;
enum_values       = <string> ( ','? <string> )* ;

(* === Const ======================================================= *)

const_decl        = '@const' custom_property_name type_annotation
                    ':' literal ';' ;

(* === Block ======================================================= *)

block_decl        = jsdoc? '@block' pascal_ident extends_clause?
                    '{' param_decl* block_item* '}' ;

param_decl        = jsdoc? '@param' custom_property_name '?'?
                    type_annotation ( ':' literal )? ';' ;

block_item        = declaration
                  | qualified_rule
                  | if_chain
                  | const_decl
                  | element_decl
                  | external_decl
                  | debug_stmt
                  | native_at_rule ;

(* === Element / External ========================================= *)

element_decl      = '@element' pascal_ident ( ',' pascal_ident )*
                    '{' element_body '}' ;
element_body      = element_item* ;
element_item      = block_item
                  /* за исключением element_decl и param_decl */ ;

external_decl     = '@external' external_target
                    ( ',' external_target )*
                    '{' external_body '}' ;
external_target   = pascal_ident ( '.' pascal_ident )? ;
external_body     = external_item* ;
external_item     = block_item
                  /* за исключением param_decl */ ;

(* === Conditional ================================================ *)

if_chain          = if_clause elseif_clause* else_clause? ;
if_clause         = '@if' '(' condition ')' '{' block_item* '}' ;
elseif_clause     = '@elseif' '(' condition ')' '{' block_item* '}' ;
else_clause       = '@else' '{' block_item* '}' ;

condition         = or_expr ;
or_expr           = and_expr ( '||' and_expr )* ;
and_expr          = unary    ( '&&' unary    )* ;
unary             = '!' unary | compare ;
compare           = '(' condition ')'
                  | operand ( ( '==' | '!=' ) operand )? ;
operand           = literal | custom_property_name ;

(* === Debug ====================================================== *)

debug_stmt        = '@debug' debug_arg ( ','? debug_arg )* ';' ;
debug_arg         = literal | custom_property_name ;

(* === CSS ======================================================== *)

declaration       = <ident> ':' value_tokens ( '!important' )? ';' ;
value_tokens      = ( ecss_var | raw_token )+ ;
ecss_var          = custom_property_name ;
raw_token         = /* любые CSS-токены, кроме голой ECSS-переменной */ ;

qualified_rule    = selector_text '{' block_item* '}' ;
selector_text     = /* CSS-селектор как сырая строка */ ;

native_at_rule    = '@' <ident> at_prelude ( '{' raw_block '}' | ';' ) ;

(* === Lexicals =================================================== *)

type_annotation   = primitive_type | pascal_ident ;
primitive_type    = 'string' | 'number' | 'unit'
                  | 'boolean' | 'null' | 'color' ;

literal           = <string>
                  | <number>
                  | <dimension>      (* unit-литерал *)
                  | hex_color
                  | color_function
                  | 'true' | 'false' | 'null' ;

hex_color         = <hash>           (* 3, 4, 6 или 8 hex-символов *) ;
color_function    = color_fn_name '(' raw ')' ;
color_fn_name     = 'rgb' | 'rgba' | 'hsl' | 'hsla' | 'hwb'
                  | 'lab' | 'lch' | 'oklab' | 'oklch'
                  | 'color' | 'color-mix' ;

pascal_ident      = /^[A-Z][A-Za-z0-9]*$/ ;
custom_property_name
                  = '--' /[A-Za-z0-9_-]+/ ;
```

---

## 20. Сводка ошибок

Все ошибки бросаются с позицией `[line:column]`. Имена кодов ниже —
варианты `EcssError` в парсере; при чтении сообщения смотрите на текст,
а не на код.

| Код                    | Когда возникает                                                         |
| ---------------------- | ----------------------------------------------------------------------- |
| `ExpectedPascalCase`   | Имя `@enum` / `@block` / `@element` / `extends` не PascalCase           |
| `ExpectedQuotedString` | Значение `@enum` не строковый литерал                                   |
| `ExpectedValues`       | В теле `@enum` не найдена секция `values:`                              |
| `UnknownType`          | Неизвестный тип в `@param` / `@const`                                   |
| `UnknownUnit`          | Неизвестный суффикс единицы измерения                                   |
| `InvalidUnitCase`      | Суффикс единицы содержит прописные буквы                                |
| `InvalidHexColor`      | Hex-литерал длины не 3, 4, 6 или 8                                      |
| `UnknownColorFunction` | Цветовая функция не из белого списка                                    |
| `InvalidLiteral`       | Идентификатор там, где ожидается литерал                                |
| `ParamAfterBody`       | `@param` после первого не-`@param` элемента                             |
| `ParamInsideElement`   | `@param` внутри `@element`                                              |
| `ParamInsideExternal`  | `@param` внутри `@external`                                             |
| `ElementOutsideBlock`  | `@element` на верхнем уровне                                            |
| `ElementInsideElement` | `@element` внутри `@element`                                            |
| `ExternalOutsideBlock` | `@external` на верхнем уровне                                           |
| `DebugAtTopLevel`      | `@debug` вне `@block`                                                   |
| `EmptyDebugArgs`       | `@debug` без аргументов                                                 |
| `UnexpectedElse`       | `@else` / `@elseif` без предшествующего `@if`                           |
| `InvalidCondition`     | Синтаксически некорректное условие в `@if`                              |
| `ImportInBody`         | `@import` ECSS-формы внутри тела правила                                |
| `UnknownAtRule`        | Неизвестный или vendor-префиксный at-rule                               |
| `Custom("...")`        | Прочие частные ошибки (`@const` с блоком, дубликаты в списках, и т. п.) |

---

## Приложение A. Полный пример

```ecss
// Импорты
@import { Theme, BaseSize } from './tokens.ecss';
@import * from './reset.ecss';

// Перечисления
/**
 * Темы оформления, поддерживаемые приложением.
 */
@enum AppTheme extends Theme {
  values: "system";
}

// Глобальные константы
@const --gutter unit: 16px;
@const --primary color: #4a90e2;

// Блок с параметрами и элементами
/** Базовая кнопка. */
@block Button {
  /** Тема визуала. */
  @param --theme AppTheme: "light";
  /** Отключённое состояние. */
  @param --disabled boolean: false;
  /** Размер; необязательный. */
  @param --size? BaseSize;

  display: inline-flex;
  gap: calc(--gutter / 2);
  padding: 8px 12px;
  border-radius: 6px;

  @if (--disabled) {
    opacity: 0.4;
    cursor: not-allowed;
  } @elseif (--theme == "dark") {
    background: #111;
    color: #fafafa;
  } @else {
    background: var(--primary);
    color: white;
  }

  &:hover {
    transform: translateY(-1px);

    @element Icon {
      transform: rotate(2deg);
    }
  }

  @element Icon {
    width: 1em;
    height: 1em;
  }
}

// Расширение существующего блока
@block PrimaryButton extends Button {
  @param --pulse boolean: false;

  @if (--pulse) {
    animation: pulse 1.6s infinite;
  }

  @external Button.Icon {
    color: currentColor;
  }
}

@keyframes pulse {
  0%   { transform: scale(1); }
  50%  { transform: scale(1.04); }
  100% { transform: scale(1); }
}
```
