import { buildLineSourceMap, buildUniformSourceMap, vlq } from '../src';

const FILE = 'test/Source.ecss';

interface DecodedSegment {
  genCol: number;
  sourceColumn: number;
  sourceIndex: number;
  sourceLine: number;
}

function parseMap(mapJson: string): {
  mappings: string;
  sources: string[];
  sourcesContent: (string | null)[];
} {
  return JSON.parse(mapJson) as {
    mappings: string;
    sources: string[];
    sourcesContent: (string | null)[];
  };
}

function decodeVlq(segment: string, index: number): [number, number] {
  let result = 0;
  let multiplier = 1;
  let cursor = index;

  while (cursor < segment.length) {
    const digit = base64Value(segment[cursor]);
    cursor += 1;
    result += (digit % 32) * multiplier;
    multiplier *= 32;

    if (digit < 32) {
      const signed = result % 2 === 1 ? -Math.floor(result / 2) : result / 2;
      return [signed, cursor];
    }
  }

  throw new Error(`Unterminated VLQ segment: ${segment}`);
}

function decodeMappings(mappings: string): Array<DecodedSegment | null> {
  const lines = mappings.split(';');
  const decoded: Array<DecodedSegment | null> = [];
  let prevSourceLine = 0;
  let prevSourceColumn = 0;

  for (const line of lines) {
    if (!line) {
      decoded.push(null);
      continue;
    }

    let cursor = 0;
    const [genCol, afterGenCol] = decodeVlq(line, cursor);
    cursor = afterGenCol;
    const [sourceIndex, afterSourceIndex] = decodeVlq(line, cursor);
    cursor = afterSourceIndex;
    const [sourceLineDelta, afterSourceLine] = decodeVlq(line, cursor);
    cursor = afterSourceLine;
    const [sourceColumnDelta, afterSourceColumn] = decodeVlq(line, cursor);
    cursor = afterSourceColumn;

    expect(cursor).toBe(line.length);
    prevSourceLine += sourceLineDelta;
    prevSourceColumn += sourceColumnDelta;
    decoded.push({
      genCol,
      sourceColumn: prevSourceColumn,
      sourceIndex,
      sourceLine: prevSourceLine,
    });
  }

  return decoded;
}

function base64Value(char: string): number {
  const value =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(
      char,
    );
  if (value < 0) {
    throw new Error(`Invalid base64 character: ${char}`);
  }
  return value;
}

describe('sourcemap helpers', () => {
  it('encodes signed VLQ values, including values outside the 32-bit range', () => {
    const values = [0, 1, -1, 16, -16, 2 ** 31, -(2 ** 31), 2 ** 40];

    for (const value of values) {
      const encoded = vlq(value);
      const [decoded, cursor] = decodeVlq(encoded, 0);
      expect(cursor).toBe(encoded.length);
      expect(decoded).toBe(value);
    }
  });

  it('builds a line map with null gaps, negative deltas, and trailing fallback', () => {
    const map = parseMap(
      buildLineSourceMap(
        FILE,
        null,
        [
          { sourceColumn: 4, sourceLine: 10 },
          null,
          { sourceColumn: 2, sourceLine: 7 },
        ],
        5,
      ),
    );

    expect(map.sources).toEqual([FILE]);
    expect(map.sourcesContent).toEqual([null]);
    expect(decodeMappings(map.mappings)).toEqual([
      { genCol: 0, sourceColumn: 4, sourceIndex: 0, sourceLine: 10 },
      null,
      { genCol: 0, sourceColumn: 2, sourceIndex: 0, sourceLine: 7 },
      { genCol: 0, sourceColumn: 2, sourceIndex: 0, sourceLine: 7 },
      { genCol: 0, sourceColumn: 2, sourceIndex: 0, sourceLine: 7 },
    ]);
  });

  it('builds a uniform map from Vite-style 1-based lines', () => {
    const map = parseMap(
      buildUniformSourceMap(FILE, '@block Btn {}', { line: 9, column: 3 }, 2),
    );

    expect(map.sourcesContent).toEqual(['@block Btn {}']);
    expect(decodeMappings(map.mappings)).toEqual([
      { genCol: 0, sourceColumn: 3, sourceIndex: 0, sourceLine: 8 },
      { genCol: 0, sourceColumn: 3, sourceIndex: 0, sourceLine: 8 },
    ]);
  });

  it('rejects invalid generated line counts and mapping coordinates', () => {
    expect(() => vlq(1.5)).toThrow(RangeError);
    expect(() => vlq(Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    expect(() => buildLineSourceMap(FILE, null, [], -1)).toThrow(RangeError);
    expect(() =>
      buildLineSourceMap(FILE, null, [{ sourceColumn: 0, sourceLine: 1.5 }], 1),
    ).toThrow(RangeError);
    expect(() =>
      buildLineSourceMap(FILE, null, [{ sourceColumn: -1, sourceLine: 0 }], 1),
    ).toThrow(RangeError);
  });
});
