import { generateDts, compile } from '../src';
import { analyze } from '../src/semantic';
import {
  block,
  blockRule,
  clause,
  cmp,
  constDecl,
  constItem,
  constRule,
  decl,
  elementItem,
  enumRule,
  ifChain,
  litBool,
  litString,
  litUnit,
  opLit,
  param,
  rawDecl,
  sheet,
  tokVar,
  varRef,
} from './ast-helpers';

// ─── Semantic errors ──────────────────────────────────────────────────────────

describe('inheritance — semantic errors', () => {
  it('rejects unknown parent block', () => {
    const ast = sheet([
      blockRule(block({ name: 'Child', extends: 'Missing' })),
    ]);
    expect(() => analyze(ast)).toThrow(
      /@block 'Child' extends unknown @block 'Missing'/,
    );
  });

  it('rejects cyclic inheritance (A → B → A)', () => {
    const ast = sheet([
      blockRule(block({ name: 'A', extends: 'B' })),
      blockRule(block({ name: 'B', extends: 'A' })),
    ]);
    expect(() => analyze(ast)).toThrow(/Cyclic @block inheritance/);
  });

  it('rejects cyclic inheritance (A → B → C → A)', () => {
    const ast = sheet([
      blockRule(block({ name: 'A', extends: 'B' })),
      blockRule(block({ name: 'B', extends: 'C' })),
      blockRule(block({ name: 'C', extends: 'A' })),
    ]);
    expect(() => analyze(ast)).toThrow(/Cyclic @block inheritance/);
  });

  it('rejects self-referential block', () => {
    const ast = sheet([blockRule(block({ name: 'A', extends: 'A' }))]);
    expect(() => analyze(ast)).toThrow(/Cyclic @block inheritance/);
  });

  it('rejects duplicate @param name from direct parent', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          params: [
            param({
              name: '--color',
              type: 'string',
              default: litString('red'),
            }),
          ],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          params: [
            param({
              name: '--color',
              type: 'string',
              default: litString('blue'),
            }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(
      /@param '--color' in @block 'Child' duplicates inherited @param from @block 'Base'/,
    );
  });

  it('rejects duplicate @param name inherited transitively (grandparent)', () => {
    // Grandparent defines --x, parent inherits it, child tries to re-define --x.
    const ast = sheet([
      blockRule(
        block({
          name: 'Grand',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
          ],
        }),
      ),
      blockRule(block({ name: 'Parent', extends: 'Grand' })),
      blockRule(
        block({
          name: 'Child',
          extends: 'Parent',
          params: [
            param({ name: '--x', type: 'string', default: litString('b') }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(
      /@param '--x' in @block 'Child' duplicates inherited @param from @block 'Grand'/,
    );
  });

  it('accepts valid inheritance with disjoint @param names', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          params: [
            param({
              name: '--color',
              type: 'string',
              default: litString('red'),
            }),
          ],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          params: [
            param({ name: '--size', type: 'unit', default: litUnit(16, 'px') }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects reference to parent @const in child body (unknown variable)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          body: [
            constItem(
              constDecl({
                name: '--primary',
                type: 'string',
                value: litString('blue'),
              }),
            ),
          ],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [decl('color', [tokVar('--primary')])],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Unknown ECSS variable '--primary'/);
  });
});

// ─── Two-level chain ──────────────────────────────────────────────────────────

describe('inheritance — two-level chain (Parent extends Base)', () => {
  const config = {
    filePath: 'test/Btn.ecss',
    runtimeImport: '@ecss/transformer/runtime',
  };

  function makeAst() {
    return sheet([
      blockRule(
        block({
          name: 'Base',
          params: [
            param({
              name: '--color',
              type: 'string',
              default: litString('red'),
            }),
          ],
          body: [rawDecl('border-radius', '6px')],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          params: [
            param({ name: '--size', type: 'unit', default: litUnit(14, 'px') }),
          ],
          body: [decl('font-size', [tokVar('--size')])],
        }),
      ),
    ]);
  }

  it('emits both Base and Child CSS classes', () => {
    const { css } = compile(makeAst(), config);
    // Both blocks should have their own CSS rule
    expect(css).toMatch(/\.Base-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toMatch(/\.Child-[a-zA-Z0-9_-]+\s*\{/);
  });

  it('child CSS rule emits only own param default (not parent default)', () => {
    const { css } = compile(makeAst(), config);
    // The --color default should appear in Base's rule but NOT in Child's rule
    const baseMatch = css.match(/\.Base-([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/s);
    const childMatch = css.match(/\.Child-([a-zA-Z0-9_-]+)\s*\{([^}]*)\}/s);
    expect(baseMatch).toBeTruthy();
    expect(childMatch).toBeTruthy();
    // Base rule has --color default; child rule does NOT.
    expect(baseMatch![2]).toMatch(/--e-[a-zA-Z0-9_-]+-color/);
    expect(childMatch![2]).not.toMatch(/--e-[a-zA-Z0-9_-]+-color/);
    // Child rule has --size default.
    expect(childMatch![2]).toMatch(/--e-[a-zA-Z0-9_-]+-size/);
  });

  it('JS `c` field includes parent class name before child class name', () => {
    const { js } = compile(makeAst(), config);
    // const Child = createBlock({ className: 'Base-xxx Child-yyy', ...
    expect(js).toMatch(
      /const Child = createBlock\(\{[\s\S]*?className: 'Base-[a-zA-Z0-9_-]+ Child-[a-zA-Z0-9_-]+'/,
    );
    // Base itself has only its own class
    expect(js).toMatch(
      /const Base = createBlock\(\{[\s\S]*?className: 'Base-[a-zA-Z0-9_-]+'/,
    );
  });

  it('JS `p` field for Child includes inherited --color param and own --size param', () => {
    const { js } = compile(makeAst(), config);
    // The child descriptor should list both params
    // Find the Child block descriptor section
    const childStart = js.indexOf('const Child = createBlock({');
    const childEnd = js.indexOf('});', childStart);
    const childDescriptor = js.slice(childStart, childEnd);
    expect(childDescriptor).toMatch(/'color', '--e-[a-zA-Z0-9_-]+-color'/);
    expect(childDescriptor).toMatch(/'size', '--e-[a-zA-Z0-9_-]+-size'/);
  });

  it('d.ts for Child includes inherited param (with correct required flag)', () => {
    const dts = generateDts(makeAst(), { filePath: 'test/Btn.ecss' });
    // ChildParams should contain both color? (optional, has default) and size? (optional, has default)
    expect(dts).toContain('interface ChildParams {');
    expect(dts).toMatch(/ChildParams[\s\S]*?color\?:\s*string/);
    expect(dts).toMatch(/ChildParams[\s\S]*?size\?:\s*_UnitValue/);
  });
});

// ─── Required parameter from parent ──────────────────────────────────────────

describe('inheritance — required parent param appears required in child d.ts', () => {
  it('child d.ts includes inherited param without | null (optional: false preserved)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          params: [
            // No default, not optional → type is plain `string` (no | null)
            param({ name: '--label', type: 'string' }),
          ],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          params: [
            // Has default → must be optional (ECSS forbids required+default).
            // DTS type is `string | null` (optional: true).
            param({ name: '--extra', type: 'string', default: litString('x') }),
            // Optional param → type includes | null
            param({ name: '--hint', type: 'string', optional: true }),
          ],
        }),
      ),
    ]);

    const dts = generateDts(ast, { filePath: 'test/Btn.ecss' });
    expect(dts).toContain('interface ChildParams {');
    // `label` is required (`optional: false` preserved, no default): the
    // field uses `name:` (no `?`) so TypeScript enforces presence, and
    // the type is `string` (no `| null`).
    expect(dts).toMatch(/ChildParams[\s\S]*?\blabel:\s*string(?!\s*\|)/);
    // `extra` has a default so it's optional → `string | null` + `?:` marker
    expect(dts).toMatch(/ChildParams[\s\S]*?\bextra\?:\s*string \| null/);
    // `hint` is `string | null` (optional: true)
    expect(dts).toMatch(/ChildParams[\s\S]*?\bhint\?:\s*string \| null/);
  });
});

// ─── Three-level chain ────────────────────────────────────────────────────────

describe('inheritance — three-level chain (Grand → Parent → Child)', () => {
  function makeAst() {
    return sheet([
      blockRule(
        block({
          name: 'Grand',
          params: [
            param({
              name: '--color',
              type: 'string',
              default: litString('red'),
            }),
          ],
          body: [rawDecl('border-radius', '4px')],
        }),
      ),
      blockRule(
        block({
          name: 'Parent',
          extends: 'Grand',
          params: [
            param({ name: '--size', type: 'unit', default: litUnit(14, 'px') }),
          ],
          body: [rawDecl('padding', '4px')],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Parent',
          params: [
            param({
              name: '--active',
              type: 'boolean',
              default: litBool(false),
            }),
          ],
          body: [rawDecl('font-weight', 'bold')],
        }),
      ),
    ]);
  }

  it('emits three CSS classes (one per block)', () => {
    const { css } = compile(makeAst(), { filePath: 'test/Chain.ecss' });
    expect(css).toMatch(/\.Grand-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toMatch(/\.Parent-[a-zA-Z0-9_-]+\s*\{/);
    expect(css).toMatch(/\.Child-[a-zA-Z0-9_-]+\s*\{/);
  });

  it('JS `c` for Child includes Grand, Parent, and Child classes in order', () => {
    const { js } = compile(makeAst(), { filePath: 'test/Chain.ecss' });
    expect(js).toMatch(
      /const Child = createBlock\(\{[\s\S]*?className: 'Grand-[a-zA-Z0-9_-]+ Parent-[a-zA-Z0-9_-]+ Child-[a-zA-Z0-9_-]+'/,
    );
    expect(js).toMatch(
      /const Parent = createBlock\(\{[\s\S]*?className: 'Grand-[a-zA-Z0-9_-]+ Parent-[a-zA-Z0-9_-]+'/,
    );
  });

  it('Child d.ts includes all three params', () => {
    const dts = generateDts(makeAst(), { filePath: 'test/Chain.ecss' });
    expect(dts).toContain('interface ChildParams {');
    expect(dts).toMatch(/ChildParams[\s\S]*?\bcolor\?:\s*string/);
    expect(dts).toMatch(/ChildParams[\s\S]*?\bsize\?:\s*_UnitValue/);
    expect(dts).toMatch(/ChildParams[\s\S]*?\bactive\?:\s*boolean/);
  });

  it('each block only emits its own param defaults in its base CSS rule', () => {
    const { css } = compile(makeAst(), { filePath: 'test/Chain.ecss' });

    // Extract each rule block by pattern
    const findRuleBody = (name: string) => {
      const re = new RegExp(`\\.${name}-[a-zA-Z0-9_-]+\\s*\\{([^}]*)\\}`, 's');
      return css.match(re)?.[1] ?? '';
    };

    const grandBody = findRuleBody('Grand');
    const parentBody = findRuleBody('Parent');
    const childBody = findRuleBody('Child');

    // Grand: only --color
    expect(grandBody).toMatch(/--e-[a-zA-Z0-9_-]+-color/);
    expect(grandBody).not.toMatch(/--e-[a-zA-Z0-9_-]+-size/);
    expect(grandBody).not.toMatch(/--e-[a-zA-Z0-9_-]+-active/);

    // Parent: only --size
    expect(parentBody).not.toMatch(/--e-[a-zA-Z0-9_-]+-color/);
    expect(parentBody).toMatch(/--e-[a-zA-Z0-9_-]+-size/);
    expect(parentBody).not.toMatch(/--e-[a-zA-Z0-9_-]+-active/);

    // Child: only --active
    expect(childBody).not.toMatch(/--e-[a-zA-Z0-9_-]+-color/);
    expect(childBody).not.toMatch(/--e-[a-zA-Z0-9_-]+-size/);
    expect(childBody).toMatch(/--e-[a-zA-Z0-9_-]+-active/);
  });
});

// ─── Element merging ──────────────────────────────────────────────────────────

describe('inheritance — @element merging', () => {
  it('same-named @element in child reuses parent element class', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          body: [elementItem('Icon', [rawDecl('display', 'flex')])],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [elementItem('Icon', [rawDecl('color', 'red')])],
        }),
      ),
    ]);

    const { css, js } = compile(ast, { filePath: 'test/Btn.ecss' });

    // Both blocks' CSS should reference the same Icon class
    const iconHashMatches = [...css.matchAll(/\.Icon-([a-zA-Z0-9_-]+)/g)].map(
      (match) => match[1],
    );
    // All Icon class references should use the same hash
    const uniqueHashes = new Set(iconHashMatches);
    expect(uniqueHashes.size).toBe(1);

    // Both styles (from parent and child) should appear in CSS for that class
    expect(css).toContain('display: flex;');
    expect(css).toContain('color: red;');

    // JS: Child.Icon assignment should use the same hash as Base.Icon
    // Elements are emitted as single-line assignments after each block's createBlock({...})
    const baseIconHash = js.match(
      /Base\.Icon = createBlock\(\{ className: 'Icon-([a-zA-Z0-9_-]+)'/,
    )?.[1];
    const childIconHash = js.match(
      /Child\.Icon = createBlock\(\{ className: 'Icon-([a-zA-Z0-9_-]+)'/,
    )?.[1];
    expect(baseIconHash).toBeTruthy();
    expect(childIconHash).toBeTruthy();
    expect(childIconHash).toBe(baseIconHash);
  });

  it('new @element in child gets a different class from inherited elements', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          body: [elementItem('Icon', [rawDecl('display', 'flex')])],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [elementItem('Label', [rawDecl('font-size', '14px')])],
        }),
      ),
    ]);

    const { css, js } = compile(ast, { filePath: 'test/Btn.ecss' });

    // Both elements should exist in CSS
    expect(css).toMatch(/\.Icon-[a-zA-Z0-9_-]+\s*\{[\s\S]*?display: flex/);
    expect(css).toMatch(/\.Label-[a-zA-Z0-9_-]+[\s\S]*?font-size: 14px/);

    // Child should have both Icon (inherited) and Label (own) helpers in JS
    expect(js).toMatch(/Child\.Icon = createBlock\(/);
    expect(js).toMatch(/Child\.Label = createBlock\(/);

    // The Icon and Label classes should be different
    const iconHash = css.match(/\.Icon-([a-zA-Z0-9_-]+)/)?.[1];
    const labelHash = css.match(/\.Label-([a-zA-Z0-9_-]+)/)?.[1];
    expect(iconHash).toBeTruthy();
    expect(labelHash).toBeTruthy();
    expect(iconHash).not.toBe(labelHash);
  });

  it('child d.ts includes both inherited and own elements', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          body: [elementItem('Icon', [rawDecl('display', 'flex')])],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [elementItem('Label', [rawDecl('font-size', '14px')])],
        }),
      ),
    ]);

    const dts = generateDts(ast, { filePath: 'test/Btn.ecss' });
    // Child type should have both Icon and Label sub-element types
    expect(dts).toContain('interface ChildIconResult');
    expect(dts).toContain('interface ChildLabelResult');
  });
});

// ─── Inherited param used in child @if condition ──────────────────────────────

describe('inheritance — inherited param usable in child @if condition', () => {
  it('generates correct data-attr selector using parent hash', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Base',
          params: [
            param({
              name: '--active',
              type: 'boolean',
              default: litBool(false),
            }),
          ],
          body: [],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [
            ifChain(clause(varRef('--active'), [rawDecl('color', 'blue')])),
          ],
        }),
      ),
    ]);

    const { css, js } = compile(ast, { filePath: 'test/Btn.ecss' });

    // The condition selector should use the parent's hash (from --active attrName)
    expect(css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-active\]/);
    expect(css).toContain('color: blue;');

    // The data-attr name in child JS should match the one in Base's CSS
    const baseAttrMatch = css.match(/\[data-e-([a-zA-Z0-9_-]+-active)\]/);
    expect(baseAttrMatch).toBeTruthy();
    const attrName = baseAttrMatch![1];

    // Child's param descriptor should reference the same attr name
    const childStart = js.indexOf('const Child = createBlock({');
    const childEnd = js.indexOf('});', childStart) + 3;
    const childDescriptor = js.slice(childStart, childEnd);
    expect(childDescriptor).toContain(attrName);
  });

  it('child @if using parent enum param generates correct exhaustive selectors', () => {
    const ast = sheet([
      enumRule('Size', ['sm', 'md', 'lg']),
      blockRule(
        block({
          name: 'Base',
          params: [
            param({
              name: '--size',
              type: 'enum',
              enumName: 'Size',
              default: litString('md'),
            }),
          ],
          body: [],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [
            ifChain(
              clause(cmp('--size', '==', opLit(litString('sm'))), [
                rawDecl('padding', '4px'),
              ]),
              [
                clause(cmp('--size', '==', opLit(litString('md'))), [
                  rawDecl('padding', '8px'),
                ]),
              ],
              [rawDecl('padding', '16px')],
            ),
          ],
        }),
      ),
    ]);

    const { css } = compile(ast, { filePath: 'test/Btn.ecss' });
    expect(css).toContain('padding: 4px;');
    expect(css).toContain('padding: 8px;');
    expect(css).toContain('padding: 16px;');
    // Three enum values → three conditionals (all using parent-hashed attr)
    expect(css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-size="sm"\]/);
    expect(css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-size="md"\]/);
    expect(css).toMatch(/\[data-e-[a-zA-Z0-9_-]+-size="lg"\]/);
  });
});

// ─── Top-level @const is visible in child (cross-block) ──────────────────────

describe('inheritance — top-level @const visible in both parent and child', () => {
  it('child can use top-level @const in declarations', () => {
    const ast = sheet([
      constRule(
        constDecl({
          name: '--brand',
          type: 'string',
          value: litString('blue'),
        }),
      ),
      blockRule(
        block({
          name: 'Base',
          body: [],
        }),
      ),
      blockRule(
        block({
          name: 'Child',
          extends: 'Base',
          body: [decl('color', [tokVar('--brand')])],
        }),
      ),
    ]);

    const { css } = compile(ast, { filePath: 'test/Btn.ecss' });
    expect(css).toContain('color: "blue";');
  });
});
