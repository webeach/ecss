import {
  analyze,
  SemanticError,
  type BlockItem,
  type ConstDecl,
  type EcssStylesheet,
  type ImportDecl,
} from '@ecss/compiler';
import type { LanguageService as CssLanguageService } from 'vscode-css-languageservice';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  CompletionItemKind,
  DiagnosticSeverity,
  MarkupKind,
  SymbolKind,
  TextEdit,
  type CompletionItem,
  type Diagnostic,
  type DocumentSymbol,
  type Position,
  type Range,
} from 'vscode-languageserver-types';

import { findEnclosingBlock, spanToRange, walkItems } from './ast-utils';
import { ECSS_AT_KEYWORDS, PRIMITIVE_TYPES } from './completion-data';
import {
  buildBlockHover,
  buildConstHover,
  buildElementHover,
  buildEnumHover,
  buildParamHover,
  paramRangeAtCursor,
  paramTypeLabel,
} from './hover-builders';
import { buildSymbols, resolveEnumValues } from './symbols';
import { escapeRegex, getWordAt, lineUpTo } from './text-utils';
import type {
  CachedDoc,
  DocSymbols,
  LanguageService,
  LanguageServiceOptions,
} from './types';

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as nodePath from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Hover,
  LanguageService,
  LanguageServiceOptions,
  Location,
  ParseFn,
  Position,
  Range,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

// ElementDecl is not exported from @ecss/compiler — extract it from BlockItem
type ElementDecl = Extract<BlockItem, { kind: 'element' }>['element'];

// ─── Internal ─────────────────────────────────────────────────────────────────

