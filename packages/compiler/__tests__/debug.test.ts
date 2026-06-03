import { SemanticError, compile } from '../src';
import { createBlock as _h } from '../src/runtime';
import {
  block,
  blockRule,
  clause,
  cmp,
  constDecl,
  constItem,
  debugArgLit,
  debugArgVar,
  debugItem,
  elementItem,
  ifChain,
  litBool,
  litNumber,
  litString,
  litUnit,
  opLit,
  param,
  rawDecl,
  sheet,
  varRef,
} from './ast-helpers';

const FILE = 'test/Debug.ecss';

describe('@debug — emitJs (debug off)', () => {
  it('strips every @debug statement when enableDebug is omitted', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--is-active',
              type: 'boolean',
              default: litBool(false),
            }),
          ],
          body: [
            debugItem([debugArgLit(litString('always'))]),
            ifChain(
              clause(varRef('--is-active'), [
                debugItem([debugArgLit(litString('on'))]),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE });
    expect(result.js).not.toContain('console.log');
    expect(result.js).not.toContain('new Function');
    expect(result.js).not.toMatch(/d:\s*new Function/);
  });
});

describe('@debug — emitJs (debug on)', () => {
  it('emits a per-block walker via new Function with sourceURL/sourceMappingURL', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [debugItem([debugArgLit(litString('hi'))])],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    expect(result.js).toContain("debug: new Function('values',");
    expect(result.js).toContain('console.log(\\"hi\\");');
    expect(result.js).toContain('//# sourceURL=test/Debug.ecss');
    expect(result.js).toContain(
      '//# sourceMappingURL=data:application/json;charset=utf-8;base64,',
    );
  });

  it('uses sourceUrl (when supplied) for the walker comments and source map', () => {
    // `filePath` keeps its absolute form so class-name hashing stays
    // stable across machines, but the walker should advertise the
    // project-relative `sourceUrl` so absolute developer paths never
    // leak into the published bundle. The leading `/` is what bundlers
    // (notably the Vite plugin) emit so the browser resolves the
    // source-map's `sources[0]` against the page origin instead of
    // the script URL — without it, DevTools doubles the path
    // (`src/src/Btn.ecss`) in the Sources panel.
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [debugItem([debugArgLit(litString('hi'))])],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: '/Users/alice/work/app/src/Btn.ecss',
      sourceUrl: '/src/Btn.ecss',
      enableDebug: true,
    });

    expect(result.js).toContain('//# sourceURL=/src/Btn.ecss');
    expect(result.js).not.toContain('/Users/alice/work/app/');
  });

  it('compensates for the new Function preamble lines; sourcesContent is null (browser fetches file)', () => {
    // Two debugs at known source lines so we can verify the source map
    // skips the first two generated lines (V8 wraps `new Function(p, body)`
    // with `function anonymous(p\n) {\n…`, putting body line 0 at evaluated
    // line 2). Without the prefix compensation, the first console.log
    // would inherit the second debug's mapping at runtime.
    //
    // `sourcesContent` is intentionally omitted (set to `[null]`) — the
    // browser resolves the `.ecss` source via `sources[0]` from Vite's
    // dev server rather than embedding the full file in every block's map.
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [
            debugItem([debugArgLit(litString('first'))]),
            debugItem([debugArgLit(litString('second'))]),
          ],
        }),
      ),
    ]);

    const sourceText =
      '@block Btn {\n  @debug "first";\n  @debug "second";\n}\n';
    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      source: sourceText,
    });

    const match = result.js.match(
      /sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)/,
    );
    expect(match).not.toBeNull();
    const decoded = JSON.parse(
      Buffer.from(match![1], 'base64').toString('utf-8'),
    ) as {
      sourcesContent: (string | null)[];
      mappings: string;
    };

    // sourcesContent must be [null] — no inline source, browser fetches it.
    expect(decoded.sourcesContent).toEqual([null]);
    // First two generated lines (the `new Function` preamble) must have
    // empty segments so DevTools does not attribute them to the body's
    // `@debug` positions.
    expect(decoded.mappings.startsWith(';;')).toBe(true);
  });

  it('translates @if (--var) into the same data-attr presence check the runtime uses', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--is-active',
              type: 'boolean',
              default: litBool(false),
            }),
            param({
              name: '--variant',
              type: 'string',
              default: litString('a'),
            }),
          ],
          body: [
            ifChain(
              clause(varRef('--is-active'), [
                debugItem([debugArgLit(litString('a'))]),
              ]),
            ),
            ifChain(
              clause(varRef('--variant'), [
                debugItem([debugArgLit(litString('v'))]),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    expect(result.js).toContain('values.isActive === true');
    expect(result.js).toContain(
      'values.variant !== null && values.variant !== undefined',
    );
  });

  it('emits values.<camel> for @debug args that reference a @param', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--variant',
              type: 'string',
              default: litString('a'),
            }),
          ],
          body: [debugItem([debugArgVar('--variant')])],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    expect(result.js).toContain('console.log(values.variant);');
  });

  it('inlines a @const reference as a literal (const-folding)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [
            constItem(
              constDecl({
                name: '--label',
                type: 'string',
                value: litString('hi'),
              }),
            ),
            debugItem([debugArgVar('--label')]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    expect(result.js).toContain('console.log(\\"hi\\");');
    expect(result.js).not.toContain('values.label');
  });

  it('drops @if branches that have no @debug after pruning', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--is-active',
              type: 'boolean',
              default: litBool(false),
            }),
          ],
          body: [
            ifChain(
              clause(varRef('--is-active'), [rawDecl('color', 'red')]),
              [],
              [debugItem([debugArgLit(litString('off'))])],
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    expect(result.js).toContain('debug: new Function');
    // The `if` branch has no @debug → drops out of the walker entirely;
    // only the `else` body survives, inlined unconditionally.
    expect(result.js).not.toContain('values.isActive');
    expect(result.js).toContain('console.log(\\"off\\");');
  });

  it('does not emit a `d` field for blocks with no reachable @debug', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Plain',
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    expect(result.js).not.toContain('debug: new Function');
  });

  it('translates literal == literal comparisons after const folding', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({ name: '--size', type: 'unit', default: litUnit(16, 'px') }),
          ],
          body: [
            ifChain(
              clause(cmp('--size', '==', opLit(litUnit(100, 'px'))), [
                debugItem([debugArgLit(litString('big'))]),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    // The walker source is JSON-encoded into the `new Function` call,
    // so the `"100px"` literal appears with escaped quotes inside it.
    expect(result.js).toContain('values.size === \\"100px\\"');
  });

  it('coalesces statically-true comparisons (folded by const-substitution)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [
            ifChain(
              clause(cmp(opLit(litNumber(1)), '==', opLit(litNumber(1))), [
                debugItem([debugArgLit(litString('always'))]),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    // The `if` keyword should not appear because the chain folds to an
    // unconditional debug statement.
    expect(result.js).toContain('console.log(\\"always\\");');
    expect(result.js).not.toMatch(/if \(true\)/);
  });
});

describe('@debug — virtual module (debugModuleId)', () => {
  const DEBUG_ID = '/src/Debug.ecss?ecss-debug';

  it('imports from debugModuleId and does not emit new Function', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [debugItem([debugArgLit(litString('hi'))])],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    // Main module imports from the virtual debug module
    expect(result.js).toContain(`import { __dbg_Btn } from '${DEBUG_ID}';`);
    // No eval/new Function in the main module
    expect(result.js).not.toContain('new Function');
    // Debug field references the imported name
    expect(result.js).toContain('debug: __dbg_Btn,');

    // Debug module imports ecssLog from the runtime and exports the function
    expect(result.debugModuleCode).not.toBeNull();
    expect(result.debugModuleCode).toContain(
      `import { ecssLog } from 'virtual:ecss/runtime';`,
    );
    expect(result.debugModuleCode).toContain(
      'export function __dbg_Btn(values) {',
    );
    // String arg wrapped in double quotes; call uses ecssLog
    expect(result.debugModuleCode).toContain(
      `console.log(...ecssLog('Btn', null, '"hi"'));`,
    );
    expect(result.debugModuleCode).toContain(
      '//# sourceMappingURL=data:application/json;charset=utf-8;base64,',
    );
  });

  it('source map in debug module has no new Function preamble (starts directly at body)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [
            debugItem([debugArgLit(litString('first'))]),
            debugItem([debugArgLit(litString('second'))]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    const code = result.debugModuleCode!;
    const match = code.match(
      /sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)/,
    );
    expect(match).not.toBeNull();
    const decoded = JSON.parse(
      Buffer.from(match![1], 'base64').toString('utf-8'),
    ) as { sourcesContent: (string | null)[]; mappings: string };

    // sourcesContent is null — browser fetches via sources[0]
    expect(decoded.sourcesContent).toEqual([null]);
    // The module starts with 1 import line (null) + 1 export function header
    // (null) = 2 null lines before the first console.log mapping → ';;'.
    // Unlike new Function which also needs ';;' but for V8 preamble reasons,
    // here the 2 nulls are for the import and function scaffold.
    expect(decoded.mappings.startsWith(';;')).toBe(true);
  });

  it('debugModuleCode is null when enableDebug is false', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [debugItem([debugArgLit(litString('hi'))])],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: false,
      debugModuleId: DEBUG_ID,
    });

    expect(result.debugModuleCode).toBeNull();
  });

  it('debugModuleCode is null when no blocks have @debug', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Plain',
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    expect(result.debugModuleCode).toBeNull();
    expect(result.js).not.toContain('ecss-debug');
  });

  it('exports one function per block, skipping blocks without @debug', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'WithDebug',
          body: [debugItem([debugArgLit(litString('a'))])],
        }),
      ),
      blockRule(
        block({
          name: 'NoDebug',
          body: [rawDecl('color', 'red')],
        }),
      ),
      blockRule(
        block({
          name: 'AlsoDebug',
          body: [debugItem([debugArgLit(litString('b'))])],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    expect(result.js).toContain('__dbg_WithDebug');
    expect(result.js).toContain('__dbg_AlsoDebug');
    expect(result.js).not.toContain('__dbg_NoDebug');

    expect(result.debugModuleCode).toContain(
      'export function __dbg_WithDebug(values)',
    );
    expect(result.debugModuleCode).toContain(
      'export function __dbg_AlsoDebug(values)',
    );
    expect(result.debugModuleCode).not.toContain('__dbg_NoDebug');
  });

  it('debugModuleCode is null when debugModuleId is not set (fallback to new Function)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [debugItem([debugArgLit(litString('hi'))])],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });
    // No debugModuleId → uses new Function → debugModuleCode is null
    expect(result.debugModuleCode).toBeNull();
    expect(result.js).toContain("debug: new Function('values',");
  });
});

