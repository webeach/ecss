import type { Plugin } from 'vite';

import { resolveIdImpl, toDisplayPath } from '../src';
import { cssCache } from '../src/core';

const RUNTIME_MODULE_ID = 'virtual:ecss/runtime';
const SPAN = { line: 1, column: 1, endLine: 1, endColumn: 1 };

vi.mock('@ecss/parser', () => ({
  parseEcss: (source: string) => {
    if (source.startsWith('@@PARSE_ERROR')) {
      throw new Error('[7:3] Expected literal value');
    }
    if (source.includes('FooBar')) {
      return {
        rules: [
          {
            kind: 'block',
            block: {
              name: 'FooBar',
              params: [],
              body: [
                {
                  kind: 'declaration',
                  declaration: {
                    property: 'color',
                    valueTokens: [{ kind: 'raw', text: 'red' }],
                    important: false,
                    span: SPAN,
                  },
                },
              ],
              span: SPAN,
            },
          },
        ],
      };
    }
    if (source.includes('badName')) {
      // Lowercase block name → triggers SemanticError (PascalCase).
      return {
        rules: [
          {
            kind: 'block',
            block: {
              name: 'badName',
              params: [],
              body: [],
              span: { line: 4, column: 8, endLine: 4, endColumn: 14 },
            },
          },
        ],
      };
    }
    return { rules: [] };
  },
}));

async function createPlugin(): Promise<Plugin> {
  const mod = await import('../src/index.js');
  return mod.default();
}

