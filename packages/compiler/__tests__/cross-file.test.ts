/**
 * Cross-file module system tests: extends, @external, @const/var, @enum.
 * These tests use the actual parser and `compileModule` with a mock host.
 */

import { describe, expect, it } from 'vitest';

import { compileModule } from '../src/compile';
import type { ModuleHost } from '../src/module-host';

function makeHost(files: Record<string, string>): ModuleHost {
  return {
    readFile(absPath: string): string {
      const content = files[absPath];
      if (content === undefined) {
        throw new Error(`File not found: ${absPath}`);
      }
      return content;
    },
    exists(absPath: string): boolean {
      return Object.prototype.hasOwnProperty.call(files, absPath);
    },
  };
}

const CONFIG_DIR = '/project';

function run(
  files: Record<string, string>,
  entry: string,
  aliases?: Record<string, string>,
) {
  const host = makeHost(files);
  return compileModule(entry, { configDir: CONFIG_DIR, aliases }, host);
}

describe('cross-file @block extends', () => {
  it('child block inherits CSS class from parent', () => {
    const files = {
      '/project/base.ecss': '@block Base { color: blue; }',
      '/project/child.ecss':
        '@import { Base } from "./base.ecss"; @block Child extends Base { font-size: 14px; }',
    };
    const result = run(files, '/project/child.ecss');

    // Child CSS only contains its own rules; base CSS is in base.ecss output
    expect(result.css).toContain('.Child-');
    // JS should contain both class names concatenated (inheritance)
    expect(result.js).toContain('Base-');
    expect(result.js).toContain('Child-');
  });

  it('dependencies list includes the dep file', () => {
    const files = {
      '/project/base.ecss': '@block Base { color: blue; }',
      '/project/child.ecss':
        '@import { Base } from "./base.ecss"; @block Child extends Base { }',
    };
    const result = run(files, '/project/child.ecss');
    expect(result.dependencies).toContain('/project/base.ecss');
  });

  it('child block inherits parent params', () => {
    const files = {
      '/project/base.ecss': `
        @block Base {
          @param --color? string: "blue";
          font-family: --color;
        }
      `,
      '/project/child.ecss': `
        @import { Base } from "./base.ecss";
        @block Child extends Base {
          font-size: 14px;
        }
      `,
    };
    const result = run(files, '/project/child.ecss');
    // Inherited param should appear in DTS (camelCase field name)
    expect(result.dts).toContain('color');
  });

  it('3-level chain: A → B → C, all in different files', () => {
    const files = {
      '/project/a.ecss': '@block A { color: red; }',
      '/project/b.ecss':
        '@import { A } from "./a.ecss"; @block B extends A { font-size: 14px; }',
      '/project/c.ecss':
        '@import { B } from "./b.ecss"; @block C extends B { margin: 0; }',
    };
    const result = run(files, '/project/c.ecss');
    // The entry CSS only contains the locally-defined C block
    expect(result.css).toContain('.C-');
    // The JS for C should reference A, B, and C class names for inheritance
    expect(result.js).toContain('A-');
    expect(result.js).toContain('B-');
    expect(result.js).toContain('C-');
    expect(result.dependencies).toContain('/project/a.ecss');
    expect(result.dependencies).toContain('/project/b.ecss');
  });
});

describe('cross-file @external', () => {
  it('@external references an imported block', () => {
    const files = {
      '/project/card.ecss': '@block Card { border: 1px solid; }',
      '/project/list.ecss': `
        @import { Card } from "./card.ecss";
        @block List {
          @external Card {
            margin-bottom: 8px;
          }
        }
      `,
    };
    const result = run(files, '/project/list.ecss');
    // The CSS should reference the Card class in a nested selector
    expect(result.css).toContain('.Card-');
  });

  it('@external references an imported block element', () => {
    const files = {
      '/project/card.ecss': `
        @block Card {
          @element Icon { color: blue; }
        }
      `,
      '/project/list.ecss': `
        @import { Card } from "./card.ecss";
        @block List {
          @external Card.Icon {
            margin-right: 4px;
          }
        }
      `,
    };
    const result = run(files, '/project/list.ecss');
    expect(result.css).toContain('.Card-');
  });
});

describe('cross-file @const', () => {
  it('uses an imported @const in a block', () => {
    const files = {
      '/project/tokens.ecss': '@const --gap unit: 4px;',
      '/project/button.ecss': `
        @import { --gap } from "./tokens.ecss";
        @block Button {
          margin: --gap 10px;
        }
      `,
    };
    const result = run(files, '/project/button.ecss');
    // --gap ecss-var is substituted with the unit value 4px
    expect(result.css).toContain('margin: 4px 10px');
  });

  it('uses an imported @const with `as` rename', () => {
    const files = {
      '/project/tokens.ecss': '@const --gap unit: 4px;',
      '/project/button.ecss': `
        @import { --gap as --spacing } from "./tokens.ecss";
        @block Button {
          padding: --spacing 10px;
        }
      `,
    };
    const result = run(files, '/project/button.ecss');
    expect(result.css).toContain('padding: 4px 10px');
  });
});

describe('cross-file @enum', () => {
  it('uses an imported @enum as @param type', () => {
    const files = {
      '/project/enums.ecss': '@enum Theme { values: "light", "dark"; }',
      '/project/button.ecss': `
        @import { Theme } from "./enums.ecss";
        @block Button {
          @param --theme? Theme: "light";
          color: red;
        }
      `,
    };
    const result = run(files, '/project/button.ecss');
    // No error thrown = success
    expect(result.css).toContain('.Button-');
    expect(result.dts).toContain('Theme');
  });
});

describe('JS auto-dependencies', () => {
  it('prepends side-effect import for each imported ECSS dep', () => {
    const files = {
      '/project/tokens.ecss': '@const --gap unit: 4px;',
      '/project/button.ecss':
        '@import { --gap } from "./tokens.ecss"; @block Button { padding: --gap 0; }',
    };
    const result = run(files, '/project/button.ecss');
    expect(result.js).toMatch(/import ["']\.\/tokens\.ecss["']/);
  });
});

describe('CSS aliases for native @import', () => {
  it('rewrites native CSS @import paths using aliases', () => {
    const files = {
      '/project/button.ecss':
        "@import './styles/reset.css'; @block Button { color: red; }",
    };
    const result = run(files, '/project/button.ecss', {
      '#reset': './styles/reset.css',
    });
    // The CSS import should be preserved (no alias match for relative import)
    expect(result.css).toMatch(/@import ["']\.\/styles\/reset\.css["']/);
  });
});