describe('@debug — semantic errors', () => {
  it('rejects a @debug var reference that does not resolve to a @param or @const', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          body: [debugItem([debugArgVar('--missing')])],
        }),
      ),
    ]);

    expect(() => compile(ast, { filePath: FILE, enableDebug: true })).toThrow(
      SemanticError,
    );
  });
});

describe('@debug inside @element — virtual module', () => {
  const DEBUG_ID = 'virtual:ecss/debug/test';

  it('generates __dbg_Block__Element function in debug module', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [
            elementItem('Header', [
              debugItem([debugArgLit(litString('header mounted'))]),
            ]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    expect(result.debugModuleCode).not.toBeNull();
    expect(result.debugModuleCode).toContain(
      'export function __dbg_Card__Header(values)',
    );
    expect(result.debugModuleCode).toContain(
      `console.log(...ecssLog('Card', 'Header', '"header mounted"'));`,
    );
  });

  it('wires debug field into element _h({}) descriptor', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [
            elementItem('Header', [
              debugItem([debugArgLit(litString('header'))]),
            ]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    // Import in main module includes element debug name
    expect(result.js).toContain('__dbg_Card__Header');
    // Element descriptor has debug field
    expect(result.js).toContain('debug: __dbg_Card__Header');
    // No eval in main module
    expect(result.js).not.toContain('new Function');
  });

  it('block without @debug but element with @debug: only element function emitted', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [
            rawDecl('color', 'red'),
            elementItem('Body', [debugItem([debugArgLit(litString('body'))])]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    expect(result.debugModuleCode).not.toBeNull();
    // No block-level debug function
    expect(result.debugModuleCode).not.toContain(
      'export function __dbg_Card(values)',
    );
    // Element debug function is present
    expect(result.debugModuleCode).toContain(
      'export function __dbg_Card__Body(values)',
    );
    // Block descriptor has no debug field
    expect(result.js).not.toContain('debug: __dbg_Card,');
    // Element descriptor has debug field
    expect(result.js).toContain('debug: __dbg_Card__Body');
  });

  it('element without @debug gets no debug field in descriptor', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [
            debugItem([debugArgLit(litString('block debug'))]),
            elementItem('Icon', [rawDecl('color', 'blue')]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    // Block debug emitted
    expect(result.js).toContain('debug: __dbg_Card,');
    // Element has no debug field
    expect(result.js).not.toContain('__dbg_Card__Icon');
    expect(result.js).toContain("Card.Icon = createBlock({ className: 'Icon-");
    expect(result.js).not.toContain('debug: __dbg_Card__Icon');
  });

  it('multiple @element declarations with same name merge their @debug bodies', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [
            elementItem('Title', [
              debugItem([debugArgLit(litString('first'))]),
            ]),
            elementItem('Title', [
              debugItem([debugArgLit(litString('second'))]),
            ]),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    const code = result.debugModuleCode!;
    // Only one function exported for Title (not two)
    const matches = [...code.matchAll(/export function __dbg_Card__Title/g)];
    expect(matches).toHaveLength(1);
    // Both @debug lines are inside that function
    expect(code).toContain('"first"');
    expect(code).toContain('"second"');
  });

  it('debugModuleCode is null when elements have no @debug', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          body: [elementItem('Icon', [rawDecl('color', 'blue')])],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      enableDebug: true,
      debugModuleId: DEBUG_ID,
    });

    expect(result.debugModuleCode).toBeNull();
  });
});

describe('@debug — runtime smoke (mocked console)', () => {
  it('runs the walker and gates output by param values', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--is-active',
              type: 'boolean',
              default: litBool(false),
            }),
          ],
          body: [
            debugItem([
              debugArgLit(litString('mounted')),
              debugArgVar('--is-active'),
            ]),
            ifChain(
              clause(varRef('--is-active'), [
                debugItem([debugArgLit(litString('active!'))]),
              ]),
            ),
          ],
        }),
      ),
    ]);

    const result = compile(ast, { filePath: FILE, enableDebug: true });

    // Eval the generated JS module after replacing the runtime import with
    // a closure-captured `_h`. We strip the `import` line and the `export
    // default` (since `Function`-eval'd code can't carry top-level imports).
    const body = result.js
      .replace(
        /^import \{ createBlock(?:WithValidation as createBlock)? \} from .*?;\n/,
        '',
      )
      .replace(/^export const blocks.*$/gm, '');

    const blockHelper = new Function('createBlock', `${body}\nreturn Btn;`)(_h);

    const calls: unknown[][] = [];
    const originalLog = console.log;
    console.log = (...args: unknown[]) => {
      calls.push(args);
    };
    try {
      blockHelper({ isActive: true });
      blockHelper({ isActive: false });
    } finally {
      console.log = originalLog;
    }

    // First call: both unconditional and conditional debug fire.
    expect(calls).toContainEqual(['mounted', true]);
    expect(calls).toContainEqual(['active!']);
    // Second call: only the unconditional debug fires.
    expect(calls).toContainEqual(['mounted', false]);
    // No spurious "active!" log when the branch did not match.
    expect(calls.filter((c) => c[0] === 'active!').length).toBe(1);
  });
});
