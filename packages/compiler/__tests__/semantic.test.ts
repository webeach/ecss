import { analyze, SemanticError } from '../src/semantic';
import {
  block,
  blockRule,
  clause,
  cmp,
  constDecl,
  constItem,
  constRule,
  decl,
  enumRule,
  ifChain,
  litBool,
  litNumber,
  litString,
  nested,
  opLit,
  opVar,
  param,
  rawDecl,
  sheet,
  tokVar,
  varRef,
} from './ast-helpers';

describe('analyze — enum / block validation', () => {
  it('accepts a valid stylesheet', () => {
    const ast = sheet([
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
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects non-PascalCase @enum name', () => {
    const ast = sheet([enumRule('theme', ['a', 'b'])]);
    expect(() => analyze(ast)).toThrow(/PascalCase/);
  });

  it('rejects non-PascalCase @block name', () => {
    const ast = sheet([blockRule(block({ name: 'button' }))]);
    expect(() => analyze(ast)).toThrow(/PascalCase/);
  });

  it('rejects duplicate @enum names', () => {
    const ast = sheet([enumRule('Theme', ['a']), enumRule('Theme', ['b'])]);
    expect(() => analyze(ast)).toThrow(/Duplicate @enum/);
  });

  it('rejects duplicate @block names', () => {
    const ast = sheet([
      blockRule(block({ name: 'Button' })),
      blockRule(block({ name: 'Button' })),
    ]);
    expect(() => analyze(ast)).toThrow(/Duplicate @block/);
  });
});

describe('analyze — @param validation', () => {
  it('rejects duplicate @param within a block', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
            param({ name: '--x', type: 'string', default: litString('b') }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Duplicate @param/);
  });

  it('rejects param with enum type referencing unknown enum', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--theme', type: 'enum', enumName: 'Missing' }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/unknown @enum/);
  });

  it('rejects param default whose type mismatches the annotation', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({ name: '--n', type: 'number', default: litString('oops') }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('rejects enum default not in enum values', () => {
    const ast = sheet([
      enumRule('Theme', ['light', 'dark']),
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--t',
              type: 'enum',
              enumName: 'Theme',
              default: litString('green'),
            }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/is not a member of enum/);
  });

  it('rejects required param that has a default value', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--label',
              type: 'string',
              default: litString('Click'),
              optional: false,
            }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/required but has a default value/);
    expect(() => analyze(ast)).toThrow(/optional/);
  });

  it('accepts optional param with a default value', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Btn',
          params: [
            param({
              name: '--label',
              type: 'string',
              default: litString('Click'),
            }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });
});

