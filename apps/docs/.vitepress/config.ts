import { defineConfig } from 'vitepress';

import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ecssGrammar = JSON.parse(
  readFileSync(path.resolve(__dirname, './ecss.tmLanguage.json'), 'utf-8'),
);

const enSidebar = [
  {
    text: 'Guide',
    items: [
      { text: 'Introduction', link: '/guide/introduction' },
      { text: 'Getting Started', link: '/guide/getting-started' },
      { text: 'Parameters and States', link: '/guide/parameters-and-states' },
      { text: 'Enums and Constants', link: '/guide/enums-and-consts' },
      { text: 'Nested Elements', link: '/guide/elements' },
      { text: 'Components and Adapters', link: '/guide/components' },
      { text: 'How ECSS Compiles', link: '/guide/compilation' },
      { text: 'Module System', link: '/guide/module-system' },
      { text: 'Comparison', link: '/guide/comparison' },
      { text: 'FAQ', link: '/guide/faq' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'Overview', link: '/reference/' },
      {
        text: 'Directives',
        collapsed: false,
        items: [
          { text: 'Overview', link: '/reference/directives/' },
          { text: '@block', link: '/reference/directives/block' },
          { text: '@const', link: '/reference/directives/const' },
          { text: '@debug', link: '/reference/directives/debug' },
          { text: '@element', link: '/reference/directives/element' },
          { text: '@enum', link: '/reference/directives/enum' },
          { text: '@external', link: '/reference/directives/external' },
          { text: '@if / @elseif / @else', link: '/reference/directives/if' },
          { text: '@import', link: '/reference/directives/import' },
          { text: '@param', link: '/reference/directives/param' },
        ],
      },
      { text: 'Data Types', link: '/reference/types' },
      { text: 'Inheritance', link: '/reference/inheritance' },
      {
        text: 'Adapters',
        collapsed: false,
        items: [
          { text: 'Overview', link: '/reference/adapters/' },
          { text: 'React', link: '/reference/adapters/react' },
          { text: 'Vue', link: '/reference/adapters/vue' },
          { text: 'Svelte', link: '/reference/adapters/svelte' },
          { text: 'SolidJS', link: '/reference/adapters/solid' },
          { text: 'Astro', link: '/reference/adapters/astro' },
          { text: 'Vanilla JS (DOM)', link: '/reference/adapters/dom' },
        ],
      },
      { text: 'Configuration', link: '/reference/configuration/' },
      { text: 'TypeScript Integration', link: '/reference/typescript' },
      { text: 'Editor Support', link: '/reference/editors' },
      {
        text: 'Core API',
        collapsed: false,
        items: [{ text: 'blocks', link: '/reference/core/blocks' }],
      },
      { text: 'Compilation Errors', link: '/reference/errors' },
    ],
  },
];

