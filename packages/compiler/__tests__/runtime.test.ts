import { vi, beforeEach, afterEach } from 'vitest';

import { createBlock } from '../src/runtime';
import type { BlockDescriptor } from '../src/runtime';

function descriptor(over: Partial<BlockDescriptor>): BlockDescriptor {
  return {
    className: 'Test-abc',
    params: [],
    synths: [],
    ...over,
  };
}

describe('_h (no params)', () => {
  it('returns normalised BlockResult with class, cssVariables, dataAttributes', () => {
    const Card = createBlock(descriptor({ className: 'Card-abc' }));
    expect(Card()).toEqual({
      class: 'Card-abc',
      cssVariables: {},
      dataAttributes: {},
    });
  });

  it('preserves space-separated class for inherited blocks', () => {
    const Child = createBlock(
      descriptor({ className: 'Parent-abc Child-def' }),
    );
    expect(Child().class).toBe('Parent-abc Child-def');
  });
});

describe('_h (boolean param)', () => {
  it('emits cssVariables + dataAttributes when set to true', () => {
    const Foo = createBlock(
      descriptor({
        className: 'Foo-abc',
        params: [
          [
            'data-e-abc-is-active',
            'isActive',
            '--is-active',
            false,
            false,
            'boolean',
          ],
        ],
      }),
    );

    expect(Foo({ isActive: true })).toEqual({
      class: 'Foo-abc',
      cssVariables: { '--is-active': 'true' },
      dataAttributes: { 'data-e-abc-is-active': 'true' },
    });
  });

  it('emits cssVariables only (no dataAttributes) when set to false', () => {
    const Foo = createBlock(
      descriptor({
        className: 'Foo-abc',
        params: [
          [
            'data-e-abc-is-active',
            'isActive',
            '--is-active',
            false,
            false,
            'boolean',
          ],
        ],
      }),
    );

    expect(Foo({ isActive: false })).toEqual({
      class: 'Foo-abc',
      cssVariables: { '--is-active': 'false' },
      dataAttributes: {},
    });
  });

  it('skips cssVariables and dataAttributes when null (optional)', () => {
    const Foo = createBlock(
      descriptor({
        className: 'Foo-abc',
        params: [
          [
            'data-e-abc-is-active',
            'isActive',
            '--is-active',
            null,
            true,
            'boolean',
          ],
        ],
      }),
    );

    expect(Foo({ isActive: null })).toEqual({
      class: 'Foo-abc',
      cssVariables: {},
      dataAttributes: {},
    });
  });
});

describe('_h (enum / string / number / unit params)', () => {
  it('handles enum param', () => {
    const Btn = createBlock(
      descriptor({
        className: 'Btn-abc',
        params: [
          ['data-e-abc-theme', 'theme', '--theme', 'light', false, 'enum'],
        ],
      }),
    );

    expect(Btn({ theme: 'dark' })).toEqual({
      class: 'Btn-abc',
      cssVariables: { '--theme': '"dark"' },
      dataAttributes: { 'data-e-abc-theme': 'dark' },
    });
  });

  it('handles string param without conditions (no data attribute)', () => {
    const Title = createBlock(
      descriptor({
        className: 'Title-abc',
        params: [[null, 'font', '--font', 'Arial', false, 'string']],
      }),
    );

    expect(Title({ font: 'Helvetica' })).toEqual({
      class: 'Title-abc',
      cssVariables: { '--font': '"Helvetica"' },
      dataAttributes: {},
    });
  });

  it('handles number param', () => {
    const Box = createBlock(
      descriptor({
        className: 'Box-abc',
        params: [[null, 'z', '--z', 0, false, 'number']],
      }),
    );

    expect(Box({ z: 10 })).toEqual({
      class: 'Box-abc',
      cssVariables: { '--z': '10' },
      dataAttributes: {},
    });
  });

  it('handles unit param', () => {
    const Box = createBlock(
      descriptor({
        className: 'Box-abc',
        params: [[null, 'size', '--size', '16px', false, 'unit']],
      }),
    );

    expect(Box({ size: '24px' })).toEqual({
      class: 'Box-abc',
      cssVariables: { '--size': '24px' },
      dataAttributes: {},
    });
  });

  it('applies defaults when args omitted', () => {
    const Btn = createBlock(
      descriptor({
        className: 'Btn-abc',
        params: [
          ['data-e-abc-theme', 'theme', '--theme', 'light', false, 'enum'],
          [null, 'size', '--size', '16px', false, 'unit'],
        ],
      }),
    );

    expect(Btn()).toEqual({
      class: 'Btn-abc',
      cssVariables: { '--theme': '"light"', '--size': '16px' },
      dataAttributes: { 'data-e-abc-theme': 'light' },
    });
  });
});

describe('_h (synthetic conditions)', () => {
  it('sets the synthetic attribute when params are equal', () => {
    const Cmp = createBlock(
      descriptor({
        className: 'Cmp-abc',
        params: [
          [null, 'a', '--a', 'x', false, 'enum'],
          [null, 'boolean', '--b', 'x', false, 'enum'],
        ],
        synths: [['data-e-abc-c0', 'a', '==', 'boolean']],
      }),
    );

    expect(Cmp()).toEqual({
      class: 'Cmp-abc',
      cssVariables: { '--a': '"x"', '--b': '"x"' },
      dataAttributes: { 'data-e-abc-c0': 'true' },
    });
  });

  it('omits the synthetic attribute when params differ', () => {
    const Cmp = createBlock(
      descriptor({
        className: 'Cmp-abc',
        params: [
          [null, 'a', '--a', 'x', false, 'enum'],
          [null, 'boolean', '--b', 'y', false, 'enum'],
        ],
        synths: [['data-e-abc-c0', 'a', '==', 'boolean']],
      }),
    );

    expect(Cmp()).toEqual({
      class: 'Cmp-abc',
      cssVariables: { '--a': '"x"', '--b': '"y"' },
      dataAttributes: {},
    });
  });
});