function makeCssServiceLoader(): () => CssLanguageService | null {
  let _cssService: CssLanguageService | null = null;

  return function getCssService(): CssLanguageService | null {
    if (_cssService) {
      return _cssService;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getCSSLanguageService } =
        require('vscode-css-languageservice') as typeof import('vscode-css-languageservice');
      _cssService = getCSSLanguageService();
      return _cssService;
    } catch {
      return null;
    }
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function createLanguageService(
  options: LanguageServiceOptions,
): LanguageService {
  const parse = options.parse;
  const getCssService = makeCssServiceLoader();

  const cache = new Map<string, CachedDoc>();
  let projectRoot: string | null = options.projectRoot ?? null;
  let config = options.config ?? {};
  // Synthetic namespace imports injected into every file's scope — the LS
  // equivalent of the compiler injecting `config.globalImports` as
  // `@import * from <global>` into every module.
  let globalImportDecls: ImportDecl[] = [];

  computeGlobalImports();

  // ── Import resolution ──────────────────────────────────────────────────────

  function applyAliases(source: string): string {
    const aliases = config.aliases;
    if (!aliases || !projectRoot) {
      return source;
    }
    for (const [pattern, target] of Object.entries(aliases)) {
      if (pattern.endsWith('/*')) {
        const prefix = pattern.slice(0, -2);
        if (source === prefix || source.startsWith(prefix + '/')) {
          const rest = source.slice(prefix.length);
          const rawTarget = target.endsWith('/*')
            ? target.slice(0, -2) + rest
            : target + rest;
          return nodePath.resolve(projectRoot, rawTarget);
        }
      } else if (source === pattern) {
        return nodePath.resolve(projectRoot, target);
      }
    }
    return source;
  }

  function resolveImportUri(fromUri: string, source: string): string | null {
    try {
      const dealiased = applyAliases(source);
      const base = nodePath.isAbsolute(dealiased)
        ? dealiased
        : nodePath.resolve(nodePath.dirname(fileURLToPath(fromUri)), dealiased);
      const candidates = base.endsWith('.ecss')
        ? [base, nodePath.join(base.slice(0, -5), 'index.ecss')]
        : [base, base + '.ecss', nodePath.join(base, 'index.ecss')];
      for (const c of candidates) {
        if (existsSync(c)) {
          return pathToFileURL(c).toString();
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  function computeGlobalImports(): void {
    const specifiers = config.globalImports;
    const root = projectRoot;
    if (!specifiers || !root) {
      globalImportDecls = [];
      return;
    }

    globalImportDecls = specifiers.map(
      (specifier): ImportDecl => ({
        kind: 'namespace',
        source: nodePath.resolve(root, specifier),
        span: { column: 0, endColumn: 0, endLine: 0, line: 0 },
        specifiers: [],
      }),
    );
  }

  /**
   * Global imports applicable to `fromUri`, excluding the file itself — a global
   * file must not import itself (mirrors the compiler's self-injection guard).
   */
  function globalImportsFor(fromUri: string): ImportDecl[] {
    if (globalImportDecls.length === 0) {
      return globalImportDecls;
    }
    const fromPath = fileURLToPath(fromUri);

    return globalImportDecls.filter((decl) => decl.source !== fromPath);
  }

  /** Top-level symbols contributed by `globalImports` (merged across files). */
  function getGlobalSymbols(fromUri: string): DocSymbols {
    const merged: DocSymbols = {
      blocks: new Map(),
      enums: new Map(),
      topConsts: new Map(),
    };

    for (const decl of globalImportsFor(fromUri)) {
      const sourceUri = resolveImportUri(fromUri, decl.source);
      if (!sourceUri) {
        continue;
      }
      const sourceCached = getOrParseUri(sourceUri);
      if (!sourceCached) {
        continue;
      }
      for (const [name, value] of sourceCached.symbols.blocks) {
        merged.blocks.set(name, value);
      }
      for (const [name, value] of sourceCached.symbols.enums) {
        merged.enums.set(name, value);
      }
      for (const [name, value] of sourceCached.symbols.topConsts) {
        merged.topConsts.set(name, value);
      }
    }

    return merged;
  }

  function getOrParseUri(uri: string): CachedDoc | null {
    const existing = cache.get(uri);
    if (existing) {
      return existing;
    }
    try {
      const source = readFileSync(fileURLToPath(uri), 'utf-8');
      const ast = parse(source);
      const { symbols, imports } = buildSymbols(ast);
      const doc: CachedDoc = { ast, symbols, imports, version: -1 };
      cache.set(uri, doc);
      return doc;
    } catch {
      return null;
    }
  }

  interface ImportedLookup {
    symbols: DocSymbols;
    originalName: string;
    sourceUri: string;
  }

  function lookupInImports(
    localName: string,
    cached: CachedDoc,
    fromUri: string,
  ): ImportedLookup | null {
    for (const imp of [...cached.imports, ...globalImportsFor(fromUri)]) {
      const sourceUri = resolveImportUri(fromUri, imp.source);
      if (!sourceUri) {
        continue;
      }
      const sourceCached = getOrParseUri(sourceUri);
      if (!sourceCached) {
        continue;
      }
      if (imp.kind === 'namespace') {
        const { symbols } = sourceCached;
        if (
          symbols.enums.has(localName) ||
          symbols.blocks.has(localName) ||
          symbols.topConsts.has(localName)
        ) {
          return { symbols, originalName: localName, sourceUri };
        }
      } else {
        const spec = imp.specifiers.find(
          (specifier) => specifier.local === localName,
        );
        if (spec) {
          return {
            symbols: sourceCached.symbols,
            originalName: spec.imported,
            sourceUri,
          };
        }
      }
    }
    return null;
  }

  // ── Diagnostics ────────────────────────────────────────────────────────────

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function buildMinimalScope(imports: ImportDecl[], fromUri: string): any {
    const importedBlocks = new Map<string, object>();
    const importedEnums = new Map<string, object>();
    const importedConsts = new Map<string, object>();
    const importedBlockElements = new Map<string, Set<string>>();

    for (const imp of imports) {
      const sourceUri = resolveImportUri(fromUri, imp.source);
      if (!sourceUri) {
        continue;
      }
      const sourceCached = getOrParseUri(sourceUri);
      if (!sourceCached) {
        continue;
      }
      const sourceAbs = fileURLToPath(sourceUri);
      const { symbols } = sourceCached;

      const addEnum = (localName: string, originalName: string) => {
        const decl = symbols.enums.get(originalName);
        if (!decl) {
          return;
        }
        importedEnums.set(localName, {
          localName,
          originalName,
          sourceAbs,
          values: [...decl.values],
          decl,
        });
      };
      const addBlock = (localName: string, originalName: string) => {
        const decl = symbols.blocks.get(originalName);
        if (!decl) {
          return;
        }
        const inheritedParams = new Map<string, object>();
        for (const param of decl.params) {
          inheritedParams.set(param.name, {
            decl: param,
            sourceBlock: originalName,
          });
        }
        importedBlocks.set(localName, {
          localName,
          originalName,
          sourceAbs,
          resolvedBlock: null,
          blockDecl: decl,
          inheritedParams,
        });
        const elemNames = new Set<string>();
        walkItems(decl.body, -1, (item) => {
          if (item.kind === 'element' && item.element) {
            elemNames.add(item.element.name);
          }
        });
        importedBlockElements.set(localName, elemNames);
      };
      const addConst = (localName: string, originalName: string) => {
        const decl = symbols.topConsts.get(originalName);
        if (!decl) {
          return;
        }
        importedConsts.set(localName, {
          localName,
          originalName,
          sourceAbs,
          decl,
        });
      };

      if (imp.kind === 'namespace') {
        for (const [name] of symbols.enums) {
          addEnum(name, name);
        }
        for (const [name] of symbols.blocks) {
          addBlock(name, name);
        }
        for (const [name] of symbols.topConsts) {
          addConst(name, name);
        }
      } else {
        for (const spec of imp.specifiers) {
          addEnum(spec.local, spec.imported);
          addBlock(spec.local, spec.imported);
          addConst(spec.local, spec.imported);
        }
      }
    }
    return {
      importedBlocks,
      importedEnums,
      importedConsts,
      importedBlockElements,
    };
  }

  function runSemanticAnalysis(
    ast: EcssStylesheet,
    imports: ImportDecl[],
    uri: string,
  ): Diagnostic[] {
    try {
      const allImports = [...globalImportsFor(uri), ...imports];
      const scope =
        allImports.length > 0 ? buildMinimalScope(allImports, uri) : undefined;
      analyze(ast as never, scope);
      return [];
    } catch (err: unknown) {
      if (!(err instanceof SemanticError)) {
        return [];
      }
      const range: Range = err.span
        ? spanToRange(err.span)
        : { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
      const message = err.span
        ? err.message.replace(/^\[\d+:\d+\]\s*/, '')
        : err.message;
      return [
        { range, message, severity: DiagnosticSeverity.Error, source: 'ecss' },
      ];
    }
  }

  function checkImports(imports: ImportDecl[], fromUri: string): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    for (const imp of imports) {
      const sourceUri = resolveImportUri(fromUri, imp.source);
      if (!sourceUri) {
        diagnostics.push({
          range: spanToRange(imp.span),
          message: `Cannot resolve module '${imp.source}'`,
          severity: DiagnosticSeverity.Error,
          source: 'ecss',
        });
        continue;
      }
      if (imp.kind === 'namespace' || imp.specifiers.length === 0) {
        continue;
      }
      const sourceCached = getOrParseUri(sourceUri);
      if (!sourceCached) {
        continue;
      }
      const { symbols } = sourceCached;
      for (const spec of imp.specifiers) {
        const exists =
          symbols.enums.has(spec.imported) ||
          symbols.blocks.has(spec.imported) ||
          symbols.topConsts.has(spec.imported);
        if (!exists) {
          diagnostics.push({
            range: spanToRange(spec.span),
            message: `'${spec.imported}' is not exported from '${imp.source}'`,
            severity: DiagnosticSeverity.Error,
            source: 'ecss',
          });
        }
      }
    }
    return diagnostics;
  }

  // ── Completion helpers ─────────────────────────────────────────────────────

  function getExportedSymbols(
    symbols: DocSymbols,
    exclude: string[] = [],
  ): CompletionItem[] {
    const items: CompletionItem[] = [];
    for (const [name, decl] of symbols.enums) {
      if (!exclude.includes(name)) {
        items.push({
          label: name,
          kind: CompletionItemKind.Enum,
          detail: '@enum',
          documentation: decl.docComment ?? undefined,
        });
      }
    }
    for (const [name, decl] of symbols.blocks) {
      if (!exclude.includes(name)) {
        items.push({
          label: name,
          kind: CompletionItemKind.Class,
          detail: '@block',
          documentation: decl.docComment ?? undefined,
        });
      }
    }
    for (const [name, decl] of symbols.topConsts) {
      if (!exclude.includes(name)) {
        items.push({
          label: name,
          kind: CompletionItemKind.Constant,
          detail: `@const ${decl.valueType}`,
        });
      }
    }
    return items;
  }

  function appendDirEntries(
    absDir: string,
    pathPrefix: string,
    replaceRange: Range,
    items: CompletionItem[],
  ): void {
    try {
      const entries = readdirSync(absDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') {
          continue;
        }
        if (entry.isDirectory()) {
          const newPath = pathPrefix + entry.name + '/';
          items.push({
            label: newPath,
            kind: CompletionItemKind.Folder,
            textEdit: TextEdit.replace(replaceRange, newPath),
            command: {
              title: 'Trigger Suggest',
              command: 'editor.action.triggerSuggest',
            },
          });
        } else if (entry.name.endsWith('.ecss')) {
          const nameNoExt = pathPrefix + entry.name.slice(0, -5);
          items.push({
            label: pathPrefix + entry.name,
            kind: CompletionItemKind.File,
            textEdit: TextEdit.replace(replaceRange, nameNoExt),
          });
        }
      }
    } catch {
      /* inaccessible directory */
    }
  }

  function getPathCompletions(
    partial: string,
    fromUri: string,
    replaceRange: Range,
  ): CompletionItem[] {
    const items: CompletionItem[] = [];
    const aliases = config.aliases ?? {};
    try {
      const fromDir = nodePath.dirname(fileURLToPath(fromUri));
      for (const [pattern, target] of Object.entries(aliases)) {
        const aliasBase = pattern.endsWith('/*')
          ? pattern.slice(0, -2)
          : pattern;
        const targetBase = target.endsWith('/*') ? target.slice(0, -2) : target;
        const absTarget = nodePath.resolve(projectRoot ?? fromDir, targetBase);
        if (partial.startsWith(aliasBase + '/')) {
          const rest = partial.slice(aliasBase.length + 1);
          const lastSlash = rest.lastIndexOf('/');
          const subDir = lastSlash >= 0 ? rest.slice(0, lastSlash + 1) : '';
          appendDirEntries(
            nodePath.join(absTarget, subDir),
            aliasBase + '/' + subDir,
            replaceRange,
            items,
          );
          return items;
        }
        if (partial === '' || aliasBase.startsWith(partial)) {
          items.push({
            label: aliasBase + '/',
            kind: CompletionItemKind.Folder,
            detail: `alias → ${target}`,
            textEdit: TextEdit.replace(replaceRange, aliasBase + '/'),
            command: {
              title: 'Trigger Suggest',
              command: 'editor.action.triggerSuggest',
            },
          });
        }
      }
      if (
        partial === '' ||
        partial.startsWith('.') ||
        partial.startsWith('/')
      ) {
        const lastSlash = partial.lastIndexOf('/');
        const dirPart = lastSlash >= 0 ? partial.slice(0, lastSlash + 1) : '';
        const absDir = nodePath.resolve(fromDir, dirPart || '.');
        appendDirEntries(absDir, dirPart, replaceRange, items);
      }
    } catch {
      /* ignore */
    }
    return items;
  }

  // ── Public methods ─────────────────────────────────────────────────────────

  function getDiagnostics(uri: string, source: string): Diagnostic[] {
    try {
      const ast = parse(source);
      const { symbols, imports } = buildSymbols(ast);
      // Always update cache with the freshly parsed AST — even when there are
      // semantic errors below. This keeps hover/completion working while the user
      // is actively editing.
      cache.set(uri, {
        ast,
        symbols,
        imports,
        version: cache.get(uri)?.version ?? -1,
      });
      const importDiags = checkImports(imports, uri);
      const semanticDiags =
        importDiags.length === 0 ? runSemanticAnalysis(ast, imports, uri) : [];
      return [...importDiags, ...semanticDiags];
    } catch (err: unknown) {
      // Parse error — do NOT delete the cache. Keep the last valid AST so that
      // hover/completion/definition continue working on the previous valid state.
      const msg = err instanceof Error ? err.message : String(err);
      const match = msg.match(/^\[(\d+):(\d+)\]\s*(.+)$/s);
      if (match) {
        const line = Math.max(0, parseInt(match[1], 10) - 1);
        const character = Math.max(0, parseInt(match[2], 10) - 1);
        return [
          {
            range: {
              start: { line, character },
              end: { line, character: character + 1 },
            },
            message: match[3],
            severity: DiagnosticSeverity.Error,
            source: 'ecss',
          },
        ];
      }
      return [
        {
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: 1 },
          },
          message: msg,
          severity: DiagnosticSeverity.Error,
          source: 'ecss',
        },
      ];
    }
  }

  function getHover(uri: string, source: string, position: Position) {
    const cached = cache.get(uri);
    if (!cached) {
      return null;
    }
    const { ast, symbols } = cached;
    const word = getWordAt(source, position);
    if (!word) {
      return null;
    }
    const line0 = position.line;

    if (word.startsWith('--')) {
      const block = findEnclosingBlock(ast, line0);
      if (block) {
        const param = block.params.find((bp) => bp.name === word);
        if (param) {
          return {
            contents: {
              kind: MarkupKind.Markdown,
              value: buildParamHover(param, symbols),
            },
            range: paramRangeAtCursor(source, position, word),
          };
        }
        let foundConst: ConstDecl | undefined;
        walkItems(block.body, line0, (item) => {
          if (
            !foundConst &&
            item.kind === 'const' &&
            item.constDecl?.name === word
          ) {
            foundConst = item.constDecl;
          }
        });
        if (foundConst) {
          return {
            contents: {
              kind: MarkupKind.Markdown,
              value: buildConstHover(foundConst),
            },
          };
        }
      }
      const topConst = symbols.topConsts.get(word);
      if (topConst) {
        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: buildConstHover(topConst),
          },
        };
      }
      const importedConst = lookupInImports(word, cached, uri);
      if (importedConst) {
        const c = importedConst.symbols.topConsts.get(
          importedConst.originalName,
        );
        if (c) {
          return {
            contents: { kind: MarkupKind.Markdown, value: buildConstHover(c) },
          };
        }
      }
      return null;
    }

    if (/^[A-Z][A-Za-z0-9]*$/.test(word)) {
      const enumDecl = symbols.enums.get(word);
      if (enumDecl) {
        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: buildEnumHover(enumDecl, symbols),
          },
        };
      }
      const blockDecl = symbols.blocks.get(word);
      if (blockDecl) {
        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: buildBlockHover(blockDecl),
          },
        };
      }
      for (const blk of symbols.blocks.values()) {
        let found: ElementDecl | undefined;
        walkItems(blk.body, -1, (item) => {
          if (
            !found &&
            item.kind === 'element' &&
            item.element?.name === word
          ) {
            found = item.element;
          }
        });
        if (found) {
          return {
            contents: {
              kind: MarkupKind.Markdown,
              value: buildElementHover(found),
            },
          };
        }
      }
      const imported = lookupInImports(word, cached, uri);
      if (imported) {
        const { symbols: impSymbols, originalName } = imported;
        const impEnum = impSymbols.enums.get(originalName);
        if (impEnum) {
          return {
            contents: {
              kind: MarkupKind.Markdown,
              value: buildEnumHover(impEnum, impSymbols),
            },
          };
        }
        const impBlock = impSymbols.blocks.get(originalName);
        if (impBlock) {
          return {
            contents: {
              kind: MarkupKind.Markdown,
              value: buildBlockHover(impBlock),
            },
          };
        }
      }
      return null;
    }

    // CSS fallback
    try {
      const svc = getCssService();
      if (!svc) {
        return null;
      }
      const doc = TextDocument.create(uri, 'css', 0, source);
      const stylesheet = svc.parseStylesheet(doc);
      return (
        svc.doHover(doc, position, stylesheet, {
          documentation: true,
          references: true,
        }) ?? null
      );
    } catch {
      return null;
    }
  }

  function getDefinition(uri: string, source: string, position: Position) {
    const cached = cache.get(uri);
    if (!cached) {
      return null;
    }
    const { ast, symbols } = cached;
    const word = getWordAt(source, position);
    if (!word) {
      return null;
    }
    const line0 = position.line;

    if (word.startsWith('--')) {
      const block = findEnclosingBlock(ast, line0);
      if (block) {
        const param = block.params.find((bp) => bp.name === word);
        if (param) {
          return { uri, range: spanToRange(param.span) };
        }
        let foundConst: ConstDecl | undefined;
        walkItems(block.body, line0, (item) => {
          if (
            !foundConst &&
            item.kind === 'const' &&
            item.constDecl?.name === word
          ) {
            foundConst = item.constDecl;
          }
        });
        if (foundConst) {
          return { uri, range: spanToRange(foundConst.span) };
        }
      }
      const topConst = symbols.topConsts.get(word);
      if (topConst) {
        return { uri, range: spanToRange(topConst.span) };
      }
      const importedConst = lookupInImports(word, cached, uri);
      if (importedConst) {
        const c = importedConst.symbols.topConsts.get(
          importedConst.originalName,
        );
        if (c) {
          return { uri: importedConst.sourceUri, range: spanToRange(c.span) };
        }
      }
      return null;
    }

    if (/^[A-Z][A-Za-z0-9]*$/.test(word)) {
      const enumDecl = symbols.enums.get(word);
      if (enumDecl) {
        return { uri, range: spanToRange(enumDecl.span) };
      }
      const blockDecl = symbols.blocks.get(word);
      if (blockDecl) {
        return { uri, range: spanToRange(blockDecl.span) };
      }
      for (const blk of symbols.blocks.values()) {
        let found: ElementDecl | undefined;
        walkItems(blk.body, -1, (item) => {
          if (
            !found &&
            item.kind === 'element' &&
            item.element?.name === word
          ) {
            found = item.element;
          }
        });
        if (found) {
          return { uri, range: spanToRange(found.span) };
        }
      }
      const imported = lookupInImports(word, cached, uri);
      if (imported) {
        const { symbols: impSymbols, originalName, sourceUri } = imported;
        const impEnum = impSymbols.enums.get(originalName);
        if (impEnum) {
          return { uri: sourceUri, range: spanToRange(impEnum.span) };
        }
        const impBlock = impSymbols.blocks.get(originalName);
        if (impBlock) {
          return { uri: sourceUri, range: spanToRange(impBlock.span) };
        }
      }
    }
    return null;
  }

  function getReferences(uri: string, source: string, position: Position) {
    const cached = cache.get(uri);
    if (!cached) {
      return [];
    }
    const word = getWordAt(source, position);
    if (!word) {
      return [];
    }
    const lines = source.split('\n');
    const locations: { uri: string; range: Range }[] = [];
    const pattern = new RegExp(`\\b${escapeRegex(word)}\\b`, 'g');
    lines.forEach((line, lineIndex) => {
      let execMatch: RegExpExecArray | null;
      pattern.lastIndex = 0;
      while ((execMatch = pattern.exec(line)) !== null) {
        locations.push({
          uri,
          range: {
            start: { line: lineIndex, character: execMatch.index },
            end: { line: lineIndex, character: execMatch.index + word.length },
          },
        });
      }
    });
    return locations;
  }

  function getCompletions(
    uri: string,
    source: string,
    position: Position,
  ): CompletionItem[] {
    const cached = cache.get(uri);
    const prefix = lineUpTo(source, position);

    if (/(@)[\w]*$/.test(prefix)) {
      return ECSS_AT_KEYWORDS;
    }
    if (!cached) {
      return [];
    }

    const { ast } = cached;
    const line0 = position.line;
    // Merge globalImports symbols so global consts/enums/blocks complete
    // everywhere (the file's own symbols win on name collisions).
    const globalSymbols = getGlobalSymbols(uri);
    const symbols: DocSymbols = {
      blocks: new Map([...globalSymbols.blocks, ...cached.symbols.blocks]),
      enums: new Map([...globalSymbols.enums, ...cached.symbols.enums]),
      topConsts: new Map([
        ...globalSymbols.topConsts,
        ...cached.symbols.topConsts,
      ]),
    };

    if (/\bextends\s+\w*$/.test(prefix)) {
      return [
        ...[...symbols.blocks.keys()].map((name) => ({
          label: name,
          kind: CompletionItemKind.Class,
          detail: '@block',
        })),
        ...[...symbols.enums.keys()].map((name) => ({
          label: name,
          kind: CompletionItemKind.Enum,
          detail: '@enum',
        })),
      ];
    }

    if (/@external\s+[\w.]*$/.test(prefix)) {
      const items: CompletionItem[] = [];
      for (const [name, blk] of symbols.blocks) {
        items.push({
          label: name,
          kind: CompletionItemKind.Class,
          detail: '@block',
        });
        for (const item of blk.body) {
          if (item.kind === 'element' && item.element) {
            items.push({
              label: `${name}.${item.element.name}`,
              kind: CompletionItemKind.Field,
              detail: '@block.@element',
            });
          }
        }
      }
      return items;
    }

    if (/@(?:param|const)\s+--[\w-]+\??\s+\w*$/.test(prefix)) {
      return [
        ...PRIMITIVE_TYPES,
        ...[...symbols.enums.keys()].map((name) => ({
          label: name,
          kind: CompletionItemKind.Enum,
          detail: '@enum type',
        })),
      ];
    }

    const cmpMatch = prefix.match(/(--([\w-]+))\s*(?:==|!=)\s*"?(\w*)$/);
    if (cmpMatch) {
      const paramName = cmpMatch[1];
      const block = findEnclosingBlock(ast, line0);
      if (block) {
        const param = block.params.find((bp) => bp.name === paramName);
        if (param?.paramType === 'enum' && param.enumName) {
          return resolveEnumValues(param.enumName, symbols).map((value) => ({
            label: `"${value}"`,
            kind: CompletionItemKind.EnumMember,
            insertText: `"${value}"`,
          }));
        }
      }
      return [];
    }

    const importFromMatch = prefix.match(
      /@import\s*(?:\{[^}]*\}|\*)\s*from\s*(['"])([^'"]*?)$/,
    );
    if (importFromMatch) {
      const quoteChar = importFromMatch[1];
      const partialPath = importFromMatch[2];
      const quoteIndex = prefix.lastIndexOf(quoteChar);
      const replaceRange: Range = {
        start: { line: position.line, character: quoteIndex + 1 },
        end: position,
      };
      return getPathCompletions(partialPath, uri, replaceRange);
    }

    const importSpecMatch = prefix.match(/@import\s*\{([^}]*)$/);
    if (importSpecMatch) {
      const fullLine = source.split('\n')[line0] ?? '';
      const fromMatch = fullLine.match(/from\s*['"]([^'"]+)['"]/);
      if (fromMatch) {
        const sourceUri = resolveImportUri(uri, fromMatch[1]);
        if (sourceUri) {
          const sourceCached = getOrParseUri(sourceUri);
          if (sourceCached) {
            const alreadyImported = importSpecMatch[1]
              .split(',')
              .map((value) =>
                value
                  .trim()
                  .split(/\s+as\s+/)[0]
                  .trim(),
              )
              .filter(Boolean);
            return getExportedSymbols(sourceCached.symbols, alreadyImported);
          }
        }
      }
      return [];
    }

    if (/--[\w-]*$/.test(prefix)) {
      const items: CompletionItem[] = [];
      const block = findEnclosingBlock(ast, line0);
      if (block) {
        for (const blockParam of block.params) {
          items.push({
            label: blockParam.name,
            kind: CompletionItemKind.Variable,
            detail: `${paramTypeLabel(blockParam)}${blockParam.optional ? '?' : ''}`,
            documentation: blockParam.docComment ?? undefined,
          });
        }
        walkItems(block.body, line0, (item) => {
          if (item.kind === 'const' && item.constDecl) {
            items.push({
              label: item.constDecl.name,
              kind: CompletionItemKind.Constant,
              detail: `const ${item.constDecl.valueType}`,
            });
          }
        });
      }
      for (const [name, c] of symbols.topConsts) {
        if (!items.some((i) => i.label === name)) {
          items.push({
            label: name,
            kind: CompletionItemKind.Constant,
            detail: `const ${c.valueType}`,
          });
        }
      }
      return items;
    }

    // CSS property fallback
    try {
      const svc = getCssService();
      if (!svc) {
        return [];
      }
      const doc = TextDocument.create(uri, 'css', 0, source);
      const stylesheet = svc.parseStylesheet(doc);
      const list = svc.doComplete(doc, position, stylesheet);
      return (list?.items ?? []) as CompletionItem[];
    } catch {
      return [];
    }
  }

  function getDocumentSymbols(uri: string): DocumentSymbol[] {
    const cached = cache.get(uri);
    if (!cached) {
      return [];
    }
    return cached.ast.rules.flatMap((rule): DocumentSymbol[] => {
      if (rule.kind === 'block' && rule.block) {
        const blk = rule.block;
        const children: DocumentSymbol[] = blk.params.map((blockParam) => ({
          name: blockParam.name,
          kind: SymbolKind.Variable,
          range: spanToRange(blockParam.span),
          selectionRange: spanToRange(blockParam.span),
        }));
        return [
          {
            name: blk.name,
            kind: SymbolKind.Class,
            range: spanToRange(blk.span),
            selectionRange: spanToRange(blk.span),
            children,
          },
        ];
      }
      if (rule.kind === 'enum' && rule.enumDecl) {
        const enumDecl = rule.enumDecl;
        return [
          {
            name: enumDecl.name,
            kind: SymbolKind.Enum,
            range: spanToRange(enumDecl.span),
            selectionRange: spanToRange(enumDecl.span),
          },
        ];
      }
      if (rule.kind === 'const' && rule.constDecl) {
        const c = rule.constDecl;
        return [
          {
            name: c.name,
            kind: SymbolKind.Constant,
            range: spanToRange(c.span),
            selectionRange: spanToRange(c.span),
          },
        ];
      }
      return [];
    });
  }

  function updateDocument(
    uri: string,
    source: string,
    version = 0,
  ): Diagnostic[] {
    const diagnostics = getDiagnostics(uri, source);
    const cached = cache.get(uri);
    if (cached) {
      cached.version = version;
    }
    return diagnostics;
  }

  function removeDocument(uri: string): void {
    cache.delete(uri);
  }

  function evictImportOnlyDocs(): void {
    // Import-only docs were parsed under the old aliases/root — drop them so
    // they get re-parsed lazily with the new resolution.
    for (const [uri, doc] of cache) {
      if (doc.version === -1) {
        cache.delete(uri);
      }
    }
  }

  function setProjectRoot(root: string): void {
    projectRoot = root;
    computeGlobalImports();
    evictImportOnlyDocs();
  }

  function updateConfig(newConfig: typeof config): void {
    config = newConfig;
    computeGlobalImports();
    evictImportOnlyDocs();
  }

  return {
    getDiagnostics,
    getCompletions,
    getHover,
    getDefinition,
    getReferences,
    getDocumentSymbols,
    updateDocument,
    removeDocument,
    setProjectRoot,
    updateConfig,
  };
}
