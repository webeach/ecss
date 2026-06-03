---
layout: home

hero:
  name: ECSS
  text: Extended CSS
  tagline: Declarative component state management right in your stylesheets — no JavaScript logic in components.
  image:
    src: /logo.svg
    alt: ECSS
  actions:
    - theme: brand
      text: Introduction
      link: /guide/introduction
    - theme: alt
      text: Getting Started
      link: /guide/getting-started

features:
  - icon: 🎨
    title: A superset of CSS
    details: Any valid CSS is valid ECSS. Use the familiar syntax and add only what you need.

  - icon: ⚡
    title: State without JS
    details: Declare component parameters and conditional styles right in the .ecss file via @param and @if. The logic stays in the styles.

  - icon: 🔒
    title: Fully typed
    details: The TypeScript plugin generates precise types for every *.ecss import. Autocompletion and type checking work out of the box.

  - icon: 🔌
    title: Any framework
    details: Works with React, Vue, Svelte and SolidJS through a native Vite plugin.

  - icon: 🛠️
    title: VS Code support
    details: The ECSS — Extended CSS extension provides syntax highlighting, error diagnostics and hover hints.

  - icon: 📦
    title: Minimal runtime
    details: A tiny runtime helper assembles classes and CSS variables — almost nothing else ends up in the bundle. No heavy dependencies.
---
