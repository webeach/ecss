import { describe, expect, it } from 'vitest';

import { generateDts } from '../src';
import { block, blockRule, enumRule, param, sheet } from './ast-helpers';

describe('dts emitter edge cases', () => {
  it('escapes enum values as valid TypeScript string literal types', () => {
    const dts = generateDts(
      sheet([
        enumRule('Tone', ["it's", 'back\\slash', 'line\nbreak']),
        blockRule(
          block({
            name: 'Badge',
            params: [
              param({
                name: '--tone',
                type: 'enum',
                enumName: 'Tone',
                optional: true,
              }),
            ],
          }),
        ),
      ]),
      { filePath: 'test/Badge.ecss' },
    );

    expect(dts).toContain(
      "type _EnumTone = 'it\\'s' | 'back\\\\slash' | 'line\\nbreak';",
    );
  });

  it('emits never for empty enum unions instead of invalid syntax', () => {
    const dts = generateDts(
      sheet([
        enumRule('Empty', []),
        blockRule(
          block({
            name: 'Badge',
            params: [
              param({
                name: '--tone',
                type: 'enum',
                enumName: 'Empty',
                optional: true,
              }),
            ],
          }),
        ),
      ]),
      { filePath: 'test/Badge.ecss' },
    );

    expect(dts).toContain('type _EnumEmpty = never;');
  });

  it('quotes generated param property names that are not valid TypeScript identifiers', () => {
    const dts = generateDts(
      sheet([
        blockRule(
          block({
            name: 'Badge',
            params: [
              param({
                name: '--tone-1',
                type: 'string',
                optional: true,
              }),
            ],
          }),
        ),
      ]),
      { filePath: 'test/Badge.ecss' },
    );

    expect(dts).toContain("  'tone-1'?: string | null;");
  });
});
