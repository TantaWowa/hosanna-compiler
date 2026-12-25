import type {
  ArrowFunctionExpression, ClassDeclaration, ClassMethod, ClassProperty, ExpressionStatement, FunctionDeclaration,
  NodePath,
} from '../ir/index.js';
import { HsFile } from '../HsFile';
import { ClassManager } from './ClassManager.js';
import { ModuleManager } from './ModuleManager.js';
import { EmissionNode, IProgram, LogicalChainMetadata } from '../interfaces.js';
import { FunctionManager } from './FunctionManager.js';
import type { InlineArrayCallbackInfo } from './InlineArrayCallbackLowering.js';
import type { LiveClosureBindingsAnalysis } from './LiveClosureBindings.js';
import type { LocalIdentifierBindingsAnalysis } from './LocalIdentifierBindings.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { PrivateMapIteration } from './PrivateMapIteration.js';
import { SourceGenerator } from '../SourceGenerator.js';
import { ClassLikeDeclaration, Node, Type } from 'typescript';

export enum TranspilerOpCodes {
  NextItemNeedsSpread = '§H1',
}

export const logLevelByName = { off: -1, log: 0, error: 1, warn: 2, info: 3, debug: 4, trace: 5, assert: 1 };

export type TSInfo = {
  interfaces: Record<string, Node>;
}

export interface ILogicalExpressionState {
  logicalChainStack: { key: string; operator: "or" | "and" }[];
  isLogicalChain?: boolean;
  logicalChainKey?: string;
  logicalChainType?: "or" | "and";
  useNativeLogic?: boolean;
  logicalOperands?: string[][]; // Array of operand chunks
}
export class TranspileState {

  isErrorDetected = false;
  file!: HsFile;
  node: EmissionNode;
  indentText = '';
  nodePath: NodePath;
  newline = '\n';
  classUtil: ClassManager;
  private readonly functionStack: NodePath[] = [];
  functionExpression: NodePath | undefined;
  currentFunction?: NodePath<FunctionDeclaration | ClassMethod>;
  moduleManager: ModuleManager;
  functionManager: FunctionManager;
  program: IProgram;
  config: FinalizedHsConfig;
  indent = '\\INDENT\\';
  sourceGenerator: SourceGenerator;
  tsInfo: {
    interfaces: Record<string, Node>;
    types: Record<string, Node>;
  }
  expressionStack: ExpressionStatement[] = [];
  inlineArrayCallbackStack: InlineArrayCallbackInfo[] = [];
  liveClosureBindings?: LiveClosureBindingsAnalysis;
  localIdentifierBindings?: LocalIdentifierBindingsAnalysis;
  /**
   * Stack of async functions and arrows currently being
   * traversed with async/await lowering active. Pushed at function enter when the
   * enableAsyncAwait flag is on and node.async is true; popped at function exit.
   */
  asyncFunctionStack: (FunctionDeclaration | ClassMethod | ArrowFunctionExpression)[] = [];

  get currentAsyncFunction(): (FunctionDeclaration | ClassMethod | ArrowFunctionExpression) | undefined {
    return this.asyncFunctionStack[this.asyncFunctionStack.length - 1];
  }
  tsNode: Node;
  readonly privateMapIteration = new PrivateMapIteration();
  readonly inheritedTypes = new WeakMap<ClassLikeDeclaration, Type[]>();
  readonly longTypes = new WeakMap<Type, boolean>();
  readonly propertyAccess = new WeakMap<Type, 'record' | 'case-collision' | 'default'>();
  readonly sceneGraphTypes = new WeakMap<Type, { declaration: Node; matches: boolean }>();
  currentClassProperty?: NodePath<ClassProperty>;
  logicalChains: LogicalChainMetadata[] = [];
  activeLogLevel: number = 4;
  currentClass?: ClassDeclaration;
  switchStatementCount = 0;
  suppressDiagnosticsDepth = 0;

  get isSuppressingDiagnostics(): boolean {
    return this.suppressDiagnosticsDepth > 0;
  }

  constructor(program: IProgram) {
    this.classUtil = program.classUtil;
    this.moduleManager = program.moduleManager;
    this.functionManager = program.functionManager;
    this.program = program;
    this.sourceGenerator = program.sourceGenerator;
    this.config = program.config;
    this.activeLogLevel = this.config.transpileOptions.logLevel as number;
    this.tsInfo = {
      interfaces: {},
      types: {}
    };
  }

  pushFunction(path: NodePath) {
    this.functionStack.push(path);
    this.functionExpression = path;
  }

  popFunction(path: NodePath) {
    if (this.functionExpression !== path) return;
    this.functionStack.pop();
    this.functionExpression = this.functionStack[this.functionStack.length - 1];
  }
}
