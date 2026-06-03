import type {
  BlockDecl,
  ConstDecl,
  EcssStylesheet,
  EnumDecl,
  ImportDecl,
} from '@ecss/compiler';
import type { EcssConfigCache } from '@ecss/config';
import type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  Position,
  Range,
} from 'vscode-languageserver-types';

// ─── Types ───────────────────────────────────────────────────────────────────

export type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  Position,
  Range,
};

export interface CachedDoc {
  ast: EcssStylesheet;
  imports: ImportDecl[];
  symbols: DocSymbols;
  version: number;
}

export interface DocSymbols {
  blocks: Map<string, BlockDecl>;
  enums: Map<string, EnumDecl>;
  topConsts: Map<string, ConstDecl>;
}

export interface LanguageService {
  getCompletions(
    uri: string,
    source: string,
    position: Position,
  ): CompletionItem[];
  getDefinition(
    uri: string,
    source: string,
    position: Position,
  ): Location | null;
  getDiagnostics(uri: string, source: string): Diagnostic[];
  getDocumentSymbols(uri: string): DocumentSymbol[];
  getHover(uri: string, source: string, position: Position): Hover | null;
  getReferences(uri: string, source: string, position: Position): Location[];
  /** Remove a document from the cache (call after document close). */
  removeDocument(uri: string): void;
  /** Set the workspace root used to resolve `aliases` and `globalImports`. */
  setProjectRoot(projectRoot: string): void;
  /** Update the resolved project config (aliases, globalImports). */
  updateConfig(config: EcssConfigCache): void;
  /** Re-parse, update the cache and return fresh diagnostics (call after document change). */
  updateDocument(uri: string, source: string, version?: number): Diagnostic[];
}

export interface LanguageServiceOptions {
  config?: EcssConfigCache;
  /** Parser function — pass `parseEcss` from `@ecss/parser` or `@ecss/parser-wasm32-wasi`. */
  parse: ParseFn;
  projectRoot?: string;
}

/** Function that parses an ECSS source string into an AST. */
export type ParseFn = (source: string) => EcssStylesheet;
