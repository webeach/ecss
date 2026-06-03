import {
  defineConfig,
  loadConfig,
  readConfigCache,
  writeConfigCache,
} from '../src';

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BRAND = Symbol.for('ecss-config');

function tmp(): string {
  return mkdtempSync(join(tmpdir(), 'ecss-config-'));
}

describe('defineConfig', () => {
  it('returns the config object branded with the ecss-config symbol (object form)', () => {
    const cfg = defineConfig({ minifyNames: true, defaultAdapter: 'react' });
    expect(cfg.minifyNames).toBe(true);
    expect(cfg.defaultAdapter).toBe('react');
    expect(BRAND in (cfg as object)).toBe(true);
  });

  it('returns a branded function for the functional form', () => {
    const fn = defineConfig<{ command: string }>(({ command }) => ({
      enableDebug: command === 'build',
    }));
    expect(typeof fn).toBe('function');
    expect(BRAND in (fn as object)).toBe(true);
    expect(fn({ command: 'build' })).toEqual({ enableDebug: true });
    expect(fn({ command: 'serve' })).toEqual({ enableDebug: false });
  });
});

describe('config cache', () => {
  it('persists only aliases + globalImports and round-trips them', () => {
    const dir = tmp();
    try {
      writeConfigCache(dir, {
        aliases: { '#/*': './src/*' },
        globalImports: ['./tokens.ecss'],
        // these must NOT be persisted into the cache
        minifyNames: true,
        defaultAdapter: 'react',
      });
      expect(readConfigCache(dir)).toEqual({
        aliases: { '#/*': './src/*' },
        globalImports: ['./tokens.ecss'],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns null when no cache file exists', () => {
    const dir = tmp();
    try {
      expect(readConfigCache(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('loadConfig', () => {
  it('returns an empty config when no config file is present', async () => {
    const dir = tmp();
    try {
      expect(await loadConfig(dir)).toEqual({});
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('loads an object config exported via defineConfig', async () => {
    const dir = tmp();
    try {
      writeFileSync(
        join(dir, 'ecss.config.mjs'),
        `export default { [Symbol.for('ecss-config')]: true, minifyNames: true };\n`,
      );
      const cfg = await loadConfig(dir);
      expect(cfg.minifyNames).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves the functional form with the given env', async () => {
    const dir = tmp();
    try {
      writeFileSync(
        join(dir, 'ecss.config.mjs'),
        `const fn = (env) => ({ enableDebug: env.command === 'build' });\n` +
          `fn[Symbol.for('ecss-config')] = true;\n` +
          `export default fn;\n`,
      );
      expect(await loadConfig(dir, { command: 'build' })).toEqual({
        enableDebug: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('throws when the export did not go through defineConfig', async () => {
    const dir = tmp();
    try {
      writeFileSync(
        join(dir, 'ecss.config.mjs'),
        `export default { minifyNames: true };\n`,
      );
      await expect(loadConfig(dir)).rejects.toThrow(/defineConfig/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
