/**
 * Per-file scope: builds the set of all names visible inside an ECSS file
 * after applying its `@import` declarations, and validates:
 *
 *   - Named imports reference names that actually exist in the source module.
 *   - Two imports do not bind the same local name.
 *   - An imported local name does not conflict with a locally-defined name.
 *
 * The resulting `FileScope` is consumed by the cross-file linking pass
 * (`compileModule`) to resolve `extends`, `@external`, and `@const` var
 * references that span file boundaries.
 */

import type { ResolvedImport } from './module-graph';
import type {
  BlockDecl,
  ConstDecl,
  EnumDecl,
  EcssStylesheet,
  ParamDecl,
  ResolvedBlock,
} from './types';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * The cross-file visibility context for a single `.ecss` file.
 *
 * Contains all names imported from dependency modules with their resolved
 * metadata, ready to be consumed by the analysis, const-substitution, and
 * emit passes.
 */
export interface FileScope {
  /**
   * Combined set of block+element pairs visible from imports, for
   * `@external` validation.
   * Key: block local name → set of element names (empty set = block with no elements).
   */
  importedBlockElements: Map<string, Set<string>>;
  /** Imported blocks keyed by their **local** name in this file. */
  importedBlocks: Map<string, ImportedBlock>;
  /** Imported consts keyed by their **local** name in this file. */
  importedConsts: Map<string, ImportedConst>;
  /** Imported enums keyed by their **local** name in this file. */
  importedEnums: Map<string, ImportedEnum>;
}

/** One imported symbol's resolved metadata. */
export interface ImportedBlock {
  blockDecl: BlockDecl;
  /** Inherited params of this block from the source module's analysis pass. */
  inheritedParams: Map<string, { decl: ParamDecl; sourceBlock: string }>;
  localName: string;
  originalName: string;
  resolvedBlock: ResolvedBlock;
  sourceAbs: string;
}

export interface ImportedConst {
  decl: ConstDecl;
  localName: string;
  originalName: string;
  sourceAbs: string;
}

export interface ImportedEnum {
  decl: EnumDecl;
  localName: string;
  originalName: string;
  sourceAbs: string;
  values: string[];
}

/** Everything a processed module exports to its importers. */
export interface ModuleExports {
  absPath: string;
  /** Block declarations keyed by block name (for param lookup). */
  blockDecls: Map<string, BlockDecl>;
  /**
   * Transitive inherited-param maps from the analysis pass, keyed by block name.
   * Used by child modules that `extends` a block from this module to correctly
   * build their own `blockInheritedParams` (including the grandparent chain).
   */
  blockInheritedParams: Map<
    string,
    Map<string, { decl: ParamDecl; sourceBlock: string }>
  >;
  /** Original enum declarations keyed by enum name. */
  enumDecls: Map<string, EnumDecl>;
  /** Merged enum value lists keyed by enum name. */
  enumValues: Map<string, string[]>;
  /** Resolved blocks keyed by block name. */
  resolvedBlocks: Map<string, ResolvedBlock>;
  /** Top-level `@const` declarations keyed by const name (with `--` prefix). */
  topLevelConsts: Map<string, ConstDecl>;
}

/** Thrown when scope construction detects a naming conflict or invalid import. */
export class ScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScopeError';
  }
}

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Mutable accumulator threaded through every helper that fills the file scope.
 * Replaces the 9-positional-argument signatures of the previous design.
 */
interface ImportContext {
  exports: ModuleExports;
  importedBlockElements: Map<string, Set<string>>;
  importedBlocks: Map<string, ImportedBlock>;
  importedConsts: Map<string, ImportedConst>;
  importedEnums: Map<string, ImportedEnum>;
  localBlockNames: Set<string>;
  localConstNames: Set<string>;
  localEnumNames: Set<string>;
  sourceAbs: string;
}

