import { Diagnostic } from 'vscode-languageserver-protocol';
import { DiagnosticSeverity } from './diagnosticUtils.js';
import { HsFile } from './HsFile.js';
import { SourceNode } from 'source-map';
import { ImportDeclaration, LogicalExpression, Node, TraversalAncestors } from '@babel/types';
import ts from 'typescript';
import { ClassManager } from './babel/ClassManager.js';
import { ModuleManager } from './babel/ModuleManager.js';
import { NodePath } from '@babel/traverse';
import { HsSourceNode } from './babel/HsSourceNode.js';
import { FunctionManager } from './babel/FunctionManager.js';
import { SourceGenerator } from './SourceGenerator.js';
import { FinalizedHsConfig } from './HsConfig.js';
import { TranspileState } from './babel/TranspileState.js';
export interface HsDiagnostic extends Omit<Diagnostic, 'severity'> {
  severity: DiagnosticSeverity; // your custom enum
  file?: HsFile;
  data?: any;
}

export enum HsPlatform {
  Roku = 'roku',
  Web = 'web',
  Tvos = 'tvos',
  Android = 'android',
  Ios = 'ios',
  Play = 'play',
  Fire = 'fire',
}

export interface IProgram {
  config: FinalizedHsConfig;
  classUtil: ClassManager;
  moduleManager: ModuleManager;
  functionManager: FunctionManager;
  sourceGenerator: SourceGenerator;
  throwErroWhenErrorDetected: boolean;
  getFile(filePath: string, returnProjectFileIfUnknown?: boolean): HsFile | undefined;
  getFiles(): HsFile[];
  isFileExcluded(filePath: string): boolean;
}

export type HSTraversalHandler<T> = (this: undefined, node: Node, parent?: TraversalAncestors, state?: T) => SourceNode | undefined;

export type HsTSNode = ts.Node & {
  babelNode?: HSBabelNode;
}

export type HSBabelNode = Node & {
  tsNode?: HsTSNode;
  bs?: HsSourceNode,
  isNativeStringLength?: boolean;
  isFunctionObject?: boolean,
  isClo1sure?: boolean,
  isHSImport?: boolean;
  isHSOwnImport?: boolean;
  hsImportItem?: ModuleItem;
  isModuleItem?: boolean;
  isModuleInitCode?: boolean;
  isGlobalBrsFunc?: boolean;
  isVariadic?: boolean;
  variadicParamIndex?: number;
}

export interface ICodeModule {
  addModuleItem(item: ModuleItem, state: TranspileState): void;
  getModuleItems(): ModuleItem[];
  moduleName: string;
  moduleDeclarations: HSBabelNode[];
  moduleOtherStatements: HSBabelNode[];
}

export class ModuleItem {
  public isExportAssignment = false;
  isAlias?: boolean; // Indicates if this is an alias
  realModulePath?: string; //
  // --- module-const literal inlining (perf/inline-module-consts) ---
  // Tri-state cache computed lazily the first time this item is referenced during
  // rendering. `undefined` = not yet computed; then either a rendered BRS literal
  // string (the value to inline at every reference site) or `null` = not inlinable.
  inlineLiteral?: string | null;
  // For a module-scope `const` binding, the declarator's initializer node and the
  // declaration kind ('const' | 'let' | 'var'), captured at collection time so the
  // inlining decision can be made lazily without re-walking the AST.
  constInitNode?: Node;
  declarationKind?: string;
  constructor(public name: string, public alias: string, public moduleName: string, public nodePath: NodePath<ImportDeclaration | Node>) {
  }
}

export enum IteratorType {
  None = 'None',
  Array = 'Array',
  Set = 'Set',
  Map = 'Map',
  Object = 'Object',
  OtherIterable = 'OtherIterable'
}

export interface FieldInfo {
  fieldName: string;                          // Name of the field or accessor
  declaration: ts.Declaration & { babelNode: any }; // TypeScript declaration with additional data
  annotations: { annotationName: string; annotation: ts.Decorator }[]; // List of decorators
  fieldType: FieldType | undefined;           // The determined type, undefined if no specific type
  structuralRead?: boolean;
  isVague?: boolean;                     // Is this field vague? This occurs if a field is referenced via an interface when at least one class implements the interface, and has a Fieldtype of Getter, Setter, GetterSetter, State, Observable or ObservableField
  vagueClassName?: string; // If isVague is true, this is the name of the class that implements the interface
}

export enum FieldType {
  Getter = 'getter',           // A standalone getter method
  Setter = 'setter',           // A standalone setter method
  GetterSetter = 'getterSetter', // A field with both getter and setter
  State = 'state',             // A state field (e.g., with @state decorator)
  LayoutState = 'layoutState', // A layout state field
  Inject = 'inject',           // An injected dependency
  LazyInject = 'lazyInject',   // A lazily injected dependency (transpileOptions.lazyInject)
  InjectObservable = 'injectObservable', // An observable injection
  InjectFlag = 'injectFlag', // An injected flag
  Observable = 'observable',   // An observable field
  ObservableField = 'observableField',   // An observable field
}

export interface ExtendedNode extends ts.Node {
  __typeName?: string;         // e.g., "IHosannaView<ViewState>"
  __typeDeclaration?: ts.Declaration; // The declaration of the type
}
export interface IClosureVarInfo {
  scopeOwner: any;
  name: string,
  scopeKey?: string,
  derivesFromNestedScope?: boolean,
  value: string,
  node: any,
  isRoLongInteger?: boolean
}

export enum LogicalExpressionNodeType {
  AsIs = 'AsIs',           // Use operand directly
  EqualsTrue = 'EqualsTrue', // Wrap with = true for invalid handling
  Truthy = 'Truthy',         // Wrap with hs_truthy
  TruthyPreserveInvalid = 'TruthyPreserveInvalid', // Wrap with hs_truthy_preserve_invalid (preserves invalid for default params)
  ChainValue = 'ChainValue'  // Use hs_logical_value for chaining
}

export interface LogicalChainMetadata {
  isLogicalChain: boolean;         // Is this part of a value-preserving chain?
  isBooleanOnly: boolean;          // Is this a boolean-only expression?
  chainKey?: string;               // Unique key for the chain (if applicable)
  isChainRoot?: boolean;           // Is this the root of a chain?
  rootNode: LogicalExpression;               // The root node of the chain
  renderMode?: LogicalExpressionNodeType
}

// Extend ts.Node for type safety
declare module "typescript" {
  interface Node {
    logicalChainMetadata?: LogicalChainMetadata;
    babelNode?: HSBabelNode; // Add babelNode to TypeScript Node interface
  }
}