describe('analyze — @const validation', () => {
  it('rejects duplicate top-level @const', () => {
    const ast = sheet([
      constRule(
        constDecl({ name: '--brand', type: 'string', value: litString('a') }),
      ),
      constRule(
        constDecl({ name: '--brand', type: 'string', value: litString('b') }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Duplicate @const/);
  });

  it('rejects block-local @const shadowing a @param', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Chip',
          params: [
            param({
              name: '--color',
              type: 'string',
              default: litString('red'),
            }),
          ],
          body: [
            constItem(
              constDecl({
                name: '--color',
                type: 'string',
                value: litString('blue'),
              }),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/shadows @param/);
  });

  it('rejects @const type mismatch', () => {
    const ast = sheet([
      constRule(
        constDecl({ name: '--n', type: 'number', value: litString('x') }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(
      /is string but type annotation is number/,
    );
  });
});

describe('analyze — variable references', () => {
  it('rejects unknown var in declaration', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Chip',
          body: [decl('color', [tokVar('--missing')])],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Unknown ECSS variable/);
  });

  it('rejects unknown var in @if condition', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Chip',
          body: [ifChain(clause(varRef('--missing'), []))],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Unknown variable/);
  });

  it('accepts a bare @if condition that references a @const (folded to static)', () => {
    const ast = sheet([
      constRule(
        constDecl({ name: '--brand', type: 'boolean', value: litBool(true) }),
      ),
      blockRule(
        block({
          name: 'Chip',
          body: [ifChain(clause(varRef('--brand'), []))],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects type mismatch in @if comparison literal', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Chip',
          params: [
            param({ name: '--n', type: 'number', default: litNumber(1) }),
          ],
          body: [ifChain(clause(cmp('--n', '==', opLit(litString('x'))), []))],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('allows param == param when types match', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({ name: '--a', type: 'string', default: litString('x') }),
            param({ name: '--b', type: 'string', default: litString('y') }),
          ],
          body: [
            ifChain(
              clause(cmp('--a', '==', opVar('--b')), [rawDecl('color', 'red')]),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects param == param when types differ', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({ name: '--a', type: 'string', default: litString('x') }),
            param({ name: '--b', type: 'number', default: litNumber(1) }),
          ],
          body: [ifChain(clause(cmp('--a', '==', opVar('--b')), []))],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('accepts @const on the left of an @if comparison (type checks become user-responsibility)', () => {
    // const-substitution will swap operands so the param ends up on the left.
    const ast = sheet([
      constRule(
        constDecl({ name: '--brand', type: 'string', value: litString('x') }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          params: [
            param({ name: '--name', type: 'string', default: litString('a') }),
          ],
          body: [
            ifChain(
              clause(cmp('--brand', '==', opVar('--name')), [
                rawDecl('color', 'red'),
              ]),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('accepts @const == @const (folded statically downstream)', () => {
    const ast = sheet([
      constRule(
        constDecl({
          name: '--a',
          type: 'unit',
          value: { kind: 'unit', number: 100, unitSuffix: 'px' },
        }),
      ),
      constRule(
        constDecl({
          name: '--b',
          type: 'unit',
          value: { kind: 'unit', number: 200, unitSuffix: 'px' },
        }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause(cmp('--a', '==', opVar('--b')), [rawDecl('color', 'red')]),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects @const compared to a literal of the wrong kind', () => {
    // `@const --value unit: 10px;` followed by `@if (--value == 10)` must be
    // a type error — `10` is a number literal, not a unit.
    const ast = sheet([
      constRule(
        constDecl({
          name: '--value',
          type: 'unit',
          value: { kind: 'unit', number: 10, unitSuffix: 'px' },
        }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(clause(cmp('--value', '==', opLit(litNumber(10))), [])),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('rejects literal == @const with mismatched types (literal on the left)', () => {
    const ast = sheet([
      constRule(
        constDecl({
          name: '--value',
          type: 'unit',
          value: { kind: 'unit', number: 10, unitSuffix: 'px' },
        }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause(cmp(opLit(litNumber(10)), '==', opVar('--value')), []),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('rejects literal == literal with mismatched types', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause(
                cmp(opLit(litNumber(10)), '==', opLit(litString('x'))),
                [],
              ),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('rejects @const-enum compared to a value not in the enum', () => {
    const ast = sheet([
      enumRule('Variant', ['one', 'two']),
      constRule(
        constDecl({
          name: '--v',
          type: 'enum',
          enumName: 'Variant',
          value: litString('one'),
        }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(clause(cmp('--v', '==', opLit(litString('three'))), [])),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/not a member of enum Variant/);
  });

  it('accepts @const == @const when types match', () => {
    const ast = sheet([
      constRule(
        constDecl({
          name: '--a',
          type: 'unit',
          value: { kind: 'unit', number: 100, unitSuffix: 'px' },
        }),
      ),
      constRule(
        constDecl({
          name: '--b',
          type: 'unit',
          value: { kind: 'unit', number: 200, unitSuffix: 'px' },
        }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [
            ifChain(
              clause(cmp('--a', '==', opVar('--b')), [rawDecl('color', 'red')]),
            ),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects @const == @const with mismatched types', () => {
    const ast = sheet([
      constRule(
        constDecl({
          name: '--a',
          type: 'unit',
          value: { kind: 'unit', number: 100, unitSuffix: 'px' },
        }),
      ),
      constRule(
        constDecl({ name: '--b', type: 'number', value: litNumber(100) }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [ifChain(clause(cmp('--a', '==', opVar('--b')), []))],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Type mismatch/);
  });

  it('still rejects @const compared to an unknown var', () => {
    const ast = sheet([
      constRule(
        constDecl({ name: '--a', type: 'string', value: litString('x') }),
      ),
      blockRule(
        block({
          name: 'Cmp',
          body: [ifChain(clause(cmp('--a', '==', opVar('--missing')), []))],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Unknown variable/);
  });
});

describe('analyze — scoping', () => {
  it('accepts @const in nested qualified rule scope', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Chip',
          body: [
            nested('& .child', [
              constItem(
                constDecl({
                  name: '--local',
                  type: 'string',
                  value: litString('red'),
                }),
              ),
              decl('color', [tokVar('--local')]),
            ]),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects duplicate @const in the same nested scope', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Chip',
          body: [
            nested('& .child', [
              constItem(
                constDecl({
                  name: '--x',
                  type: 'string',
                  value: litString('a'),
                }),
              ),
              constItem(
                constDecl({
                  name: '--x',
                  type: 'string',
                  value: litString('b'),
                }),
              ),
            ]),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/Duplicate @const/);
  });
});

describe('SemanticError', () => {
  it('is an Error subclass with a recognizable name', () => {
    try {
      analyze(sheet([blockRule(block({ name: 'x' }))]));
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(SemanticError);
      expect((err as SemanticError).name).toBe('SemanticError');
    }
  });
});

describe('analyze — @enum extends', () => {
  it('accepts simple @enum extends and merges values', () => {
    const ast = sheet([
      enumRule('A', ['one', 'two']),
      enumRule('B', ['three', 'four'], 'A'),
    ]);
    const result = analyze(ast);
    expect(result.enumValues['A']).toEqual(['one', 'two']);
    expect(result.enumValues['B']).toEqual(['one', 'two', 'three', 'four']);
  });

  it('deduplicates values from parent present in child', () => {
    const ast = sheet([
      enumRule('A', ['one', 'two']),
      enumRule('B', ['two', 'three'], 'A'),
    ]);
    const result = analyze(ast);
    expect(result.enumValues['B']).toEqual(['one', 'two', 'three']);
  });

  it('merges transitively across multiple levels', () => {
    const ast = sheet([
      enumRule('A', ['one', 'two']),
      enumRule('B', ['three'], 'A'),
      enumRule('C', ['four'], 'B'),
    ]);
    const result = analyze(ast);
    expect(result.enumValues['C']).toEqual(['one', 'two', 'three', 'four']);
  });

  it('rejects @enum extending an unknown @enum', () => {
    const ast = sheet([enumRule('B', ['x'], 'Missing')]);
    expect(() => analyze(ast)).toThrow(
      /@enum 'B' extends unknown @enum 'Missing'/,
    );
  });

  it('rejects cyclic @enum inheritance', () => {
    const ast = sheet([enumRule('A', ['x'], 'B'), enumRule('B', ['y'], 'A')]);
    expect(() => analyze(ast)).toThrow(/Cyclic @enum inheritance/);
  });

  it('accepts @param with an enum type that has extends', () => {
    const ast = sheet([
      enumRule('A', ['light', 'dark']),
      enumRule('B', ['contrast'], 'A'),
      blockRule(
        block({
          name: 'Card',
          params: [
            param({
              name: '--theme',
              type: 'enum',
              enumName: 'B',
              default: litString('light'),
            }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).not.toThrow();
  });

  it('rejects @param default not in merged enum values', () => {
    const ast = sheet([
      enumRule('A', ['one', 'two']),
      enumRule('B', ['three'], 'A'),
      blockRule(
        block({
          name: 'Card',
          params: [
            param({
              name: '--x',
              type: 'enum',
              enumName: 'B',
              default: litString('missing'),
            }),
          ],
        }),
      ),
    ]);
    expect(() => analyze(ast)).toThrow(/not a member of enum/);
  });
});