describe('ecss vite plugin', () => {
  beforeEach(() => {
    cssCache.clear();
  });

  describe('resolveId', () => {
    it('resolves virtual:ecss/runtime to a real path or virtual id', async () => {
      const resolved = await resolveIdImpl(
        RUNTIME_MODULE_ID,
        undefined,
        undefined,
      );

      expect(resolved).toBeDefined();
      expect(typeof resolved).toBe('string');
      expect(resolved).toMatch(/runtime/);
    });

    it('uses bundler resolve when available', async () => {
      const mockResolve = vi.fn().mockResolvedValue({
        id: '/node_modules/@ecss/compiler/dist/runtime/index.js',
      });
      const resolved = await resolveIdImpl(
        RUNTIME_MODULE_ID,
        undefined,
        mockResolve,
      );

      expect(mockResolve).toHaveBeenCalledWith(
        '@ecss/compiler/runtime',
        expect.any(String),
        { skipSelf: true },
      );
      expect(resolved).toBe(
        '/node_modules/@ecss/compiler/dist/runtime/index.js',
      );
    });

    it('resolves ?ecss&lang.css queries with null byte prefix', async () => {
      const resolved = await resolveIdImpl(
        '/app/Button.ecss?ecss&lang.css',
        undefined,
        undefined,
      );

      expect(resolved).toBe('\0/app/Button.ecss?ecss&lang.css');
    });

    it('returns undefined for unrelated ids', async () => {
      const resolved = await resolveIdImpl(
        './some-module.ts',
        undefined,
        undefined,
      );

      expect(resolved).toBeUndefined();
    });

    it('resolves *.ecss?<adapterId> to absolute path with query', async () => {
      const mockResolve = vi.fn().mockResolvedValue({
        id: '/app/Button.ecss',
      });
      const resolved = await resolveIdImpl(
        './Button.ecss?react',
        '/app/App.tsx',
        mockResolve,
      );

      expect(mockResolve).toHaveBeenCalledWith(
        './Button.ecss',
        '/app/App.tsx',
        { skipSelf: true },
      );
      expect(resolved).toBe('/app/Button.ecss?react');
    });

    it('falls back to raw id when resolve is unavailable for query imports', async () => {
      const resolved = await resolveIdImpl(
        './Button.ecss?react',
        undefined,
        undefined,
      );

      expect(resolved).toBe('./Button.ecss?react');
    });
  });

  describe('load', () => {
    it('returns cached CSS for virtual CSS modules', async () => {
      const plugin = await createPlugin();
      const load = plugin.load as (id: string) => string | undefined;
      cssCache.set('/app/Button.ecss', '.Button-abc123 { color: red; }');

      const result = load('\0/app/Button.ecss?ecss&lang.css');

      expect(result).toBe('.Button-abc123 { color: red; }');
    });

    it('returns undefined for uncached virtual CSS modules', async () => {
      const plugin = await createPlugin();
      const load = plugin.load as (id: string) => string | undefined;

      const result = load('\0/app/Unknown.ecss?ecss&lang.css');

      expect(result).toBeUndefined();
    });

    it('returns undefined for non-virtual ids', async () => {
      const plugin = await createPlugin();
      const load = plugin.load as (id: string) => string | undefined;

      const result = load('./some-module.ts');

      expect(result).toBeUndefined();
    });
  });

  describe('transform', () => {
    it('transforms .ecss files into JS with CSS import', async () => {
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const result = await transform(
        '@block FooBar { color: red; }',
        '/app/FooBar.ecss',
      );

      expect(result).toBeDefined();
      expect(result!.code).toContain(
        "import '/app/FooBar.ecss?ecss&lang.css';",
      );
      expect(result!.code).toContain('FooBar');
    });

    it('ignores non-.ecss files', async () => {
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const result = await transform('const x = 1;', '/app/module.ts');

      expect(result).toBeUndefined();
    });

    it('?ecss-base suppresses the CSS side-effect import', async () => {
      // Generated entry files for module-based adapters (Svelte/Astro)
      // emit the CSS import themselves once at the entry level — we must
      // not duplicate it on every consumer-side `?ecss-base` request.
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const result = await transform(
        '@block FooBar { color: red; }',
        '/app/FooBar.ecss?ecss-base',
      );

      expect(result).toBeDefined();
      expect(result!.code).not.toContain('?ecss&lang.css');
      // Base ECSS module still exports the runtime `blocks` map.
      expect(result!.code).toContain('FooBar');
      expect(result!.code).toContain('createBlock');
    });

    it('?ecss-base + ?ecss (no suffix) emit identical body modulo the leading CSS import', async () => {
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const source = '@block FooBar { color: red; }';

      const regular = await transform(source, '/app/FooBar.ecss');
      const base = await transform(source, '/app/FooBar.ecss?ecss-base');

      expect(regular).toBeDefined();
      expect(base).toBeDefined();

      // Regular = CSS import prefix + body. Base = body only.
      const cssImport = "import '/app/FooBar.ecss?ecss&lang.css';\n";
      expect(regular!.code.startsWith(cssImport)).toBe(true);
      expect(regular!.code.slice(cssImport.length)).toBe(base!.code);
    });

    it('on parser error: returns 200 stub JS instead of throwing', async () => {
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      const result = (await transform('@@PARSE_ERROR', '/app/Bad.ecss')) as
        | { code: string; map?: string }
        | undefined;

      expect(result).toBeDefined();
      expect(result!.code).toContain('export const blocks');
      expect(result!.code).toContain('throw __ecssErr');
      expect(result!.code).toContain('/app/Bad.ecss:7:3');
      expect(result!.code).toContain('Expected literal value');
      expect(result!.code).toContain('vite-error-overlay');
      // Error path skips the CSS import but ships a source map that maps
      // every stub line back to the source position.
      expect(result!.code).not.toContain('?ecss&lang.css');
      expect(typeof result!.map).toBe('string');
      const parsedMap = JSON.parse(result!.map!);
      expect(parsedMap.sources).toEqual(['/app/Bad.ecss']);
      expect(cssCache.get('/app/Bad.ecss')).toContain('ECSS error');
      consoleSpy.mockRestore();
    });

    it('on semantic error: returns 200 stub JS with location', async () => {
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      const result = await transform(
        '@block badName { color: red; }',
        '/app/BadName.ecss',
      );

      expect(result).toBeDefined();
      expect(result!.code).toContain('/app/BadName.ecss:4:8');
      expect(result!.code).toMatch(/PascalCase/);
      consoleSpy.mockRestore();
    });

    it('configureServer captures the dev server reference', async () => {
      const plugin = await createPlugin();
      const configureServer = plugin.configureServer as (server: {
        ws: {
          send: (msg: unknown) => void;
          on: (event: string, cb: () => void) => void;
        };
      }) => void;

      const send = vi.fn();
      const fakeServer = {
        ws: { send, on: vi.fn() },
        watcher: { on: vi.fn() },
      };
      configureServer(fakeServer as never);

      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      await transform('@@PARSE_ERROR', '/app/Boom.ecss');

      expect(send).toHaveBeenCalledTimes(1);
      const payload = send.mock.calls[0][0] as {
        type: string;
        err: {
          loc?: { file: string; line: number; column: number };
          plugin?: string;
        };
      };
      expect(payload.type).toBe('error');
      expect(payload.err.loc).toEqual({
        file: '/app/Boom.ecss',
        line: 7,
        column: 3,
      });
      expect(payload.err.plugin).toBe('ecss');
      consoleSpy.mockRestore();
    });

    it('replays pending errors to newly connected WS clients (cold reload)', async () => {
      const plugin = await createPlugin();
      const configureServer = plugin.configureServer as (server: {
        ws: {
          send: (msg: unknown) => void;
          on: (event: string, cb: () => void) => void;
        };
      }) => void;

      const send = vi.fn();
      let connectionHandler: (() => void) | undefined;
      const fakeServer = {
        ws: {
          send,
          on: (event: string, cb: () => void) => {
            if (event === 'connection') {
              connectionHandler = cb;
            }
          },
        },
        watcher: { on: vi.fn() },
      };
      configureServer(fakeServer as never);

      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      // First transform: error is sent immediately (send called once).
      await transform('@@PARSE_ERROR', '/app/Replay.ecss');
      expect(send).toHaveBeenCalledTimes(1);

      // Simulate a new WS client connecting (cold page reload).
      send.mockClear();
      connectionHandler!();

      // The pending error should be replayed to the new client.
      expect(send).toHaveBeenCalledTimes(1);
      const replayed = send.mock.calls[0][0] as {
        type: string;
        err: { loc?: { line: number; column: number } };
      };
      expect(replayed.type).toBe('error');
      expect(replayed.err.loc).toEqual(
        expect.objectContaining({ line: 7, column: 3 }),
      );

      consoleSpy.mockRestore();
    });

    describe('toDisplayPath', () => {
      it('returns an origin-relative URL for files inside the root', () => {
        // Use real platform paths so the cross-OS normalisation logic
        // (POSIX-only sep) is exercised on whichever host runs the test.
        // Leading slash makes the browser resolve `sources[0]` against
        // the page origin, avoiding the "src/src/…" doubling that
        // happens when both `sourceURL` and `sources[0]` are relative.
        const root = '/Users/alice/work/app';
        const file = '/Users/alice/work/app/src/Btn.ecss';
        expect(toDisplayPath(file, root)).toBe('/src/Btn.ecss');
      });

      it('keeps the original path when it lives outside the root', () => {
        // `..`-heavy paths still leak directory layout — the safer choice
        // is to surface the absolute path so the position is at least
        // unambiguous in DevTools.
        const root = '/Users/alice/work/app';
        const file = '/Users/alice/elsewhere/Btn.ecss';
        expect(toDisplayPath(file, root)).toBe(file);
      });

      it('passes already-relative paths through untouched', () => {
        expect(toDisplayPath('src/Btn.ecss', '/anywhere')).toBe('src/Btn.ecss');
      });
    });

    it('populates CSS cache after transform', async () => {
      const plugin = await createPlugin();
      const transform = plugin.transform as (
        code: string,
        id: string,
      ) => Promise<{ code: string } | undefined>;

      await transform('@block FooBar { color: red; }', '/app/FooBar.ecss');

      expect(cssCache.has('/app/FooBar.ecss')).toBe(true);
      expect(cssCache.get('/app/FooBar.ecss')).toContain('color: red;');
    });
  });
});
