import type { BlockResult } from '@ecss/compiler/runtime';

import {
  clearChildren,
  EcssBlock,
  EcssElement,
  getContentNode,
} from '../src/runtime';

// ─── content helpers ────────────────────────────────────────────────────────

describe('getContentNode', () => {
  it('returns null for null input', () => {
    expect(getContentNode(null)).toBeNull();
  });

  it('returns a Text node for a string', () => {
    const node = getContentNode('hello');
    expect(node).toBeInstanceOf(Text);
    expect(node?.textContent).toBe('hello');
  });

  it('returns a Text node for a finite number', () => {
    const node = getContentNode(42);
    expect(node).toBeInstanceOf(Text);
    expect(node?.textContent).toBe('42');
  });

  it('drops non-finite numbers (NaN / Infinity) — almost always upstream bugs', () => {
    expect(getContentNode(Number.NaN)).toBeNull();
    expect(getContentNode(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('returns the Node as-is when given a Node', () => {
    const div = document.createElement('div');
    expect(getContentNode(div)).toBe(div);
  });

  it('unwraps a duck-typed { element } shape (avoids EcssElement import)', () => {
    const div = document.createElement('div');
    const wrapper = { element: div };
    expect(getContentNode(wrapper)).toBe(div);
  });

  it('flattens arrays into a DocumentFragment, skipping nulls', () => {
    const nodeA = document.createElement('span');
    const nodeB = document.createElement('em');
    const fragment = getContentNode([nodeA, null, 'text', nodeB]);

    expect(fragment).toBeInstanceOf(DocumentFragment);
    expect(fragment?.childNodes.length).toBe(3);
    expect(fragment?.childNodes[0]).toBe(nodeA);
    expect(fragment?.childNodes[1].textContent).toBe('text');
    expect(fragment?.childNodes[2]).toBe(nodeB);
  });
});

describe('clearChildren', () => {
  it('removes every child of the given node', () => {
    const parent = document.createElement('div');
    parent.append(document.createElement('span'), 'text');
    expect(parent.childNodes.length).toBe(2);

    clearChildren(parent);

    expect(parent.childNodes.length).toBe(0);
  });
});

// ─── EcssElement ────────────────────────────────────────────────────────────

describe('EcssElement constructor', () => {
  it("defaults `as` to 'div'", () => {
    const el = new EcssElement();
    expect(el.element.tagName).toBe('DIV');
  });

  it('uses the provided `as` tag', () => {
    const el = new EcssElement({ as: 'button' });
    expect(el.element.tagName).toBe('BUTTON');
  });

  it('sets initial content from options', () => {
    const el = new EcssElement({ content: 'hello' });
    expect(el.element.textContent).toBe('hello');
  });
});

describe('EcssElement.setContent', () => {
  it('replaces existing children with the new value', () => {
    const el = new EcssElement({ content: 'initial' });
    el.setContent('replaced');
    expect(el.element.textContent).toBe('replaced');
  });

  it('handles null by clearing children', () => {
    const el = new EcssElement({ content: 'initial' });
    el.setContent(null);
    expect(el.element.childNodes.length).toBe(0);
  });

  it('returns `this` for chaining', () => {
    const el = new EcssElement();
    expect(el.setContent('x')).toBe(el);
  });

  it('flattens array content with null skipping', () => {
    const el = new EcssElement();
    el.setContent(['a', null, 'b']);
    expect(el.element.textContent).toBe('ab');
  });
});

describe('EcssElement.append / prepend', () => {
  it('append keeps existing children and adds at the end', () => {
    const el = new EcssElement({ content: 'first' });
    el.append('second');
    expect(el.element.textContent).toBe('firstsecond');
  });

  it('prepend inserts at the start without clearing', () => {
    const el = new EcssElement({ content: 'second' });
    el.prepend('first');
    expect(el.element.textContent).toBe('firstsecond');
  });

  it('append/prepend accept variadic ContentType args and skip null', () => {
    const el = new EcssElement();
    el.append('a', null, 'b', null, 'c');
    expect(el.element.textContent).toBe('abc');
  });

  it('both methods return `this`', () => {
    const el = new EcssElement();
    expect(el.append('x')).toBe(el);
    expect(el.prepend('y')).toBe(el);
  });
});

describe('EcssElement.appendTo / prependTo', () => {
  it('appendTo accepts a raw Node parent', () => {
    const parent = document.createElement('div');
    const el = new EcssElement();
    el.appendTo(parent);
    expect(parent.firstChild).toBe(el.element);
  });

  it('appendTo accepts another EcssElement (duck-typed via .element)', () => {
    const parent = new EcssElement();
    const child = new EcssElement();
    child.appendTo(parent);
    expect(parent.element.firstChild).toBe(child.element);
  });

  it('prependTo inserts as first child of parent', () => {
    const parent = document.createElement('div');
    parent.append(document.createElement('span'));

    const el = new EcssElement();
    el.prependTo(parent);

    expect(parent.firstChild).toBe(el.element);
  });
});

describe('EcssElement.remove', () => {
  it('detaches the element from its parent', () => {
    const parent = document.createElement('div');
    const el = new EcssElement();
    el.appendTo(parent);
    expect(parent.firstChild).toBe(el.element);

    el.remove();

    expect(parent.firstChild).toBeNull();
  });

  it('is a no-op when not attached', () => {
    const el = new EcssElement();
    expect(() => el.remove()).not.toThrow();
  });
});

describe('EcssElement.events', () => {
  it('assigns a wrapper around the handler to the DOM element property', () => {
    const el = new EcssElement({ as: 'button' });
    const handler = vi.fn();
    el.events({ onclick: handler });
    // We wrap the handler to rebind `this`, so `el.element.onclick` is
    // NOT identical to the user's handler — but the user's handler is
    // still invoked when the event fires.
    el.element.click();
    expect(handler).toHaveBeenCalledOnce();
  });

  it('rebinds `this` inside the handler to the EcssElement instance', () => {
    const el = new EcssElement({ as: 'button' });
    let capturedThis: unknown = null;
    el.events({
      onclick() {
        capturedThis = this;
      },
    });
    el.element.click();
    expect(capturedThis).toBe(el);
  });

  it('passes the native Event arg through to the handler', () => {
    const el = new EcssElement({ as: 'button' });
    let capturedEvent: unknown = null;
    el.events({
      onclick(ev) {
        capturedEvent = ev;
      },
    });
    el.element.click();
    expect(capturedEvent).toBeInstanceOf(Event);
  });

  it('a second events() call with the same key replaces the previous handler', () => {
    const el = new EcssElement({ as: 'button' });
    const first = vi.fn();
    const second = vi.fn();
    el.events({ onclick: first });
    el.events({ onclick: second });
    el.element.click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('null clears a previously-assigned handler', () => {
    const el = new EcssElement({ as: 'button' });
    const handler = vi.fn();
    el.events({ onclick: handler });
    el.events({ onclick: null });
    el.element.click();
    expect(handler).not.toHaveBeenCalled();
    expect(el.element.onclick).toBeNull();
  });

  it('skips keys not starting with "on" (runtime guard against `as any`)', () => {
    const el = new EcssElement({ as: 'button' });
    const handler = vi.fn();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    el.events({ customMadeUpKey: handler } as any);
    expect(
      (el.element as unknown as Record<string, unknown>).customMadeUpKey,
    ).toBeUndefined();
  });

  it('skips non-function / non-null values', () => {
    const el = new EcssElement({ as: 'button' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    el.events({ onclick: 'not a function' as any });
    expect(el.element.onclick).toBeNull();
  });
});

// ─── EcssBlock ──────────────────────────────────────────────────────────────

/**
 * Lightweight mock of `blocks.X` factory — returns a `BlockResult` that
 * varies based on the `state` param so we can verify reactive updates.
 */
function makeMockBlockFn(): (params?: { state?: string }) => BlockResult {
  return (params) => ({
    class: `Block-abc ${params?.state ?? 'default'}-state`,
    cssVariables: {
      '--e-block-state': params?.state ?? 'default',
      ...(params?.state === 'active' ? { '--e-block-active': '1' } : {}),
    },
    dataAttributes: {
      'data-e-state': params?.state ?? 'default',
      ...(params?.state === 'active' ? { 'data-e-active': true } : {}),
    },
  });
}

describe('EcssBlock constructor', () => {
  it('applies initial block result on construction', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      as: 'div',
      params: { state: 'default' },
    });
    expect(block.element.className).toBe('Block-abc default-state');
    expect(block.element.style.getPropertyValue('--e-block-state')).toBe(
      'default',
    );
    expect(block.element.getAttribute('data-e-state')).toBe('default');
  });

  it('exposes the params via the `params` getter', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });
    expect(block.params).toEqual({ state: 'default' });
  });
});

describe('EcssBlock.setParams', () => {
  it('re-applies className when params change', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });
    expect(block.element.className).toBe('Block-abc default-state');

    block.setParams({ state: 'active' });

    expect(block.element.className).toBe('Block-abc active-state');
  });

  it('cleans up CSS vars that are no longer in the new result', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'active' },
    });
    // active state adds an extra --e-block-active var
    expect(block.element.style.getPropertyValue('--e-block-active')).toBe('1');

    block.setParams({ state: 'default' });

    // …which must be wiped out now that we're back to default.
    expect(block.element.style.getPropertyValue('--e-block-active')).toBe('');
    expect(block.element.style.getPropertyValue('--e-block-state')).toBe(
      'default',
    );
  });

  it('cleans up data-attrs that are no longer in the new result', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'active' },
    });
    expect(block.element.getAttribute('data-e-active')).toBe('true');

    block.setParams({ state: 'default' });

    expect(block.element.hasAttribute('data-e-active')).toBe(false);
    expect(block.element.getAttribute('data-e-state')).toBe('default');
  });

  it('returns `this` for chaining', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });
    expect(block.setParams({ state: 'active' })).toBe(block);
  });

  it('accepts a functional updater receiving the current params', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });

    block.setParams((current) => {
      expect(current).toEqual({ state: 'default' });
      return { state: 'active' };
    });

    expect(block.element.className).toBe('Block-abc active-state');
  });

  it('mutates the internal _params in-place so external references stay valid', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });
    const beforeRef = block.params;

    block.setParams({ state: 'active' });

    const afterRef = block.params;

    // The proxy reference is stable across setParams calls.
    expect(beforeRef).toBe(afterRef);
    // And the proxy reads the freshly-mutated _params.
    expect(afterRef.state).toBe('active');
  });
});

describe('EcssBlock.params (proxy)', () => {
  it('exposes the current params via direct property reads', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });
    expect(block.params.state).toBe('default');
  });

  it('mutating a single property triggers a re-apply', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });

    block.params.state = 'active';

    expect(block.element.className).toBe('Block-abc active-state');
    expect(block.element.getAttribute('data-e-active')).toBe('true');
  });

  it('delete operator triggers a re-apply with the key removed', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'active' },
    });
    expect(block.element.getAttribute('data-e-active')).toBe('true');

    delete (block.params as Record<string, unknown>).state;

    // Falls back to the factory's default branch ("default"), so the
    // active-only data-attr disappears.
    expect(block.element.hasAttribute('data-e-active')).toBe(false);
    expect(block.element.getAttribute('data-e-state')).toBe('default');
  });

  it('reads reflect mutations made via setParams', () => {
    const block = new EcssBlock(makeMockBlockFn(), {
      params: { state: 'default' },
    });

    block.setParams({ state: 'active' });

    expect(block.params.state).toBe('active');
  });

  it('initial state of params is an empty object when no params passed', () => {
    const block = new EcssBlock(makeMockBlockFn(), {});
    expect(Object.keys(block.params as object)).toEqual([]);
  });
});
