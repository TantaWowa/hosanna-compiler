import { NodePath } from '@babel/traverse';
import { HsFile } from '../HsFile';
import { ClassManager } from './ClassManager.js';
import { ArrowFunctionExpression, ClassDeclaration, ClassMethod, ClassProperty, ExpressionStatement, FunctionExpression, FunctionDeclaration as BabelFunctionDeclaration } from '@babel/types';
import { ModuleManager } from './ModuleManager.js';
import { HSBabelNode, IProgram, LogicalChainMetadata } from '../interfaces.js';
import { FunctionManager } from './FunctionManager.js';
import type { InlineArrayCallbackInfo } from './InlineArrayCallbackLowering.js';
import type { LiveClosureBindingsAnalysis } from './LiveClosureBindings.js';
import type { LocalIdentifierBindingsAnalysis } from './LocalIdentifierBindings.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { PrivateMapIteration } from './PrivateMapIteration.js';
import { SourceGenerator } from '../SourceGenerator.js';
import { FunctionDeclaration, Node, Type } from 'typescript';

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
  node: HSBabelNode;
  indentText = '';
  nodePath: NodePath;
  newline = '\n';
  classUtil: ClassManager;
  functionStack: (NodePath<ArrowFunctionExpression | FunctionExpression>)[] = [];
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
  closureFunctionStack: (NodePath<FunctionExpression | ArrowFunctionExpression>)[] = [];
  inlineArrayCallbackStack: InlineArrayCallbackInfo[] = [];
  liveClosureBindings?: LiveClosureBindingsAnalysis;
  localIdentifierBindings?: LocalIdentifierBindingsAnalysis;
  /**
   * Stack of async functions and arrows currently being
   * traversed with async/await lowering active. Pushed at function enter when the
   * enableAsyncAwait flag is on and node.async is true; popped at function exit.
   */
  asyncFunctionStack: (BabelFunctionDeclaration | ClassMethod | ArrowFunctionExpression)[] = [];

  get currentAsyncFunction(): (BabelFunctionDeclaration | ClassMethod | ArrowFunctionExpression) | undefined {
    return this.asyncFunctionStack[this.asyncFunctionStack.length - 1];
  }
  tsNode: Node;
  readonly privateMapIteration = new PrivateMapIteration();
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

  pushFunction(path: NodePath<FunctionExpression | ArrowFunctionExpression>) {
    this.functionStack.push(path);
    this.functionExpression = path as any;
  }

  popFunction(path: NodePath<FunctionExpression | ArrowFunctionExpression>) {
    if (this.functionExpression === path) {
      this.functionStack.pop();
      this.functionExpression = this.functionStack[this.functionStack.length - 1] as any;
    } else {
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      //TODO investigate
      // console.error('popFunction called with wrong path!!!');
    }
  }

  pushClosureFunction(node: NodePath<FunctionExpression | ArrowFunctionExpression>) {
    this.closureFunctionStack.push(node);
  }
  popClosureFunction() {
    this.closureFunctionStack.pop();
  }

}