function addBlock(
  localName: string,
  originalName: string,
  resolvedBlock: ResolvedBlock,
  blockDecl: BlockDecl,
  context: ImportContext,
): void {
  checkConflict({
    importedMap: context.importedBlocks,
    kind: 'block',
    localName,
    localNames: context.localBlockNames,
    sourceAbs: context.sourceAbs,
  });

  const inheritedParams =
    context.exports.blockInheritedParams.get(originalName) ??
    new Map<string, { decl: ParamDecl; sourceBlock: string }>();

  context.importedBlocks.set(localName, {
    blockDecl,
    inheritedParams,
    localName,
    originalName,
    resolvedBlock,
    sourceAbs: context.sourceAbs,
  });

  // Record element names for @external validation.
  const elementNames = new Set<string>(
    resolvedBlock.elements.map((element) => element.name),
  );
  context.importedBlockElements.set(localName, elementNames);
}

function addConst(
  localName: string,
  originalName: string,
  declaration: ConstDecl,
  context: ImportContext,
): void {
  checkConflict({
    importedMap: context.importedConsts,
    kind: 'const',
    localName,
    localNames: context.localConstNames,
    sourceAbs: context.sourceAbs,
  });

  context.importedConsts.set(localName, {
    decl: declaration,
    localName,
    originalName,
    sourceAbs: context.sourceAbs,
  });
}

function addEnum(
  localName: string,
  originalName: string,
  values: string[],
  declaration: EnumDecl,
  context: ImportContext,
): void {
  checkConflict({
    importedMap: context.importedEnums,
    kind: 'enum',
    localName,
    localNames: context.localEnumNames,
    sourceAbs: context.sourceAbs,
  });

  context.importedEnums.set(localName, {
    decl: declaration,
    localName,
    originalName,
    sourceAbs: context.sourceAbs,
    values,
  });
}

function checkConflict(params: {
  importedMap: Map<string, unknown>;
  kind: string;
  localName: string;
  localNames: Set<string>;
  sourceAbs: string;
}): void {
  const { importedMap, kind, localName, localNames, sourceAbs } = params;

  if (localNames.has(localName)) {
    throw new ScopeError(
      `Import conflict: '${localName}' is already defined locally in this file ` +
        `(imported ${kind} from '${sourceAbs}').`,
    );
  }

  if (importedMap.has(localName)) {
    const existing = importedMap.get(localName) as { sourceAbs: string };

    throw new ScopeError(
      `Import conflict: '${localName}' is already imported from '${existing.sourceAbs}' ` +
        `(duplicate import from '${sourceAbs}').`,
    );
  }
}

function importNamedSymbol(
  originalName: string,
  localName: string,
  context: ImportContext,
): void {
  // Try block first (PascalCase).
  const resolvedBlock = context.exports.resolvedBlocks.get(originalName);

  if (resolvedBlock) {
    const blockDeclaration = context.exports.blockDecls.get(originalName)!;
    addBlock(localName, originalName, resolvedBlock, blockDeclaration, context);
    return;
  }

  // Try enum.
  const enumValues = context.exports.enumValues.get(originalName);

  if (enumValues !== undefined) {
    const enumDeclaration = context.exports.enumDecls.get(originalName)!;
    addEnum(localName, originalName, enumValues, enumDeclaration, context);
    return;
  }

  // Try const (name includes `--` prefix).
  const constDeclaration = context.exports.topLevelConsts.get(originalName);

  if (constDeclaration) {
    addConst(localName, originalName, constDeclaration, context);
    return;
  }

  throw new ScopeError(
    `Cannot import '${originalName}' from '${context.sourceAbs}': ` +
      `no such @block, @enum, or @const in that module.`,
  );
}

