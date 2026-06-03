import { defineConfig } from '../src/config';

describe('defineConfig', () => {
  it('returns an object with all provided fields', () => {
    const result = defineConfig({ minifyNames: true, enableDebug: false });
    expect(result).toMatchObject({ minifyNames: true, enableDebug: false });
  });
});
