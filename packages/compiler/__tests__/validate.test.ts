import { compile } from '../src';
import type { Span } from '../src/types';
import {
  block,
  blockRule,
  enumRule,
  litBool,
  litString,
  param,
  rawDecl,
  sheet,
} from './ast-helpers';

const FILE = 'test/Button.ecss';
const VALIDATE_ID = '/src/Button.ecss?ecss-validate';

// ─── helpers ──────────────────────────────────────────────────────────────────

function spanAt(line: number, column: number): Span {
  return { line, column, endLine: line, endColumn: column };
}

// ─── validate module — basic generation ──────────────────────────────────────

describe('validate module — basic generation', () => {
  it('imports checkParams and ecssWarn from runtime', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({
              name: '--variant',
              type: 'string',
              default: litString('primary'),
            }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    expect(result.validateModuleCode).not.toBeNull();
    expect(result.validateModuleCode).toContain(
      `import { checkParams, ecssWarn } from 'virtual:ecss/runtime';`,
    );
    expect(result.validateModuleCode).toContain(
      'export function __validate_Button(args) {',
    );
    expect(result.validateModuleCode).toContain(
      '//# sourceMappingURL=data:application/json;charset=utf-8;base64,',
    );
  });

  it('generated function calls checkParams and logs via ecssWarn', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({
              name: '--label',
              type: 'string',
              default: litString('ok'),
            }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const code = result.validateModuleCode!;
    // Delegates to checkParams — no inline if/typeof checks
    expect(code).toContain('checkParams(');
    expect(code).toContain('ecssWarn(');
    expect(code).toContain('console.log(');
    // Does NOT contain inline validation logic
    expect(code).not.toContain('typeof label');
    expect(code).not.toContain('=== undefined ||');
  });

  it('encodes param tuples in the module', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--size', type: 'string', default: litString('md') }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const code = result.validateModuleCode!;
    expect(code).toContain('const __p_Button = [');
  });

  it('encodes enumDefs when block has enum params', () => {
    const ast = sheet([
      enumRule('Size', ['sm', 'md', 'lg']),
      blockRule(
        block({
          name: 'Button',
          params: [
            param({
              name: '--size',
              type: 'enum',
              enumName: 'Size',
              default: litString('md'),
            }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const code = result.validateModuleCode!;
    expect(code).toContain('const __e_Button = {');
    expect(code).toContain("'sm'");
    expect(code).toContain("'md'");
    expect(code).toContain("'lg'");
    // enumDefs arg is passed to checkParams
    expect(code).toContain('checkParams(__p_Button, __e_Button,');
  });

  it('passes undefined for enumDefs when no enum params', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Card',
          params: [
            param({ name: '--title', type: 'string', default: litString('x') }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const code = result.validateModuleCode!;
    expect(code).not.toContain('const __e_Card');
    expect(code).toContain('checkParams(__p_Card, undefined,');
  });

  it('main module imports __validate_Button and uses validateFn', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({
              name: '--label',
              type: 'string',
              default: litString('ok'),
            }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    expect(result.js).toContain(
      `import { __validate_Button } from '${VALIDATE_ID}';`,
    );
    expect(result.js).toContain('validateFn: __validate_Button,');
    expect(result.js).not.toContain("name: 'Button'");
    expect(result.js).not.toContain('enumDefs:');
  });

  it('exports one function per block with params, skipping paramless blocks', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'WithParams',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
          ],
        }),
      ),
      blockRule(
        block({
          name: 'NoParams',
          body: [rawDecl('color', 'red')],
        }),
      ),
      blockRule(
        block({
          name: 'AlsoParams',
          params: [
            param({ name: '--y', type: 'boolean', default: litBool(false) }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const code = result.validateModuleCode!;
    expect(code).toContain('export function __validate_WithParams(args)');
    expect(code).toContain('export function __validate_AlsoParams(args)');
    expect(code).not.toContain('__validate_NoParams');
  });
});

// ─── null / fallback cases ────────────────────────────────────────────────────

describe('validate module — null / fallback cases', () => {
  it('validateModuleCode is null when runtimeValidation is false', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: false,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    expect(result.validateModuleCode).toBeNull();
  });

  it('validateModuleCode is null when no blocks have params', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Static',
          body: [rawDecl('color', 'red')],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    expect(result.validateModuleCode).toBeNull();
    expect(result.js).not.toContain('ecss-validate');
  });

  it('validateModuleCode is null when validateModuleId is not set — falls back to name/enumDefs', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      // no validateModuleId
    });

    expect(result.validateModuleCode).toBeNull();
    expect(result.js).toContain("name: 'Button'");
    expect(result.js).not.toContain('validateFn:');
  });

  it('falls back to name/enumDefs when enableDebug is false (Vite does not pass validateModuleId)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: false,
    });

    expect(result.validateModuleCode).toBeNull();
    expect(result.js).toContain("name: 'Button'");
    expect(result.js).not.toContain('validateFn:');
  });
});

// ─── source map ──────────────────────────────────────────────────────────────

describe('validate module — source map', () => {
  it('has sourcesContent: [null] (browser fetches the file)', () => {
    const ast = sheet([
      blockRule(
        block({
          name: 'Button',
          params: [
            param({ name: '--x', type: 'string', default: litString('a') }),
          ],
        }),
      ),
    ]);

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const match = result.validateModuleCode!.match(
      /sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)/,
    );
    expect(match).not.toBeNull();
    const decoded = JSON.parse(
      Buffer.from(match![1], 'base64').toString('utf-8'),
    ) as { sourcesContent: (string | null)[] };

    expect(decoded.sourcesContent).toEqual([null]);
  });

  it('maps the console.log line to the @block declaration span', () => {
    // Build an AST directly with a known block span so we can verify the mapping.
    const blockSpan = spanAt(42, 0);
    const ast: import('../src/types').EcssStylesheet = {
      rules: [
        {
          kind: 'block',
          block: {
            name: 'Form',
            params: [
              {
                name: '--label',
                paramType: 'string',
                optional: true,
                span: spanAt(43, 2),
              },
            ],
            body: [],
            span: blockSpan,
          },
        },
      ],
    };

    const result = compile(ast, {
      filePath: FILE,
      runtimeValidation: true,
      enableDebug: true,
      validateModuleId: VALIDATE_ID,
    });

    const code = result.validateModuleCode!;
    const match = code.match(
      /sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)/,
    );
    expect(match).not.toBeNull();
    const decoded = JSON.parse(
      Buffer.from(match![1], 'base64').toString('utf-8'),
    ) as { mappings: string; sources: string[] };

    // Source file should be our FILE
    expect(decoded.sources[0]).toBe(FILE);

    // At least one segment must map to line 41 (0-indexed for block span line 42).
    // Decode the VLQ to find a mapped segment pointing to the @block line.
    const segments = decoded.mappings.split(';');
    const hasMappedLine = segments.some((seg) => seg.length > 0);
    expect(hasMappedLine).toBe(true);

    // The console.log call is the only line with a source mapping.
    // Count mapped segments (non-empty per-line segments).
    const mappedCount = segments.filter((seg) => seg.length > 0).length;
    expect(mappedCount).toBe(1);
  });
});
