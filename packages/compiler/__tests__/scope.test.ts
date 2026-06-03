import { describe, expect, it } from 'vitest';

import { ScopeError, buildFileScope, buildModuleExports } from '../src/scope';
import type { ConstDecl, ResolvedBlock } from '../src/types';
import { SPAN, block, blockRule, sheet } from './ast-helpers';

// ─── Minimal resolved block factory ──────────────────────────────────────────

function makeResolvedBlock(name: string): ResolvedBlock {
  return {
    name,
    className: `${name}-aabbcc`,
    hash: 'aabbcc',
    params: [],
    elements: [],
    synthetics: [],
    body: [],
    span: SPAN,
    inheritedClassNames: [],
    ownParamNames: new Set(),
    inheritedElementNames: new Set(),
  };
}

function makeConstDecl(name: string): ConstDecl {
  return {
    name,
    valueType: 'string',
    value: { kind: 'string', string: 'red' },
    span: SPAN,
  };
}

// ─── Helpers to build ModuleExports ──────────────────────────────────────────

function makeExportsWithBlock(absPath: string, blockName: string) {
  const rb = makeResolvedBlock(blockName);
  const bd = block({ name: blockName });
  return buildModuleExports(absPath, [rb], {}, new Map(), [], [bd], new Map());
}

function makeExportsWithConst(absPath: string, constName: string) {
  const cd = makeConstDecl(constName);
  return buildModuleExports(absPath, [], {}, new Map(), [cd], [], new Map());
}

describe('buildFileScope', () => {
  describe('namespace imports (`@import * from ...`)', () => {
    it('imports all blocks from a namespace import', () => {
      const exports = makeExportsWithBlock('/dep.ecss', 'Button');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      const ast = sheet([]);
      const imports = [
        {
          decl: {
            kind: 'namespace' as const,
            specifiers: [],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      const scope = buildFileScope(ast, imports, exportsByPath);
      expect(scope.importedBlocks.has('Button')).toBe(true);
      expect(scope.importedBlocks.get('Button')!.originalName).toBe('Button');
    });

    it('imports consts from a namespace import', () => {
      const exports = makeExportsWithConst('/dep.ecss', '--primary');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      const ast = sheet([]);
      const imports = [
        {
          decl: {
            kind: 'namespace' as const,
            specifiers: [],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      const scope = buildFileScope(ast, imports, exportsByPath);
      expect(scope.importedConsts.has('--primary')).toBe(true);
    });
  });

  describe('named imports (`@import { X } from ...`)', () => {
    it('imports a named block', () => {
      const exports = makeExportsWithBlock('/dep.ecss', 'Button');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      const ast = sheet([]);
      const imports = [
        {
          decl: {
            kind: 'named' as const,
            specifiers: [{ imported: 'Button', local: 'Button', span: SPAN }],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      const scope = buildFileScope(ast, imports, exportsByPath);
      expect(scope.importedBlocks.has('Button')).toBe(true);
    });

    it('renames an imported block with `as`', () => {
      const exports = makeExportsWithBlock('/dep.ecss', 'Button');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      const ast = sheet([]);
      const imports = [
        {
          decl: {
            kind: 'named' as const,
            specifiers: [{ imported: 'Button', local: 'Btn', span: SPAN }],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      const scope = buildFileScope(ast, imports, exportsByPath);
      expect(scope.importedBlocks.has('Btn')).toBe(true);
      expect(scope.importedBlocks.has('Button')).toBe(false);
      expect(scope.importedBlocks.get('Btn')!.originalName).toBe('Button');
    });

    it('throws when importing a non-existent name', () => {
      const exports = makeExportsWithBlock('/dep.ecss', 'Button');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      const ast = sheet([]);
      const imports = [
        {
          decl: {
            kind: 'named' as const,
            specifiers: [
              { imported: 'NonExistent', local: 'NonExistent', span: SPAN },
            ],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      expect(() => buildFileScope(ast, imports, exportsByPath)).toThrow(
        ScopeError,
      );
    });
  });

  describe('conflict detection', () => {
    it('throws when an imported name conflicts with a local block', () => {
      const exports = makeExportsWithBlock('/dep.ecss', 'Button');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      // Local file also defines 'Button'
      const ast = sheet([blockRule(block({ name: 'Button' }))]);
      const imports = [
        {
          decl: {
            kind: 'namespace' as const,
            specifiers: [],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      expect(() => buildFileScope(ast, imports, exportsByPath)).toThrow(
        ScopeError,
      );
    });

    it('resolves a conflict by using `as` to rename the import', () => {
      const exports = makeExportsWithBlock('/dep.ecss', 'Button');
      const exportsByPath = new Map([['/dep.ecss', exports]]);

      // Local file defines 'Button' but import uses a different local name
      const ast = sheet([blockRule(block({ name: 'Button' }))]);
      const imports = [
        {
          decl: {
            kind: 'named' as const,
            specifiers: [
              { imported: 'Button', local: 'DepButton', span: SPAN },
            ],
            source: './dep.ecss',
            span: SPAN,
          },
          absPath: '/dep.ecss',
          jsSpecifier: './dep.ecss',
        },
      ];

      // Should not throw — 'DepButton' is the local name, 'Button' is defined locally
      const scope = buildFileScope(ast, imports, exportsByPath);
      expect(scope.importedBlocks.has('DepButton')).toBe(true);
    });

    it('throws when the same local name is imported from two sources', () => {
      const exports1 = makeExportsWithBlock('/dep1.ecss', 'Button');
      const exports2 = makeExportsWithBlock('/dep2.ecss', 'Button');
      const exportsByPath = new Map([
        ['/dep1.ecss', exports1],
        ['/dep2.ecss', exports2],
      ]);

      const ast = sheet([]);
      const imports = [
        {
          decl: {
            kind: 'namespace' as const,
            specifiers: [],
            source: './dep1.ecss',
            span: SPAN,
          },
          absPath: '/dep1.ecss',
          jsSpecifier: './dep1.ecss',
        },
        {
          decl: {
            kind: 'namespace' as const,
            specifiers: [],
            source: './dep2.ecss',
            span: SPAN,
          },
          absPath: '/dep2.ecss',
          jsSpecifier: './dep2.ecss',
        },
      ];

      expect(() => buildFileScope(ast, imports, exportsByPath)).toThrow(
        ScopeError,
      );
    });
  });
});
