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
  <p>Official ECSS documentation — the source of <a href="https://ecss.webea.ch">ecss.webea.ch</a>, built with VitePress.</p>
  <p>
    <a href="https://ecss.webea.ch/" style="font-size: 1.5em">📖 Open the docs</a>
  </p>
</div>

---

This package is the source of the ECSS documentation site. The site is bilingual: the English version lives at the root (`content/`), and the Russian version in `content/ru/`.

---

## 🛠 Local development

Dependencies are installed from the monorepo root:

```bash
pnpm install
```

Dev server with hot reload (port 8190):

```bash
pnpm --filter @ecss/docs dev
```

Build and preview the production site:

```bash
pnpm --filter @ecss/docs build
pnpm --filter @ecss/docs preview
```

---

## 📁 Structure

| Path                              | Purpose                                                           |
| --------------------------------- | ----------------------------------------------------------------- |
| `content/`                        | English version (root locale): `guide/`, `reference/`, `index.md` |
| `content/ru/`                     | Russian version                                                   |
| `content/public/`                 | Static assets (logo, icons)                                       |
| `.vitepress/config.ts`            | VitePress config: navigation, sidebars, locales                   |
| `.vitepress/theme/`               | Custom theme: brand colors and the version badge                  |
| `.vitepress/ecss.tmLanguage.json` | TextMate grammar for `.ecss` highlighting                         |

---

## ✍️ Editing

- Pages are plain Markdown. Keep the English and Russian versions in sync: a change in `content/<path>` should be mirrored in `content/ru/<path>`.
- New pages are added to the sidebar in `.vitepress/config.ts` (`enSidebar` / `ruSidebar`).
- After changes, run `pnpm --filter @ecss/docs build` — the build checks for dead links.

---

## 👨‍💻 Author

Built and maintained by [Ruslan Martynov](https://github.com/ruslan-mart)

Found a bug or have a suggestion? Open an issue or send a pull request.

---

## 📄 License

Distributed under the [MIT License](https://github.com/webeach/ecss/blob/main/LICENSE).