function importNamespaceFrom(context: ImportContext): void {
  for (const [name, resolvedBlock] of context.exports.resolvedBlocks) {
    addBlock(
      name,
      name,
      resolvedBlock,
      context.exports.blockDecls.get(name)!,
      context,
    );
  }

  for (const [name, values] of context.exports.enumValues) {
    const declaration = context.exports.enumDecls.get(name)!;
    addEnum(name, name, values, declaration, context);
  }

  for (const [name, declaration] of context.exports.topLevelConsts) {
    addConst(name, name, declaration, context);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Build the `FileScope` for `ast` by resolving its `@import` declarations
 * against the provided `exportsByPath` map (which holds the compiled exports
 * of every dependency module, keyed by absolute path).
 *
 * Also collects locally-defined names from `ast` to detect conflicts.
 *
 * @param ast             The parsed ECSS stylesheet whose imports are being resolved.
 * @param resolvedImports Import declarations from the module graph, each with a
 *                        resolved absolute path attached.
 * @param exportsByPath   Map from absolute path to compiled module exports, built
 *                        in topological order by `compileModule`.
 * @throws {ScopeError} on name conflicts or unknown named imports.
 */
export function buildFileScope(
  ast: EcssStylesheet,
  resolvedImports: ResolvedImport[],
  exportsByPath: Map<string, ModuleExports>,
): FileScope {
  const importedBlocks = new Map<string, ImportedBlock>();
  const importedEnums = new Map<string, ImportedEnum>();
  const importedConsts = new Map<string, ImportedConst>();
  const importedBlockElements = new Map<string, Set<string>>();

  // Collect local names for conflict detection.
  const localBlockNames = new Set<string>();
  const localEnumNames = new Set<string>();
  const localConstNames = new Set<string>();

  for (const rule of ast.rules) {
    if (rule.kind === 'block' && rule.block) {
      localBlockNames.add(rule.block.name);
    }
    if (rule.kind === 'enum' && rule.enumDecl) {
      localEnumNames.add(rule.enumDecl.name);
    }
    if (rule.kind === 'const' && rule.constDecl) {
      localConstNames.add(rule.constDecl.name);
    }
  }

  for (const imported of resolvedImports) {
    const { decl: declaration, absPath: sourceAbs } = imported;
    const exports = exportsByPath.get(sourceAbs);

    if (!exports) {
      // This can only happen if buildModuleGraph missed the dependency.
      throw new ScopeError(
        `[ecss] Internal: no exports found for module '${sourceAbs}'`,
      );
    }

    const context: ImportContext = {
      exports,
      importedBlockElements,
      importedBlocks,
      importedConsts,
      importedEnums,
      localBlockNames,
      localConstNames,
      localEnumNames,
      sourceAbs,
    };

    if (declaration.kind === 'namespace') {
      // Import everything from the source module.
      importNamespaceFrom(context);
    } else {
      // Import only the explicitly listed specifiers.
      for (const specifier of declaration.specifiers) {
        importNamedSymbol(specifier.imported, specifier.local, context);
      }
    }
  }

  return {
    importedBlockElements,
    importedBlocks,
    importedConsts,
    importedEnums,
  };
}

/**
 * Build a `ModuleExports` from the analysis and resolve results of a single
 * module. Called after each module is processed in topological order.
 *
 * @param absPath              Absolute path of the module being exported.
 * @param resolvedBlocks       Resolved block descriptors from the compile phase.
 * @param enumValues           Merged enum value lists keyed by enum name.
 * @param enumDecls            Original `@enum` declarations keyed by name.
 * @param topLevelConsts       Top-level `@const` declarations in source order.
 * @param blockDecls           `@block` declarations in source order.
 * @param blockInheritedParams Transitive inherited-param maps from the analysis
 *                             pass, keyed by block name.
 */
export function buildModuleExports(
  absPath: string,
  resolvedBlocks: ResolvedBlock[],
  enumValues: Record<string, string[]>,
  enumDecls: Map<string, EnumDecl>,
  topLevelConsts: ConstDecl[],
  blockDecls: BlockDecl[],
  blockInheritedParams: Map<
    string,
    Map<string, { decl: ParamDecl; sourceBlock: string }>
  >,
): ModuleExports {
  return {
    absPath,
    blockDecls: new Map(
      blockDecls.map((declaration) => [declaration.name, declaration]),
    ),
    blockInheritedParams,
    enumDecls: new Map(enumDecls),
    enumValues: new Map(Object.entries(enumValues)),
    resolvedBlocks: new Map(resolvedBlocks.map((block) => [block.name, block])),
    topLevelConsts: new Map(
      topLevelConsts.map((declaration) => [declaration.name, declaration]),
    ),
  };
}
