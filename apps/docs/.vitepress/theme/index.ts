import DefaultTheme from 'vitepress/theme';
import { h } from 'vue';

import './vars.css';

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'nav-bar-title-after': () =>
        h('span', { class: 'version-badge' }, 'v0.2'),
    });
  },
};
