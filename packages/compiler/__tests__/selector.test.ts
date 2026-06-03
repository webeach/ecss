import type { ConditionExpression, ResolvedBlock } from '../src';
import {
  buildSelector,
  conditionToSelector,
  registerSynthetic,
} from '../src/selector';
import { SPAN } from './ast-helpers';

const HASH = 'abc123';

function makeBlock(over: Partial<ResolvedBlock> = {}): ResolvedBlock {
  return {
    name: 'Test',
    className: `Test-${HASH}`,
    hash: HASH,
    span: SPAN,
    params: [
      {
        originalName: '--a',
        cssVarName: `--e-${HASH}-a`,
        camelName: 'a',
        span: SPAN,
        type: 'enum',
        enumName: 'X',
        enumValues: ['x', 'y'],
        optional: false,
        defaultValue: null,
        attrName: `data-e-${HASH}-a`,
        ownerHash: HASH,
      },
      {
        originalName: '--b',
        cssVarName: `--e-${HASH}-b`,
        camelName: 'b',
        span: SPAN,
        type: 'enum',
        enumName: 'X',
        enumValues: ['x', 'y'],
        optional: false,
        defaultValue: null,
        attrName: `data-e-${HASH}-b`,
        ownerHash: HASH,
      },
    ],
    synthetics: [],
    body: [],
    elements: [],
    inheritedClassNames: [],
    ownParamNames: new Set(),
    inheritedElementNames: new Set(),
    ...over,
  };
}

describe('conditionToSelector', () => {
  it('bare boolean var', () => {
    const expr: ConditionExpression = { kind: 'var', var: '--disabled' };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      '[data-e-abc123-disabled]',
    );
  });

  it('not(var) → :not()', () => {
    const expr: ConditionExpression = {
      kind: 'not',
      expr: { kind: 'var', var: '--disabled' },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      ':not([data-e-abc123-disabled])',
    );
  });

  it('comparison == string literal', () => {
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--theme' },
      op: '==',
      right: { kind: 'literal', value: { kind: 'string', string: 'dark' } },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      '[data-e-abc123-theme="dark"]',
    );
  });

  it('comparison == number literal', () => {
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--n' },
      op: '==',
      right: { kind: 'literal', value: { kind: 'number', number: 5 } },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      '[data-e-abc123-n="5"]',
    );
  });

  it('comparison == unit literal', () => {
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--w' },
      op: '==',
      right: {
        kind: 'literal',
        value: { kind: 'unit', number: 10, unitSuffix: 'px' },
      },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      '[data-e-abc123-w="10px"]',
    );
  });

  it('boolean == true → presence selector', () => {
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--active' },
      op: '==',
      right: { kind: 'literal', value: { kind: 'boolean', boolean: true } },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      '[data-e-abc123-active]',
    );
  });

  it('boolean == false → absence selector', () => {
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--active' },
      op: '==',
      right: { kind: 'literal', value: { kind: 'boolean', boolean: false } },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      ':not([data-e-abc123-active])',
    );
  });

  it('!= string literal → :not()', () => {
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--size' },
      op: '!=',
      right: { kind: 'literal', value: { kind: 'string', string: 'sm' } },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      ':not([data-e-abc123-size="sm"])',
    );
  });

  it('AND → compound selector', () => {
    const expr: ConditionExpression = {
      kind: 'and',
      left: { kind: 'var', var: '--expanded' },
      right: {
        kind: 'comparison',
        left: { kind: 'var', var: '--theme' },
        op: '==',
        right: { kind: 'literal', value: { kind: 'string', string: 'dark' } },
      },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      '[data-e-abc123-expanded][data-e-abc123-theme="dark"]',
    );
  });

  it('OR → :is()', () => {
    const expr: ConditionExpression = {
      kind: 'or',
      left: { kind: 'var', var: '--expanded' },
      right: { kind: 'var', var: '--pinned' },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      ':is([data-e-abc123-expanded], [data-e-abc123-pinned])',
    );
  });

  it('flattens nested OR', () => {
    const expr: ConditionExpression = {
      kind: 'or',
      left: { kind: 'var', var: '--a' },
      right: {
        kind: 'or',
        left: { kind: 'var', var: '--b' },
        right: { kind: 'var', var: '--c' },
      },
    };
    expect(conditionToSelector(expr, makeBlock())).toBe(
      ':is([data-e-abc123-a], [data-e-abc123-b], [data-e-abc123-c])',
    );
  });

  it('param == param registers a synthetic data attribute', () => {
    const block = makeBlock();
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--a' },
      op: '==',
      right: { kind: 'var', var: '--b' },
    };
    registerSynthetic(block, '--a', '==', '--b');
    const sel = conditionToSelector(expr, block);
    expect(sel).toBe('[data-e-abc123-c0]');
    expect(block.synthetics).toHaveLength(1);
    expect(block.synthetics[0]).toMatchObject({
      id: 'c0',
      attrName: 'data-e-abc123-c0',
      leftCamel: 'a',
      op: '==',
      rightCamel: 'b',
    });
  });

  it('reuses the same synthetic id for repeated comparisons', () => {
    const block = makeBlock();
    const expr: ConditionExpression = {
      kind: 'comparison',
      left: { kind: 'var', var: '--a' },
      op: '==',
      right: { kind: 'var', var: '--b' },
    };
    registerSynthetic(block, '--a', '==', '--b');
    registerSynthetic(block, '--a', '==', '--b');
    conditionToSelector(expr, block);
    conditionToSelector(expr, block);
    expect(block.synthetics).toHaveLength(1);
  });
});

describe('buildSelector', () => {
  it('replaces & with base + conditions', () => {
    const result = buildSelector('&', 'Button-x7k', '[data-e-x7k-disabled]');
    expect(result).toBe('.Button-x7k[data-e-x7k-disabled]');
  });

  it('replaces & in complex selector', () => {
    const result = buildSelector(
      '&:hover .child',
      'Panel-abc',
      '[data-e-abc-active]',
    );
    expect(result).toBe('.Panel-abc[data-e-abc-active]:hover .child');
  });

  it('prepends when no & present', () => {
    const result = buildSelector('span', 'Button-x7k', '');
    expect(result).toBe('.Button-x7k span');
  });

  it('handles empty condition', () => {
    const result = buildSelector('&', 'Card-abc', '');
    expect(result).toBe('.Card-abc');
  });

  it('replaces multiple & occurrences', () => {
    const result = buildSelector('& + &', 'Foo-abc', '[data-e-abc-x]');
    expect(result).toBe('.Foo-abc[data-e-abc-x] + .Foo-abc[data-e-abc-x]');
  });
});
