import { SemanticError } from '@ecss/compiler';

import { formatEcssError, makeErrorStubModule } from '../src/error';

const SOURCE = `@enum Foo {
  values: "a", "b";
}

@block bad {
  color: red;
}
`;

describe('formatEcssError', () => {
  it('extracts loc from a SemanticError span', () => {
    const span = { line: 5, column: 7, endLine: 5, endColumn: 10 };
    const err = new SemanticError(
      "@block name 'bad' must be PascalCase.",
      span,
    );

    const payload = formatEcssError(err, '/app/X.ecss', SOURCE);

    expect(payload.loc).toEqual({ file: '/app/X.ecss', line: 5, column: 7 });
    expect(payload.id).toBe('/app/X.ecss');
    expect(payload.plugin).toBe('ecss');
    expect(payload.message).not.toMatch(/^\[5:7\]/);
    expect(payload.message).toMatch(/PascalCase/);
  });

  it('parses the [line:col] prefix from a NAPI parser-style error', () => {
    const err = new Error('[3:12] Expected literal value');

    const payload = formatEcssError(err, '/app/Y.ecss', SOURCE);

    expect(payload.loc).toEqual({ file: '/app/Y.ecss', line: 3, column: 12 });
    expect(payload.message).toBe('Expected literal value');
  });

  it('includes a multi-line code frame with a caret pointing at the column', () => {
    const span = { line: 5, column: 0, endLine: 5, endColumn: 5 };
    const err = new SemanticError('boom', span);

    const payload = formatEcssError(err, '/app/X.ecss', SOURCE);

    expect(payload.frame).toBeDefined();
    expect(payload.frame).toContain('@block bad');
    expect(payload.frame).toMatch(/>\s*5\s*\|/);
    expect(payload.frame).toContain('^');
  });

  it('handles errors without a parseable location', () => {
    const err = new Error('something exploded');

    const payload = formatEcssError(err, '/app/Z.ecss', SOURCE);

    expect(payload.loc).toBeUndefined();
    expect(payload.frame).toBeUndefined();
    expect(payload.message).toBe('something exploded');
  });
});

describe('makeErrorStubModule', () => {
  it('produces a syntactically valid ESM module with overlay payload', () => {
    const payload = formatEcssError(
      new Error('[2:4] Expected something'),
      '/app/X.ecss',
      SOURCE,
    );
    const { code } = makeErrorStubModule(payload, '/app/X.ecss', SOURCE);

    // Named exports matching the transformer's public API (not a default export)
    expect(code).toContain('export const blocks');
    expect(code).not.toContain('export default');
    expect(code).toContain('throw __ecssErr');
    expect(code).toContain('/app/X.ecss:2:4');
    expect(code).toContain('Expected something');
    expect(code).toContain('__ecssPayload');
    expect(code).toContain('"loc"');
    expect(code).toContain('"frame"');
    // Format-agnostic: the template is reformatted by oxfmt, which may break
    // long method chains onto multiple lines. Assert on the method call itself,
    // not on a specific `<obj>.<method>(...)` substring.
    expect(code).toContain("whenDefined('vite-error-overlay')");
    expect(code).toContain("querySelectorAll('vite-error-overlay')");
  });

  /** Strip ESM export keywords so the stub can be eval-ed in a plain Function. */
  function stripExports(code: string): string {
    return code.replace(/^export\s+/gm, '');
  }

  it('the stub `blocks` export rethrows on any access', () => {
    const payload = formatEcssError(
      new Error('[1:0] kaboom'),
      '/app/X.ecss',
      SOURCE,
    );
    const { code } = makeErrorStubModule(payload, '/app/X.ecss', SOURCE);

    const factory = new Function(
      'console',
      'document',
      'customElements',
      `${stripExports(code)}; return blocks;`,
    );
    const stub = factory({ error: () => {} }, undefined, undefined);

    expect(() => stub.anyKey).toThrow(/kaboom/);
    expect(() => stub()).toThrow(/kaboom/);
  });

  it('emits a V3 source map that points every stub line at the source loc', () => {
    const span = { line: 7, column: 3, endLine: 7, endColumn: 10 };
    const payload = formatEcssError(
      new SemanticError('boom', span),
      '/app/X.ecss',
      SOURCE,
    );
    const { code, map } = makeErrorStubModule(payload, '/app/X.ecss', SOURCE);

    const parsed = JSON.parse(map);
    expect(parsed.version).toBe(3);
    expect(parsed.sources).toEqual(['/app/X.ecss']);
    expect(parsed.sourcesContent).toEqual([SOURCE]);
    expect(parsed.file).toBe('/app/X.ecss');

    // First segment encodes [genCol=0, sourceIdx=0, srcLine=6, srcCol=3]
    // → AAMG (A=0, A=0, M=6, G=3 in base64 VLQ).
    const firstSeg = parsed.mappings.split(';')[0];
    expect(firstSeg).toBe('AAMG');

    // Subsequent stub lines all collapse to "AAAA" (same source position).
    const stubLineCount = code.split('\n').length;
    const expectedRest = new Array(stubLineCount - 1).fill('AAAA').join(';');
    expect(parsed.mappings).toBe(`AAMG;${expectedRest}`);
  });

  it('appends a vite-error-overlay element when the custom element is registered', async () => {
    const payload = formatEcssError(
      new SemanticError('boom', {
        line: 9,
        column: 2,
        endLine: 9,
        endColumn: 5,
      }),
      '/app/X.ecss',
      SOURCE,
    );
    const { code } = makeErrorStubModule(payload, '/app/X.ecss', SOURCE);

    const appended: unknown[] = [];
    const fakeBody = {
      appendChild: (node: unknown) => {
        appended.push(node);
        return node;
      },
    };
    const fakeDocument = {
      body: fakeBody,
      querySelectorAll: () => [],
      addEventListener: () => {},
    };
    class FakeOverlay {
      readonly payload: unknown;
      constructor(payload: unknown) {
        this.payload = payload;
      }
    }
    const fakeCustomElements = {
      whenDefined: (name: string) =>
        Promise.resolve(
          name === 'vite-error-overlay' ? FakeOverlay : undefined,
        ),
    };

    const factory = new Function(
      'console',
      'document',
      'customElements',
      `${stripExports(code)}`,
    );
    factory(
      { error: () => {} },
      fakeDocument as never,
      fakeCustomElements as never,
    );

    // whenDefined uses .then() — flush microtask queue before asserting
    await Promise.resolve();

    expect(appended).toHaveLength(1);
    expect(appended[0]).toBeInstanceOf(FakeOverlay);
    const inst = appended[0] as InstanceType<typeof FakeOverlay>;
    expect(inst.payload).toMatchObject({
      message: 'boom',
      id: '/app/X.ecss',
      plugin: 'ecss',
      loc: { file: '/app/X.ecss', line: 9, column: 2 },
    });
  });
});
