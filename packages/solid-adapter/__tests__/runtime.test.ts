import type { BlockResult } from '@ecss/compiler/runtime';
import { createRoot } from 'solid-js';

import { ecssProps } from '../src/runtime';

function blockResult(overrides?: Partial<BlockResult>): BlockResult {
  return {
    class: 'Button-abc',
    cssVariables: {},
    dataAttributes: {},
    ...overrides,
  };
}

describe('ecssProps — component (as)', () => {
  it('defaults `component` to "div" when no `as` is passed', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({}, () => blockResult());
      expect(attrs.component).toBe('div');
      dispose();
    });
  });

  it('uses the `as` prop as `component` when provided', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({ as: 'a' }, () => blockResult());
      expect(attrs.component).toBe('a');
      dispose();
    });
  });
});

describe('ecssProps — class', () => {
  it('returns the ECSS class verbatim with no extra class', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({}, () => blockResult({ class: 'Button-abc' }));
      expect(attrs.class).toBe('Button-abc');
      dispose();
    });
  });

  it('appends the consumer class after the ECSS class', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({ class: 'mt-4' }, () =>
        blockResult({ class: 'Button-abc' }),
      );
      expect(attrs.class).toBe('Button-abc mt-4');
      dispose();
    });
  });
});

describe('ecssProps — style', () => {
  it('exposes cssVariables as an object style', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({}, () =>
        blockResult({ cssVariables: { '--e-size': 'lg' } }),
      );
      expect(attrs.style).toEqual({ '--e-size': 'lg' });
      dispose();
    });
  });

  it('merges an object `style` prop on top of cssVariables', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({ style: { color: 'red' } }, () =>
        blockResult({ cssVariables: { '--e-size': 'lg' } }),
      );
      expect(attrs.style).toEqual({ '--e-size': 'lg', color: 'red' });
      dispose();
    });
  });

  it('merges a string `style` prop by serializing cssVariables + concatenating', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({ style: 'color: red' }, () =>
        blockResult({ cssVariables: { '--e-size': 'lg' } }),
      );
      // String style → the whole `style` becomes a string (Solid accepts
      // it), with the ECSS vars first and the consumer's string after.
      expect(attrs.style).toBe('--e-size:lg;color: red');
      dispose();
    });
  });

  it('returns the consumer string alone when there are no cssVariables', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({ style: 'color: red' }, () => blockResult());
      expect(attrs.style).toBe('color: red');
      dispose();
    });
  });
});

describe('ecssProps — data attributes + rest', () => {
  it('exposes the block data attributes', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({}, () =>
        blockResult({ dataAttributes: { 'data-e-active': 'true' } }),
      );
      expect(attrs['data-e-active']).toBe('true');
      dispose();
    });
  });

  it('passes through unknown props (rest) and lets them win over data-attrs', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({ id: 'x', 'data-e-active': 'override' }, () =>
        blockResult({ dataAttributes: { 'data-e-active': 'true' } }),
      );
      expect(attrs.id).toBe('x');
      // rest is the last mergeProps source → consumer wins on collision.
      expect(attrs['data-e-active']).toBe('override');
      dispose();
    });
  });

  it('does not leak split-out keys (params/as/class/style/children) into rest', () => {
    createRoot((dispose) => {
      const attrs = ecssProps(
        { params: { v: 1 }, as: 'a', class: 'c', children: 'kids' },
        () => blockResult(),
      );
      // `as` becomes `component`; `class` is merged; `children` is forwarded.
      // The raw `params` / `as` / `class` keys must not appear verbatim.
      expect(attrs.params).toBeUndefined();
      expect(attrs.as).toBeUndefined();
      expect(attrs.children).toBe('kids');
      dispose();
    });
  });
});

describe('ecssProps — block factory invocation', () => {
  it('passes `props.params` to the block factory', () => {
    createRoot((dispose) => {
      let received: unknown;
      const attrs = ecssProps({ params: { variant: 'primary' } }, (params) => {
        received = params;
        return blockResult();
      });
      // Touch a getter so the memo computes (it's lazy until first read).
      void attrs.class;
      expect(received).toEqual({ variant: 'primary' });
      dispose();
    });
  });

  it('works for element factories that ignore the params argument', () => {
    createRoot((dispose) => {
      const attrs = ecssProps({}, () => blockResult({ class: 'Icon-x' }));
      expect(attrs.class).toBe('Icon-x');
      dispose();
    });
  });
});
