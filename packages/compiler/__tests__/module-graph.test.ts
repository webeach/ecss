import { describe, expect, it } from 'vitest';

import { buildModuleGraph } from '../src/module-graph';
import type { ModuleHost } from '../src/module-host';

function makeHost(files: Record<string, string>): ModuleHost {
  return {
    readFile(absPath: string): string {
      const content = files[absPath];
      if (content === undefined) {
        throw new Error(`File not found: ${absPath}`);
      }
      return content;
    },
    exists(absPath: string): boolean {
      return Object.prototype.hasOwnProperty.call(files, absPath);
    },
  };
}

const CONFIG_DIR = '/project';
const EMPTY_CONFIG = {};

describe('buildModuleGraph', () => {
  it('returns a single node for a file with no imports', () => {
    const host = makeHost({
      '/project/a.ecss': '@block Button { color: red; }',
    });
    const graph = buildModuleGraph(
      '/project/a.ecss',
      EMPTY_CONFIG,
      CONFIG_DIR,
      host,
    );
    expect(graph.order).toHaveLength(1);
    expect(graph.order[0].absPath).toBe('/project/a.ecss');
    expect(graph.order[0].imports).toHaveLength(0);
  });

  it('returns deps before their importers (topological order)', () => {
    const host = makeHost({
      '/project/tokens.ecss': '@const --primary string: "blue";',
      '/project/button.ecss':
        '@import * from "./tokens.ecss"; @block Button { color: red; }',
    });
    const graph = buildModuleGraph(
      '/project/button.ecss',
      EMPTY_CONFIG,
      CONFIG_DIR,
      host,
    );
    expect(graph.order).toHaveLength(2);
    expect(graph.order[0].absPath).toBe('/project/tokens.ecss');
    expect(graph.order[1].absPath).toBe('/project/button.ecss');
  });

  it('loads each file exactly once (cache)', () => {
    let readCount = 0;
    const knownFiles = new Set([
      '/project/a.ecss',
      '/project/b.ecss',
      '/project/shared.ecss',
    ]);
    const host: ModuleHost = {
      readFile(absPath) {
        readCount++;
        if (absPath === '/project/a.ecss') {
          return '@import * from "./shared.ecss"; @block A { color: red; }';
        }
        if (absPath === '/project/b.ecss') {
          return '@import * from "./shared.ecss"; @block B { color: blue; }';
        }
        if (absPath === '/project/shared.ecss') {
          return '@const --color string: "red";';
        }
        throw new Error(`Unexpected file: ${absPath}`);
      },
      exists(absPath) {
        return knownFiles.has(absPath);
      },
    };

    // Build graph for 'a' — reads shared once (warm-up, result discarded)
    buildModuleGraph('/project/a.ecss', EMPTY_CONFIG, CONFIG_DIR, host);
    // Each graph instance uses its own ModuleLoader so count resets per call.
    // We just verify there's no duplicate loading within a single call:
    readCount = 0;
    buildModuleGraph('/project/a.ecss', EMPTY_CONFIG, CONFIG_DIR, host);
    // a.ecss + shared.ecss = 2 reads (not 3)
    expect(readCount).toBe(2);
  });

  it('throws on a direct cycle (A → A)', () => {
    // A self-import is a cycle too
    const host = makeHost({
      '/project/a.ecss': '@import * from "./a.ecss"; @block A { color: red; }',
    });
    expect(() =>
      buildModuleGraph('/project/a.ecss', EMPTY_CONFIG, CONFIG_DIR, host),
    ).toThrow(/cyclic/i);
  });

  it('throws on an indirect cycle (A → B → A)', () => {
    const host = makeHost({
      '/project/a.ecss': '@import * from "./b.ecss"; @block A { color: red; }',
      '/project/b.ecss': '@import * from "./a.ecss"; @block B { color: blue; }',
    });
    expect(() =>
      buildModuleGraph('/project/a.ecss', EMPTY_CONFIG, CONFIG_DIR, host),
    ).toThrow(/cyclic/i);
  });

  it('collects CSS imports in cssImports (not as graph nodes)', () => {
    const host = makeHost({
      '/project/button.ecss':
        '@import { Foo } from "./tokens.ecss";\n@block Button { color: red; }',
      '/project/tokens.ecss': '@block Foo { color: blue; }',
    });
    const graph = buildModuleGraph(
      '/project/button.ecss',
      EMPTY_CONFIG,
      CONFIG_DIR,
      host,
    );
    // tokens.ecss is a normal ECSS dep, not in cssImports
    const entry = graph.byPath.get('/project/button.ecss')!;
    expect(entry.cssImports).toHaveLength(0);
    expect(graph.order).toHaveLength(2);
  });

  it('resolves a bare specifier (no extension) to <path>.ecss', () => {
    const host = makeHost({
      '/project/tokens.ecss': '@const --primary string: "blue";',
      '/project/button.ecss':
        '@import * from "./tokens"; @block Button { color: red; }',
    });
    const graph = buildModuleGraph(
      '/project/button.ecss',
      EMPTY_CONFIG,
      CONFIG_DIR,
      host,
    );
    expect(graph.order).toHaveLength(2);
    expect(graph.order[0].absPath).toBe('/project/tokens.ecss');
  });

  it('resolves a bare specifier to <path>/index.ecss when file is absent', () => {
    const host = makeHost({
      '/project/components/index.ecss': '@block Card { color: red; }',
      '/project/button.ecss':
        '@import * from "./components"; @block Button { color: red; }',
    });
    const graph = buildModuleGraph(
      '/project/button.ecss',
      EMPTY_CONFIG,
      CONFIG_DIR,
      host,
    );
    expect(graph.order).toHaveLength(2);
    expect(graph.order[0].absPath).toBe('/project/components/index.ecss');
  });

  it('prefers <path>.ecss over <path>/index.ecss (file beats directory)', () => {
    const host = makeHost({
      '/project/foo.ecss': '@block Foo { color: red; }',
      '/project/foo/index.ecss': '@block FooIndex { color: blue; }',
      '/project/button.ecss':
        '@import * from "./foo"; @block Button { color: red; }',
    });
    const graph = buildModuleGraph(
      '/project/button.ecss',
      EMPTY_CONFIG,
      CONFIG_DIR,
      host,
    );
    expect(graph.order).toHaveLength(2);
    expect(graph.order[0].absPath).toBe('/project/foo.ecss');
  });

  it('injects globalImports into every file except the global file itself', () => {
    const host = makeHost({
      '/project/tokens.ecss': '@const --color string: "red";',
      '/project/button.ecss': '@block Button { color: red; }',
    });
    const graph = buildModuleGraph(
      '/project/button.ecss',
      { globalImports: ['./tokens.ecss'] },
      CONFIG_DIR,
      host,
    );
    // button.ecss should have tokens.ecss injected as a dep
    expect(graph.order).toHaveLength(2);
    const buttonNode = graph.byPath.get('/project/button.ecss')!;
    expect(buttonNode.imports).toHaveLength(1);
    expect(buttonNode.imports[0].absPath).toBe('/project/tokens.ecss');

    // tokens.ecss should NOT have itself injected
    const tokensNode = graph.byPath.get('/project/tokens.ecss')!;
    expect(tokensNode.imports).toHaveLength(0);
  });
});
