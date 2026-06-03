<div align="center">
  <h1>ECSS Documentation</h1>
  <br>
  <img alt="ECSS" src="./content/public/logo.svg" height="240">
  <br>
  <br>
  <p style="text-decoration: none">
    <a href="https://github.com/webeach/ecss/actions">
      <img src="https://img.shields.io/github/actions/workflow/status/webeach/ecss/ci.yml?color=c856c6&labelColor=a440a4" alt="build" />
    </a>
    <a href="https://ecss.webea.ch">
      <img src="https://img.shields.io/website?url=https%3A%2F%2Fecss.webea.ch&label=ecss.webea.ch&color=c856c6&labelColor=a440a4" alt="website" />
    </a>
  </p>
  <p><a href="./README.md">🇺🇸 English version</a> | <a href="./README.ru.md">🇷🇺 Русская версия</a></p>
  <p>Официальная документация ECSS — исходники сайта <a href="https://ecss.webea.ch">ecss.webea.ch</a>, собранного на VitePress.</p>
  <p>
    <a href="https://ecss.webea.ch/ru/" style="font-size: 1.5em">📖 Открыть документацию</a>
  </p>
</div>

---

Этот пакет — исходный код сайта документации ECSS. Сайт двуязычный: английская версия живёт в корне (`content/`), русская — в `content/ru/`.

---

## 🛠 Локальная разработка

Зависимости ставятся из корня монорепозитория:

```bash
pnpm install
```

Dev-сервер с горячей перезагрузкой (порт 8190):

```bash
pnpm --filter @ecss/docs dev
```

Сборка и предпросмотр прод-версии:

```bash
pnpm --filter @ecss/docs build
pnpm --filter @ecss/docs preview
```

---

## 📁 Структура

| Путь                              | Назначение                                                          |
| --------------------------------- | ------------------------------------------------------------------- |
| `content/`                        | Английская версия (root-локаль): `guide/`, `reference/`, `index.md` |
| `content/ru/`                     | Русская версия                                                      |
| `content/public/`                 | Статика (логотип, иконки)                                           |
| `.vitepress/config.ts`            | Конфиг VitePress: навигация, сайдбары, локали                       |
| `.vitepress/theme/`               | Кастомная тема: фирменные цвета и бейдж версии                      |
| `.vitepress/ecss.tmLanguage.json` | TextMate-грамматика подсветки `.ecss`                               |

---

## ✍️ Правки

- Страницы — обычный Markdown. Английскую и русскую версии держим синхронно: правка в `content/<путь>` должна отражаться в `content/ru/<путь>`.
- Новые страницы добавляются в сайдбар в `.vitepress/config.ts` (`enSidebar` / `ruSidebar`).
- После изменений прогоните `pnpm --filter @ecss/docs build` — сборка проверяет мёртвые ссылки.

---

## 👨‍💻 Автор

Разработка и поддержка: [Руслан Мартынов](https://github.com/ruslan-mart)

Если нашёл баг или есть предложение — открывай issue или отправляй pull request.

---

## 📄 Лицензия

Распространяется под [лицензией MIT](https://github.com/webeach/ecss/blob/main/LICENSE).
