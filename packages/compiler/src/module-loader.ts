/**
 * Single-file loader with an in-memory parse cache.
 *
 * Each unique absolute path is parsed at most once per `ModuleLoader` instance.
 * Callers should create one loader per build invocation (or per Vite transform
 * call) so the cache stays fresh without manual invalidation.
 */

import type { ModuleHost } from './module-host';
import type { EcssStylesheet } from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface LoadedModule {
  absPath: string;
  ast: EcssStylesheet;
  source: string;
}

type Parser = (source: string) => EcssStylesheet;

// ─── Internal ─────────────────────────────────────────────────────────────────

// Lazy import so the parser isn't bundled into builds that don't need it.
let parseEcssAsyncCached: Parser | null = null;
let parseEcssSyncCached: Parser | null = null;

async function getParserAsync(): Promise<Parser> {
  if (parseEcssAsyncCached) {
    return parseEcssAsyncCached;
  }

  const parserModule = await import('@ecss/parser');
  parseEcssAsyncCached = parserModule.parseEcss as Parser;

  return parseEcssAsyncCached;
}

// Synchronous variant — used by the TypeScript plugin where async is not available.
function getParserSync(): Parser {
  if (parseEcssSyncCached) {
    return parseEcssSyncCached;
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const parserModule = require('@ecss/parser') as {
    parseEcss: Parser;
  };
  parseEcssSyncCached = parserModule.parseEcss;

  return parseEcssSyncCached;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** Synchronous module loader with in-memory cache keyed by absolute path. */
export class ModuleLoader {
  private readonly cache = new Map<string, LoadedModule>();
  private readonly host: ModuleHost;
  /**
   * Optional pre-loaded parser function injected by the caller. When present
   * it is used instead of `getParserSync()`, allowing callers that already
   * have an async-loaded parser (e.g. the Vite plugin) to avoid the
   * synchronous `require('@ecss/parser')` call — which does not work in
   * Node.js ESM contexts.
   */
  private readonly parseFn?: Parser;

  constructor(host: ModuleHost, parseFn?: Parser) {
    this.host = host;
    this.parseFn = parseFn;
  }

  /** Invalidate all cached entries. */
  public invalidateAll(): void {
    this.cache.clear();
  }

  /** Invalidate a single cached entry (useful for HMR). */
  public invalidate(absPath: string): void {
    this.cache.delete(absPath);
  }

  /**
   * Load and parse an ECSS file at `absPath`. Results are cached for the
   * lifetime of this loader instance so each file is parsed at most once.
   */
  public load(absPath: string): LoadedModule {
    return this.loadWith(absPath, this.parseFn ?? getParserSync());
  }

  /** Async variant — preferred when calling from an async context. */
  public async loadAsync(absPath: string): Promise<LoadedModule> {
    return this.loadWith(absPath, this.parseFn ?? (await getParserAsync()));
  }

  private loadWith(absPath: string, parse: Parser): LoadedModule {
    const cached = this.cache.get(absPath);

    if (cached) {
      return cached;
    }

    const source = this.host.readFile(absPath);
    const ast = parse(source);
    const entry: LoadedModule = { absPath, ast, source };

    this.cache.set(absPath, entry);

    return entry;
  }
}
