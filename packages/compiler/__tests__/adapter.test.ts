import { compile } from '../src';
import type { EcssAdapter, AdapterInput, AdapterOutput } from '../src';
import {
  block,
  blockRule,
  enumRule,
  litString,
  param,
  rawDecl,
  sheet,
} from './ast-helpers';

function makeSimpleAst() {
  return sheet([
    enumRule('Theme', ['light', 'dark']),
    blockRule(
      block({
        name: 'Button',
        params: [
          param({
            name: '--theme',
            type: 'enum',
            enumName: 'Theme',
            default: litString('light'),
          }),
        ],
        body: [rawDecl('color', 'red')],
      }),
    ),
  ]);
}

function stubAdapter(
  id = 'test',
  output?: Partial<AdapterOutput>,
): EcssAdapter {
  return {
    id,
    generate(_input: AdapterInput): AdapterOutput {
      return {
        imports: output?.imports ?? ["import { foo } from 'bar';"],
        body: output?.body ?? 'export const EButton = foo;',
        dts: {
          imports: output?.dts?.imports ?? ["import type { Foo } from 'bar';"],
          body: output?.dts?.body ?? 'export declare const EButton: Foo;',
        },
      };
    },
  };
}

describe('transform — adapter pipeline', () => {
  const ast = makeSimpleAst();

  it('appends adapter JS body after export const blocks', () => {
    const adapter = stubAdapter('test');
    const { js } = compile(ast, {
      filePath: 'test/Button.ecss',
      adapters: [adapter],
      activeAdapter: 'test',
    });
    expect(js).toContain('export const blocks');
    expect(js).toContain('export const EButton = foo;');
    expect(js).toContain("import { foo } from 'bar';");
    const blocksIdx = js.indexOf('export const blocks');
    const bodyIdx = js.indexOf('export const EButton = foo;');
    expect(bodyIdx).toBeGreaterThan(blocksIdx);
  });

  it('deduplicates adapter imports with existing imports', () => {
    const adapter = stubAdapter('test', {
      imports: ["import { _h } from 'virtual:ecss/runtime';"],
      body: '',
    });
    const { js } = compile(ast, {
      filePath: 'test/Button.ecss',
      adapters: [adapter],
      activeAdapter: 'test',
    });
    // Semantic dedupe: the adapter's `_h` and the base `createBlock` share
    // the same `virtual:ecss/runtime` source, so they collapse into one
    // import statement that lists both specifiers.
    const fromRuntime = [
      ...js.matchAll(/^import \{[^}]*\} from 'virtual:ecss\/runtime';/gm),
    ];
    expect(fromRuntime.length).toBe(1);
    expect(fromRuntime[0][0]).toContain('_h');
    expect(fromRuntime[0][0]).toContain('createBlock');
  });

  it('does not include adapter body when no active adapter', () => {
    const adapter = stubAdapter('test');
    const { js } = compile(ast, {
      filePath: 'test/Button.ecss',
      adapters: [adapter],
    });
    expect(js).not.toContain('export const EButton');
  });

  it('throws when activeAdapter id is not found', () => {
    expect(() =>
      compile(ast, {
        filePath: 'test/Button.ecss',
        adapters: [stubAdapter('react')],
        activeAdapter: 'vue',
      }),
    ).toThrow(/Unknown adapter 'vue'/);
  });

  it('throws when activeAdapter is set but adapters is empty', () => {
    expect(() =>
      compile(ast, {
        filePath: 'test/Button.ecss',
        adapters: [],
        activeAdapter: 'react',
      }),
    ).toThrow(/No adapters are registered/);
  });

  it('uses defaultAdapter when activeAdapter is not set', () => {
    const adapter = stubAdapter('test');
    const { js } = compile(ast, {
      filePath: 'test/Button.ecss',
      adapters: [adapter],
      defaultAdapter: 'test',
    });
    expect(js).toContain('export const EButton = foo;');
  });

  it('passes correct AdapterInput to generate()', () => {
    let capturedInput: AdapterInput | null = null;
    const adapter: EcssAdapter = {
      id: 'spy',
      generate(input) {
        capturedInput = input;
        return { imports: [], body: '', dts: { body: '' } };
      },
    };
    compile(ast, {
      filePath: 'test/Button.ecss',
      adapters: [adapter],
      activeAdapter: 'spy',
    });
    expect(capturedInput).not.toBeNull();
    expect(capturedInput!.blocks).toHaveLength(1);
    expect(capturedInput!.blocks[0].name).toBe('Button');
    expect(capturedInput!.blocks[0].params).toHaveLength(1);
    expect(capturedInput!.blocks[0].params[0].camelName).toBe('theme');
    expect(capturedInput!.enums).toHaveProperty('Theme');
    expect(capturedInput!.filePath).toBe('test/Button.ecss');
  });

  it('merges adapter DTS with base DTS', () => {
    const adapter = stubAdapter('test');
    const { dts } = compile(ast, {
      filePath: 'test/Button.ecss',
      adapters: [adapter],
      activeAdapter: 'test',
    });
    expect(dts).toContain('interface ButtonResult extends _EcssResult {}');
    expect(dts).toContain('export declare const EButton: Foo;');
  });
});
