import { parseEcss } from '@ecss/parser';

import { createLanguageService, type ParseFn } from '../src';

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const URI = 'file:///Button.ecss';

const VALID = `@enum Variant {
  values: "primary", "ghost";
}

@block Button {
  @param --variant Variant;

  color: red;

  @if (--variant == "primary") {
    color: blue;
  }
}
`;

function service() {
  return createLanguageService({ parse: parseEcss as ParseFn });
}

describe('createLanguageService', () => {
  it('exposes the LSP methods', () => {
    const svc = service();
    for (const method of [
      'getCompletions',
      'getDefinition',
      'getDiagnostics',
      'getDocumentSymbols',
      'getHover',
      'getReferences',
      'removeDocument',
      'updateConfig',
      'updateDocument',
    ] as const) {
      expect(typeof svc[method]).toBe('function');
    }
  });
});

describe('diagnostics', () => {
  it('reports none for valid ECSS', () => {
    expect(service().getDiagnostics(URI, VALID)).toEqual([]);
  });

  it('reports a diagnostic for invalid ECSS (lowercase @block name)', () => {
    const diagnostics = service().getDiagnostics(URI, '@block button {}');
    expect(diagnostics.length).toBeGreaterThan(0);
  });

  it('updateDocument returns the diagnostics for the document', () => {
    const diagnostics = service().updateDocument(URI, VALID, 1);
    expect(Array.isArray(diagnostics)).toBe(true);
    expect(diagnostics).toEqual([]);
  });
});

describe('queries on a cached document', () => {
  it('returns document symbols after updateDocument', () => {
    const svc = service();
    svc.updateDocument(URI, VALID, 1);
    const symbols = svc.getDocumentSymbols(URI);
    expect(symbols.length).toBeGreaterThan(0);
  });

  it('returns completion items as an array', () => {
    const items = service().getCompletions(URI, VALID, {
      line: 0,
      character: 0,
    });
    expect(Array.isArray(items)).toBe(true);
  });

  it('removeDocument clears the cached document symbols', () => {
    const svc = service();
    svc.updateDocument(URI, VALID, 1);
    expect(svc.getDocumentSymbols(URI).length).toBeGreaterThan(0);
    svc.removeDocument(URI);
    expect(svc.getDocumentSymbols(URI)).toEqual([]);
  });
});

describe('globalImports', () => {
  const GLOBALS = '@const --global-color color: #ff0000;\n';
  const CONSUMER = '@block Card {\n  color: --global-color;\n}\n';

  function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'ecss-ls-'));
    writeFileSync(join(dir, 'globals.ecss'), GLOBALS);
    const consumerUri = pathToFileURL(join(dir, 'Card.ecss')).toString();

    return { dir, consumerUri };
  }

  it('flags a global entity as unknown when globalImports is unset', () => {
    const { consumerUri } = setup();
    const svc = createLanguageService({ parse: parseEcss as ParseFn });
    expect(svc.getDiagnostics(consumerUri, CONSUMER).length).toBeGreaterThan(0);
  });

  it('resolves global entities (no diagnostics) when configured', () => {
    const { dir, consumerUri } = setup();
    const svc = createLanguageService({
      parse: parseEcss as ParseFn,
      projectRoot: dir,
      config: { globalImports: ['./globals.ecss'] },
    });
    expect(svc.getDiagnostics(consumerUri, CONSUMER)).toEqual([]);
  });

  it('completes global consts after `--`', () => {
    const { dir, consumerUri } = setup();
    const svc = createLanguageService({
      parse: parseEcss as ParseFn,
      projectRoot: dir,
      config: { globalImports: ['./globals.ecss'] },
    });
    svc.updateDocument(consumerUri, CONSUMER, 1);

    const items = svc.getCompletions(consumerUri, CONSUMER, {
      line: 1,
      character: 23,
    });

    expect(items.some((item) => item.label === '--global-color')).toBe(true);
  });

  it('activates globals when the root arrives later (setProjectRoot)', () => {
    const { dir, consumerUri } = setup();
    const svc = createLanguageService({
      parse: parseEcss as ParseFn,
      config: { globalImports: ['./globals.ecss'] },
    });

    // Root unknown yet (before LSP onInitialize) → global entity unresolved.
    expect(svc.getDiagnostics(consumerUri, CONSUMER).length).toBeGreaterThan(0);

    svc.setProjectRoot(dir);

    // Root now known → resolved.
    expect(svc.getDiagnostics(consumerUri, CONSUMER)).toEqual([]);
  });
});