// ─── createBlockWithValidation ──────────────────────────────────────────────────────────────

import { createBlockWithValidation } from '../src/runtime';

describe('createBlockWithValidation: still renders correctly', () => {
  it('returns the same result as _h for valid args', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Btn',
      params: [[null, 'theme', '--theme', 'light', false, 'enum']],
      enumDefs: { 0: ['light', 'dark'] },
    });
    const Btn = createBlockWithValidation(desc);
    expect(Btn({ theme: 'dark' })).toEqual({
      class: 'Btn-abc',
      cssVariables: { '--theme': '"dark"' },
      dataAttributes: {},
    });
  });

  it('passes through default when arg omitted', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Btn',
      params: [[null, 'size', '--size', '16px', false, 'unit']],
    });
    const Btn = createBlockWithValidation(desc);
    expect(Btn()).toEqual({
      class: 'Btn-abc',
      cssVariables: { '--size': '16px' },
      dataAttributes: {},
    });
  });
});

describe('createBlockWithValidation: warns on violations', () => {
  // validateParams now uses console.log with __ecssWarning styled output.
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    logSpy.mockRestore();
  });

  it('warns when a required param with no default is missing', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'theme', '--theme', null, false, 'enum']],
    });
    createBlockWithValidation(desc)();
    expect(logSpy).toHaveBeenCalledOnce();
    // __ecssWarning embeds the message in the format string (args[0])
    // and the block name between %c tokens
    const fmt = logSpy.mock.calls[0][0] as string;
    expect(fmt).toContain("required param 'theme' is missing");
    expect(fmt).toContain('Button');
  });

  it('does not warn when optional param is absent', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'label', '--label', null, true, 'string']],
    });
    createBlockWithValidation(desc)();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('does not warn when optional param is passed null', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'label', '--label', null, true, 'string']],
    });
    createBlockWithValidation(desc)({ label: null });
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('warns on wrong type for boolean param', () => {
    const desc = descriptor({
      className: 'Foo-abc',
      name: 'Foo',
      params: [[null, 'active', '--active', false, false, 'boolean']],
    });
    createBlockWithValidation(desc)({ active: 'yes' as unknown as boolean });
    expect(logSpy).toHaveBeenCalledOnce();
    const fmt = logSpy.mock.calls[0][0] as string;
    expect(fmt).toContain("param 'active' expects boolean");
    expect(fmt).toContain('string');
  });

  it('warns on wrong type for number param', () => {
    const desc = descriptor({
      className: 'Foo-abc',
      name: 'Foo',
      params: [[null, 'z', '--z', 0, false, 'number']],
    });
    createBlockWithValidation(desc)({ z: '10' as unknown as number });
    expect(logSpy).toHaveBeenCalledOnce();
    const fmt = logSpy.mock.calls[0][0] as string;
    expect(fmt).toContain("param 'z' expects number");
  });

  it('warns on invalid enum value', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'theme', '--theme', 'light', false, 'enum']],
      enumDefs: { 0: ['light', 'dark'] },
    });
    createBlockWithValidation(desc)({ theme: 'red' });
    expect(logSpy).toHaveBeenCalledOnce();
    const fmt = logSpy.mock.calls[0][0] as string;
    expect(fmt).toContain("'red'");
    expect(fmt).toContain("'light'");
    expect(fmt).toContain("'dark'");
  });

  it('does not warn for valid enum value', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'theme', '--theme', 'light', false, 'enum']],
      enumDefs: { 0: ['light', 'dark'] },
    });
    createBlockWithValidation(desc)({ theme: 'dark' });
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('does not warn when enumDefs absent (no enum validation)', () => {
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'theme', '--theme', 'light', false, 'enum']],
    });
    createBlockWithValidation(desc)({ theme: 'anything' });
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('emits one warning per violation when multiple params fail', () => {
    const desc = descriptor({
      className: 'Cmp-abc',
      name: 'Cmp',
      params: [
        [null, 'active', '--active', false, false, 'boolean'],
        [null, 'size', '--size', 0, false, 'number'],
      ],
    });
    createBlockWithValidation(desc)({
      active: 'yes' as unknown as boolean,
      size: 'big' as unknown as number,
    });
    expect(logSpy).toHaveBeenCalledTimes(2);
  });

  it('uses validateFn when present, skipping validateParams', () => {
    const validateFnCalls: Array<Record<string, unknown> | undefined> = [];
    const desc = descriptor({
      className: 'Btn-abc',
      name: 'Button',
      params: [[null, 'label', '--label', null, true, 'string']],
      validateFn: (args) => {
        validateFnCalls.push(args);
      },
    });
    createBlockWithValidation(desc)({ label: 'hello' });
    // validateFn was called — no console.log from validateParams
    expect(validateFnCalls).toHaveLength(1);
    expect(validateFnCalls[0]).toEqual({ label: 'hello' });
    expect(logSpy).not.toHaveBeenCalled();
  });
});
