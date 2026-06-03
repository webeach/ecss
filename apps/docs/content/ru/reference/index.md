# Справочник

Полное описание языка ECSS, конфигурации сборки и адаптеров.

## Язык

- [Директивы](/ru/reference/directives/) — `@block`, `@param`, `@enum`, `@if` и остальные конструкции ECSS.
- [Типы данных](/ru/reference/types) — типы параметров и констант (`boolean`, `unit`, `color`, перечисления и др.).

## Сборка и интеграция

- [Конфигурация](/ru/reference/configuration/) — файл `ecss.config` и его опции.
- [Адаптеры](/ru/reference/adapters/) — генерация компонентов для React, Vue, Svelte, SolidJS, Astro и чистого DOM.

## Рантайм

- [Core API: blocks](/ru/reference/core/blocks) — низкоуровневый объект `blocks`. Нужен для своего рендерера или понимания того, что под капотом; при работе с фреймворком используйте [адаптеры](/ru/reference/adapters/).

---

У ECSS нет отдельного CLI — он работает как плагин сборщика (Vite и др.). Настройка — в разделе [Конфигурация](/ru/reference/configuration/).
