# @const

Директива `@const` объявляет именованную константу.

## Синтаксис

На верхнем уровне файла:

```ecss
@const --name Type: value;
```

Внутри `@block`:

```ecss
@block Button {
  @const --name Type: value;
}
```

Имя начинается с `--`, тип указывается явно. Все поддерживаемые типы описаны в [справочнике типов данных](/ru/reference/types).

## Область видимости

- Константа на верхнем уровне видна всему файлу и может быть импортирована в другие файлы через [`@import`](/ru/reference/directives/import).
- Константа внутри `@block` видна только этому блоку.
- Объявить константу с тем же именем, что уже есть в области видимости — ошибка.

## Использование в CSS

Константа подставляется в значения CSS-деклараций по имени:

```ecss
@const --primary color: #646cff;
@const --radius unit: 6px;

@block Button {
  background: --primary;
  border-radius: --radius;
  color: #fff;
}
```

## Использование в @if

Константу можно использовать в условиях `@if` — например, сравнить параметр с константой:

```ecss
@const --brand color: #646cff;

@block Button {
  @param --color? color;

  @if (--color == --brand) {
    font-weight: 600;
  }
}
```

## Импорт

Константу можно объявить в одном файле и импортировать в другие через [`@import`](/ru/reference/directives/import):

```ecss
// tokens.ecss
@const --primary color: #646cff;
@const --danger color: #e53e3e;
```

```ecss
// Button.ecss
@import { --primary, --danger } from "./tokens.ecss";

@block Button {
  @param --variant Variant;

  @if (--variant == "primary") {
    background: --primary;
  }

  @if (--variant == "danger") {
    background: --danger;
  }
}
```

## Пример

```ecss
@const --color-primary color: #646cff;
@const --color-danger color: #e53e3e;

@const --spacing-sm unit: 4px;
@const --spacing-md unit: 8px;
@const --spacing-lg unit: 16px;

@const --radius unit: 6px;

@block Button {
  padding: --spacing-md --spacing-lg;
  background: --color-primary;
  border-radius: --radius;
  color: #fff;
}

@block DangerButton {
  padding: --spacing-md --spacing-lg;
  background: --color-danger;
  border-radius: --radius;
  color: #fff;
}
```

## См. также

- [Типы данных](/ru/reference/types) — описание всех поддерживаемых типов
- [`@import`](/ru/reference/directives/import) — импорт констант из других файлов
- [`@if`](/ru/reference/directives/if) — использование констант в условиях
- [`@debug`](/ru/reference/directives/debug) — вывод значений констант при отладке