const ruSidebar = [
  {
    text: 'Руководство',
    items: [
      { text: 'Введение', link: '/ru/guide/introduction' },
      { text: 'Быстрый старт', link: '/ru/guide/getting-started' },
      {
        text: 'Параметры и состояния',
        link: '/ru/guide/parameters-and-states',
      },
      { text: 'Перечисления и константы', link: '/ru/guide/enums-and-consts' },
      { text: 'Вложенные элементы', link: '/ru/guide/elements' },
      { text: 'Компоненты и адаптеры', link: '/ru/guide/components' },
      { text: 'Как ECSS компилируется', link: '/ru/guide/compilation' },
      { text: 'Модульная система', link: '/ru/guide/module-system' },
      { text: 'Сравнение', link: '/ru/guide/comparison' },
      { text: 'Частые вопросы', link: '/ru/guide/faq' },
    ],
  },
  {
    text: 'Справочник',
    items: [
      { text: 'Обзор', link: '/ru/reference/' },
      {
        text: 'Директивы',
        collapsed: false,
        items: [
          { text: 'Обзор', link: '/ru/reference/directives/' },
          { text: '@block', link: '/ru/reference/directives/block' },
          { text: '@const', link: '/ru/reference/directives/const' },
          { text: '@debug', link: '/ru/reference/directives/debug' },
          { text: '@element', link: '/ru/reference/directives/element' },
          { text: '@enum', link: '/ru/reference/directives/enum' },
          { text: '@external', link: '/ru/reference/directives/external' },
          {
            text: '@if / @elseif / @else',
            link: '/ru/reference/directives/if',
          },
          { text: '@import', link: '/ru/reference/directives/import' },
          { text: '@param', link: '/ru/reference/directives/param' },
        ],
      },
      { text: 'Типы данных', link: '/ru/reference/types' },
      { text: 'Наследование', link: '/ru/reference/inheritance' },
      {
        text: 'Адаптеры',
        collapsed: false,
        items: [
          { text: 'Обзор', link: '/ru/reference/adapters/' },
          { text: 'React', link: '/ru/reference/adapters/react' },
          { text: 'Vue', link: '/ru/reference/adapters/vue' },
          { text: 'Svelte', link: '/ru/reference/adapters/svelte' },
          { text: 'SolidJS', link: '/ru/reference/adapters/solid' },
          { text: 'Astro', link: '/ru/reference/adapters/astro' },
          { text: 'Vanilla JS (DOM)', link: '/ru/reference/adapters/dom' },
        ],
      },
      { text: 'Конфигурация', link: '/ru/reference/configuration/' },
      { text: 'Интеграция с TypeScript', link: '/ru/reference/typescript' },
      { text: 'Поддержка редакторов', link: '/ru/reference/editors' },
      {
        text: 'Core API',
        collapsed: false,
        items: [{ text: 'blocks', link: '/ru/reference/core/blocks' }],
      },
      { text: 'Ошибки компиляции', link: '/ru/reference/errors' },
    ],
  },
];

export default defineConfig({
  title: 'ECSS',
  description:
    'Extended CSS — declarative component state management in stylesheets',

  srcDir: 'content',

  head: [['link', { rel: 'icon', href: '/logo.svg', type: 'image/svg+xml' }]],

  markdown: {
    languages: [
      {
        ...ecssGrammar,
        name: 'ecss',
      },
    ],
  },

  locales: {
    root: {
      label: '🇬🇧 English',
      lang: 'en',
      description:
        'Extended CSS — declarative component state management in stylesheets',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/guide/introduction' },
          { text: 'Reference', link: '/reference/' },
        ],
        sidebar: enSidebar,
        outline: { label: 'On this page', level: [2, 3] },
        docFooter: { prev: 'Previous page', next: 'Next page' },
        returnToTopLabel: 'Return to top',
        sidebarMenuLabel: 'Menu',
        darkModeSwitchLabel: 'Appearance',
        footer: {
          copyright:
            'Copyright © 2026 <a href="https://github.com/ruslan-mart">Ruslan Martynov</a>',
        },
      },
    },
    ru: {
      label: '🇷🇺 Русский',
      lang: 'ru',
      description:
        'Extended CSS — декларативное управление состоянием компонентов',
      themeConfig: {
        nav: [
          { text: 'Руководство', link: '/ru/guide/introduction' },
          { text: 'Справочник', link: '/ru/reference/' },
        ],
        sidebar: ruSidebar,
        outline: { label: 'На этой странице', level: [2, 3] },
        docFooter: { prev: 'Предыдущая страница', next: 'Следующая страница' },
        returnToTopLabel: 'Наверх',
        sidebarMenuLabel: 'Меню',
        darkModeSwitchLabel: 'Тема',
        footer: {
          copyright:
            'Copyright © 2026 <a href="https://github.com/ruslan-mart">Ruslan Martynov</a>',
        },
        search: {
          provider: 'local',
          options: {
            translations: {
              button: { buttonText: 'Поиск', buttonAriaLabel: 'Поиск' },
              modal: {
                noResultsText: 'Ничего не найдено',
                resetButtonTitle: 'Сбросить',
                footer: {
                  selectText: 'выбрать',
                  navigateText: 'перейти',
                  closeText: 'закрыть',
                },
              },
            },
          },
        },
      },
    },
  },

  themeConfig: {
    logo: '/logo.svg',
    siteTitle: 'ECSS',
    socialLinks: [
      { icon: 'github', link: 'https://github.com/webeach/ecss' },
      {
        icon: {
          svg: '<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>',
        },
        link: 'https://t.me/webeach_ru',
      },
    ],
    search: {
      provider: 'local',
    },
  },
});
