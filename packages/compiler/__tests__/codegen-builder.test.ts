import { describe, expect, it } from 'vitest';

import { CodeBuilder } from '../src/codegen/builder';

describe('CodeBuilder', () => {
  it('keeps lines and mappings in lock-step on every API path', () => {
    const codeBuilder = new CodeBuilder();

    codeBuilder.line('first');
    codeBuilder.blank();
    codeBuilder.line('second', { sourceLine: 5, sourceColumn: 2 });
    codeBuilder.indent((cb) =>
      cb.line('nested', { sourceLine: 6, sourceColumn: 0 }),
    );
    codeBuilder.block({ sourceLine: 9, sourceColumn: 0 }, (cb) => {
      cb.line('a');
      cb.line('b');
    });

    expect(codeBuilder.lineCount).toBe(codeBuilder.mappings.length);
    expect(codeBuilder.lineCount).toBe(6);
    expect(codeBuilder.lines.length).toBe(codeBuilder.mappings.length);
  });

  it('applies the configured indent width', () => {
    const codeBuilder = new CodeBuilder({ indentSpaces: 4 });

    codeBuilder.line('a');
    codeBuilder.indent((cb) => cb.line('b'));
    codeBuilder.indent((cb) => cb.indent((inner) => inner.line('c')));

    expect(codeBuilder.toSource()).toBe('a\n    b\n        c');
  });

  it('emits an empty string for blank() without any indent prefix', () => {
    const codeBuilder = new CodeBuilder();

    codeBuilder.indent((cb) => {
      cb.line('inside');
      cb.blank();
      cb.line('again');
    });

    expect(codeBuilder.toSource()).toBe('  inside\n\n  again');
  });

  it('restores indent depth when indent() callback throws', () => {
    const codeBuilder = new CodeBuilder();

    expect(() =>
      codeBuilder.indent(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');

    codeBuilder.line('after');

    expect(codeBuilder.toSource()).toBe('after');
  });

  it('restores default span when block() callback throws', () => {
    const codeBuilder = new CodeBuilder();

    expect(() =>
      codeBuilder.block({ sourceLine: 1, sourceColumn: 1 }, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');

    codeBuilder.line('after');

    expect(codeBuilder.mappings).toEqual([null]);
  });

  it('block() supplies a default span only for lines without explicit span', () => {
    const codeBuilder = new CodeBuilder();
    const blockSpan = { sourceLine: 10, sourceColumn: 0 };
    const explicitSpan = { sourceLine: 20, sourceColumn: 5 };

    codeBuilder.block(blockSpan, (cb) => {
      cb.line('uses default');
      cb.line('uses explicit', explicitSpan);
    });

    codeBuilder.line('no span at all');

    expect(codeBuilder.mappings).toEqual([blockSpan, explicitSpan, null]);
  });

  it('append() copies lines and mappings verbatim, preserving original indent', () => {
    const inner = new CodeBuilder();

    inner.line('one', { sourceLine: 1, sourceColumn: 0 });
    inner.indent((cb) => cb.line('two', { sourceLine: 2, sourceColumn: 0 }));

    const outer = new CodeBuilder();

    outer.line('header');
    outer.indent((cb) => cb.append(inner));

    // Inner's depth-1 'two' line keeps its own '  ' indent; outer's indent
    // wrapper does NOT reapply indent to appended content.
    expect(outer.toSource()).toBe('header\none\n  two');
    expect(outer.mappings).toEqual([
      null,
      { sourceLine: 1, sourceColumn: 0 },
      { sourceLine: 2, sourceColumn: 0 },
    ]);
  });

  it('toMappings() returns a fresh snapshot that does not mutate the builder', () => {
    const codeBuilder = new CodeBuilder();

    codeBuilder.line('a', { sourceLine: 1, sourceColumn: 0 });

    const snap = codeBuilder.toMappings();

    snap.pop();

    expect(codeBuilder.mappings.length).toBe(1);
  });
});
