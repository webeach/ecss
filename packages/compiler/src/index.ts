export { buildAdapterInput } from './adapter';
export { computeDtsAdapterRef, computeSourceSpecifier } from './adapter-paths';
export { CodeBuilder } from './codegen/builder';
export type { LineMapping } from './codegen/builder';
export type {
  AdapterBlockMeta,
  AdapterElementMeta,
  AdapterFile,
  AdapterInput,
  AdapterOutput,
  AdapterParamMeta,
  AdapterSymbolEntry,
  EcssAdapter,
} from './adapter';
export type { EcssSymbolLocation, EcssSymbolMap } from './symbols';
export { defineConfig, loadConfig } from './config';
export type { EcssConfig } from './config';
export {
  compile,
  compileModule,
  generateDts,
  generateDtsWithSymbols,
} from './compile';
export type { CompileModuleExtras, LinkedContext } from './compile';
export { generateSharedDts, jsdocBlock } from './dts-emitter';
export type { ModuleHost } from './module-host';
export { nodeModuleHost } from './module-host';
export type {
  ModuleExports,
  FileScope,
  ImportedBlock,
  ImportedEnum,
  ImportedConst,
} from './scope';
export { buildFileScope, buildModuleExports, ScopeError } from './scope';
export type { ModuleNode, ModuleGraph, ResolvedImport } from './module-graph';
export { buildModuleGraph } from './module-graph';
export { analyze, SemanticError } from './semantic';
export type { AnalysisResult } from './semantic';
export { substituteConsts, literalToCss } from './const-substitution';
export {
  KNOWN_COLOR_FUNCTIONS,
  getColorRegExp,
  isValidColor,
  isValidHexBody,
  normalizeColor,
  normalizeHex,
} from './colors';
export { buildSelector, conditionToSelector } from './selector';
export {
  buildLineSourceMap,
  buildUniformSourceMap,
  toBase64DataUrl,
  vlq,
} from './sourcemap';
export type { SourceMapping } from './sourcemap';
export { buildDebugTree } from './debug-tree';
export type { DebugBranch, DebugIf, DebugLeaf, DebugNode } from './debug-tree';
export type {
  BaseConfig,
  BlockDecl,
  BlockItem,
  CompileConfig,
  CompileResult,
  ConditionExpression,
  ConstDecl,
  CssDeclaration,
  CssQualifiedRule,
  CssRawAtRule,
  DebugArg,
  DebugStmt,
  DeclValueToken,
  DtsConfig,
  EcssRule,
  EcssStylesheet,
  EnumDecl,
  EnumMap,
  IfChain,
  IfClause,
  ImportDecl,
  ImportSpecifier,
  LiteralKind,
  LiteralValue,
  Operand,
  ParamDecl,
  ResolvedBlock,
  ResolvedParam,
  Span,
  SyntheticCondition,
  ValueType,
} from './types';
