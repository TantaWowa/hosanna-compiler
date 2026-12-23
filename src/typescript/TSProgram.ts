import ts from 'typescript';
import { createHash } from 'crypto';
import type { TypeScriptBuildInfo } from '../build-cache.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { ExtendedNode, HsDiagnostic, IProgram } from '../interfaces.js';
import { getCompilerHost, getVirtualFileNames, getVirtualTsConfig } from './im-memory-compiler-host.js';
import { HsFile } from '../HsFile.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { TranspileState } from '../babel/TranspileState.js';
import { DiagnosticSeverity } from 'vscode-languageserver-protocol';
import { getCachedType, getCachedTypeOfSymbolAtLocation, getCachedTypeSymbol, isNullableType, isStrictBooleanType } from '../TypeUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import path from 'path';
import { readFileSync } from 'fs';
import { HSDATE_SUPPORTED_STATIC_METHODS } from '../babel/date-utils.js';
import { HSPROMISE_SUPPORTED_STATIC_METHODS } from '../babel/promise-utils.js';
import { createRange } from '../utils.js';
import {
  SUPPORTED_ARRAY_STATIC_METHODS,
  SUPPORTED_JSON_METHODS,
} from '@tantawowa/hosanna-supported-apis';
// import { isClosureTypeFunction } from '../babel/BabelUtils.js';

export type NodeByKindMap = Map<string, ts.Node>;

export class TypeScriptValidationError extends Error {
  constructor(public readonly diagnosticCount: number) {
    super(`TypeScript compilation failed with ${diagnosticCount} diagnostic${diagnosticCount === 1 ? '' : 's'}. Please fix the errors and try again.`);
    this.name = 'TypeScriptValidationError';
  }
}

export enum ClosureInfoFlag {
  /**
   * Indicates that this node represents an inline function (e.g., `() => {}` or `function () {}`)
   * that must be immediately wrapped in `hs_function_create` during transpilation in Babel.
   * Used for nodes that define a function body, not just reference one.
   */
  IsTranspiledAsClosure = "isTranspiledAsClosure",

  /**
   * Marks a node as a function pointer (e.g., `instance.add`, `aCallback`) that, when invoked elsewhere,
   * requires `.call(invalid, [args])` to be appended. This flag signals that the node’s value needs
   * closure handling when called, but doesn’t imply immediate wrapping unless assigned or passed.
   */
  RequiresClosureCall = "requiresClosureCall",

  /**
   * Marks a `CallExpression` node (e.g., `instance.add(10)`) that should have `.call(invalid, [args])`
   * appended during transpilation in Babel. Set on the invocation itself, based on the callee’s
   * `RequiresClosureCall` status.
   */
  IsTranspiledAsFunctionCall = "isTranspiledAsFunctionCall",
  IsArrowFunction = "isArrowFunction",

  /**
 * Indicates that this node, when wrapped as a closure, should use its instance object
 * (e.g., 'instance' in 'instance._add') as the thisArg instead of the default 'm'.
 */
  RequiresInstanceThisArg = "requiresInstanceThisArg",
  IsSpecialBindCall = "IsSpecialBindCall",

  /**
   * Set<string> of variable names that this closure (and any nested closure) needs from enclosing scopes.
   * Computed during TS pre-parse; used by Babel when building closure scopes.
   */
  ClosureRequiredScopeVars = "closureRequiredScopeVars"
}

//IDEALLY - I would like to drive all the logic from this.
// What I would like to happen is that whenever we get a potential node that might be a closure, we
// Can get this object, and then work out what we are doing base don it
// Sadly we are not quite there yet; but we will be.
export interface FunctionInfo {
  declaration?: ts.Node; // The declaration node of the function (if available)
  isArrowFunction: boolean; // Is it an arrow function (lexical this)
  isGlobalFunction: boolean; // Is it a top-level function in the global scope
  isExportedFunction: boolean; // Is it exported from a module
  isClassMethod: boolean; // Is it a method within a class
  isDeclaredLocally: boolean; // Is it declared locally (e.g., within a function scope)
  requiresFunctionWrapper: boolean; // Needs hs_function_create wrapping
  requiresCallInvocation: boolean; // Needs .call() in BrightScript
  requiresInstanceThisArg: boolean; // Needs instance thisArg for binding
  isSpecialBindCall: boolean; // Is a special .bind() call (e.g., this.method.bind(this))
  isTranspiledAsClosure: boolean; // Transpiled as a closure object
  isTranspiledAsFunctionCall: boolean; // CallExpression needs .call()
}

const FUNCTION_INFO_KEY = Symbol('FunctionInfo');

const SUPPORTED_NATIVE_STATIC_METHODS: Record<string, Set<string>> = {
  Math: new Set([
    'abs',
    'atan',
    'sin',
    'cos',
    'tan',
    'exp',
    'sqrt',
    'log',
    'random',
    'sign',
    'min',
    'max',
    'pow',
    'round',
    'ceil',
    'floor',
    'asin',
    'acos',
    'atan2',
    'cbrt',
    'trunc',
    'fround',
    'imul',
    'hypot',
    'log10',
    'log2',
    'expm1',
    'log1p',
    'clz32',
    'sinh',
    'cosh',
    'tanh',
    'asinh',
    'acosh',
    'atanh',
  ]),
  Date: HSDATE_SUPPORTED_STATIC_METHODS,
  Number: new Set([
    'isFinite',
    'isInteger',
    'isNaN',
    'isSafeInteger',
    'parseFloat',
    'parseInt',
    'toString',
  ]),
  String: new Set([
    'fromCharCode',
    'charCodeAt',
  ]),
  Array: new Set(SUPPORTED_ARRAY_STATIC_METHODS),
  JSON: new Set(SUPPORTED_JSON_METHODS),
  Object: new Set([
    'keys',
    'values',
    'entries',
    'fromEntries',
    'assign',
    'defineProperty',
    'defineProperties',
    'getOwnPropertyNames',
  ]),
  Promise: HSPROMISE_SUPPORTED_STATIC_METHODS,
  HsPromise: HSPROMISE_SUPPORTED_STATIC_METHODS,
};

function getNativeStaticFunctionReference(node: ts.PropertyAccessExpression, sourceFile: ts.SourceFile): string | undefined {
  const objectName = node.expression.getText(sourceFile);
  const methodName = node.name.getText(sourceFile);
  if (!SUPPORTED_NATIVE_STATIC_METHODS[objectName]?.has(methodName)) {
    return undefined;
  }
  return `${objectName}.${methodName}`;
}

function isDirectNativeStaticFunctionCall(node: ts.PropertyAccessExpression): boolean {
  return ts.isCallExpression(node.parent) && node.parent.expression === node;
}

function isNativeStaticFunctionValueContext(node: ts.PropertyAccessExpression): boolean {
  if (isDirectNativeStaticFunctionCall(node)) {
    return false;
  }

  const parent = node.parent;
  if (!parent) {
    return false;
  }

  if (ts.isVariableDeclaration(parent) && parent.initializer === node) return true;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node) return true;
  if (ts.isCallExpression(parent) && parent.arguments.includes(node)) return true;
  if (ts.isArrayLiteralExpression(parent) && parent.elements.includes(node)) return true;
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) return true;
  if (ts.isReturnStatement(parent) && parent.expression === node) return true;
  if (ts.isConditionalExpression(parent) && (parent.whenTrue === node || parent.whenFalse === node)) return true;
  if (ts.isBinaryExpression(parent) && (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) && (parent.left === node || parent.right === node)) return true;

  // Math.random.call/apply/bind(...) first reads Math.random as a value.
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
    return true;
  }

  return false;
}

function assignFunctionInfo(node: ts.Node, info: FunctionInfo) {
  (node as any)[FUNCTION_INFO_KEY] = info;
  // console.info(`Assigned FunctionInfo to ${ts.SyntaxKind[node.kind]} - "${node.getText()}":`, info);
}

let typeChecker!: ts.TypeChecker;
export class TSProgram {

  checker: ts.TypeChecker;
  tsProgram: ts.Program;
  buildInfo?: TypeScriptBuildInfo;
  includedFiles: Record<string, boolean>;
  allFilenamesInProgram: string[];


  constructor(private config: FinalizedHsConfig, private program: IProgram) { }

  async load() {
    let builder: ts.EmitAndSemanticDiagnosticsBuilderProgram | undefined;
    if (this.config.isVirtualBuild) {
      this.createProgramForVirtualBuild();
    } else {
      builder = this.createProgramForRealBuild();
    }


    this.checker = this.tsProgram.getTypeChecker();
    typeChecker = this.checker;

    //Check for TypeScript compilation errors
    const ignoreSet = new Set((this.config.ignoreErrorCodes ?? []).map(c => c.toString()));
    // In virtual builds we intentionally allow missing global types (e.g. Buffer) so our own diagnostics can surface
    if (this.config.isVirtualBuild) {
      ignoreSet.add('2304'); // Cannot find name 'X'
      ignoreSet.add('2591'); // Cannot find name 'X' (variant in some TS versions)
      console.info(`Virtual build: ignoring error codes 2304, and 2591 (cannot find name 'X')`);
    }
    const diagnostics = ts.getPreEmitDiagnostics(builder
      ? { ...this.tsProgram, getSemanticDiagnostics: builder.getSemanticDiagnostics }
      : this.tsProgram)
      .filter(diagnostic => {
        const codeStr = diagnostic.code?.toString?.() ?? '';
        return diagnostic.code !== 2578
          && !ignoreSet.has(codeStr)
          && (this.includedFiles && !isExternalDiagnostic(diagnostic, this.includedFiles))
      });
    if (diagnostics.length > 0) {
      const reportedDiagnosticCount = this.reportDiagnostics(diagnostics);
      if (reportedDiagnosticCount > 0) {
        throw new TypeScriptValidationError(reportedDiagnosticCount);
      }
    }
    if (builder) {
      const options = builder.getCompilerOptions();
      builder.emit(undefined, (fileName, data) => {
        if (fileName === options.tsBuildInfoFile) {
          this.buildInfo = { data, checksum: buildInfoChecksum(options, data) };
        }
      }, undefined, true);
    }
  }

  createProgramForRealBuild() {
    const tsConfig = this.getTsConfig() as any;
    tsConfig.compilerOptions.rootDir = this.config.rootDir;
    // Allow per-test overrides of compiler options (e.g., to avoid Node type errors)
    if (this.config.tsCompilerOptions && typeof this.config.tsCompilerOptions === 'object') {
      tsConfig.compilerOptions = {
        ...tsConfig.compilerOptions,
        ...this.config.tsCompilerOptions
      };
    }
    const parsedConfig = ts.parseJsonConfigFileContent(tsConfig, ts.sys, this.config.cwd);
    this.allFilenamesInProgram = parsedConfig.fileNames;
    this.includedFiles = {};
    parsedConfig.fileNames.forEach((fileName) => {
      this.includedFiles[fileName] = true;
    });

    this.program.moduleManager.discoverAliasedFiles(parsedConfig);
    const { fileNames, options } = parsedConfig;
    if (options.incremental !== undefined || options.composite || options.tsBuildInfoFile) {
      this.tsProgram = ts.createProgram(fileNames, options);
      this.buildInfo = undefined;
      return;
    }
    const compilerOptions = {
      ...options,
      incremental: true,
      assumeChangesOnlyAffectDirectDependencies: false,
      tsBuildInfoFile: path.join(this.config.outDir, '.hosanna.tsbuildinfo'),
    };
    const host = ts.createIncrementalCompilerHost(compilerOptions);
    const cached = this.buildInfo;
    this.buildInfo = undefined;
    let previous: ts.EmitAndSemanticDiagnosticsBuilderProgram | undefined;
    if (typeof cached?.data === 'string' && cached.checksum === buildInfoChecksum(compilerOptions, cached.data)) {
      previous = ts.readBuilderProgram(compilerOptions, { ...host, readFile: () => cached.data });
      if (previous) this.buildInfo = cached;
    }
    // Without an old program TypeScript uses file versions as initial signatures, invalidating importers on the first body edit.
    previous ??= ts.createEmitAndSemanticDiagnosticsBuilderProgram([], compilerOptions, host);
    const builder = ts.createEmitAndSemanticDiagnosticsBuilderProgram(fileNames, compilerOptions, host, previous);
    this.tsProgram = builder.getProgram();
    return builder;
  }

  getImplicitInputs() {
    return this.tsProgram.getSourceFiles()
      .filter(file => !this.includedFiles[file.fileName] && !this.tsProgram.isSourceFileDefaultLibrary(file));
  }

  getTsConfig() {
    if (this.config.tsConfig) {
      const tsConfigPath = path.resolve(this.config.cwd, this.config.tsConfig);
      try {

        console.info(`hsConfig.json specifies tsConfig ${this.config.tsConfig}`);
        console.info(`Loading tsConfig from ${tsConfigPath}`);
        const tsConfig = JSON.parse(readFileSync(tsConfigPath).toString());
        return tsConfig;
      } catch (e) {
        console.error(`Error loading tsConfig from ${this.config.tsConfig}: ${e}`);
        console.trace(e);
        throw new Error(`Failed to load the tsConfig specified in hsConfig.json. '${tsConfigPath}' could not be loaded`);
      }
    } else {
      console.info(`No tsConfig specified in hsConfig.json, using default tsconfig.json`);
      return getVirtualTsConfig();
    }
  }
  createProgramForVirtualBuild() {

    const tsConfig = getVirtualTsConfig() as any;
    // Align rootDir and allow overrides similar to real builds
    tsConfig.compilerOptions.rootDir = this.config.rootDir;
    if (this.config.tsCompilerOptions && typeof this.config.tsCompilerOptions === 'object') {
      tsConfig.compilerOptions = {
        ...tsConfig.compilerOptions,
        ...this.config.tsCompilerOptions
      };
    }
    const parsedConfig = ts.parseJsonConfigFileContent(tsConfig, ts.sys, this.config.cwd);
    getCompilerHost().setCompilerOptions(parsedConfig.options);

    this.includedFiles = {};
    getVirtualFileNames().forEach((fileName) => {
      this.includedFiles[fileName] = true;
    });

    console.info(`INPUT CONFIG ${JSON.stringify(tsConfig)}`);
    console.info('');
    console.info('');

    console.warn('using virtualized files for ts program');
    try {

      this.tsProgram = ts.createProgram({
        rootNames: getVirtualFileNames(),
        options: parsedConfig.options,
        host: getCompilerHost()
      });
    } catch (e: any) {
      console.error(`Error creating program ${e}`);
      throw new Error('Failed to create the TypeScript Program. Please fix the errors and try again.');
    }
    console.info(`CONFIG SET ON THE PROGRAM : ${JSON.stringify(this.tsProgram.getCompilerOptions())}`);
    console.info('');
    console.info('');
    this.program.moduleManager.discoverAliasedFiles(parsedConfig);
  }


  reportDiagnostics(diagnostics: readonly ts.Diagnostic[]): number {
    let reportedDiagnosticCount = 0;
    for (const diagnostic of diagnostics) {
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
      if (diagnostic.file) {
        const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
        const hsFile = this.program.getFile(diagnostic.file.fileName);
        if (hsFile?.isExcludedFromPlatform === true) {
          continue; // Never report diagnostics for files excluded from platform
        }
        const locationText = hsFile ? `${hsFile.srcPath}:${line + 1}:${character + 1}` : diagnostic.file.fileName;
        const previewText = diagnostic.file.getFullText().split('\n')[line]?.trim();
        if (hsFile) {
          hsFile.addDiagnostic(this.createHsDiagnostic(diagnostic, hsFile, message) as any);
        } else {
          const projectFile = this.program.getFile('__project', true);
          projectFile?.addDiagnostic(this.createHsDiagnostic(
            diagnostic,
            projectFile,
            `${message} at ${locationText}${previewText ? `: ${previewText}` : ''}`
          ) as any);
        }
        reportedDiagnosticCount++;
      } else {
        const projectFile = this.program.getFile('__project', true);
        projectFile?.addDiagnostic(this.createHsDiagnostic(diagnostic, projectFile, message) as any);
        reportedDiagnosticCount++;
      }
    };
    return reportedDiagnosticCount;
  }

  private createHsDiagnostic(diagnostic: ts.Diagnostic, hsFile: HsFile | undefined, message: string): HsDiagnostic {
    return {
      message,
      code: `TS${diagnostic.code}`,
      range: this.getDiagnosticRange(diagnostic),
      severity: DiagnosticSeverity.Error,
      source: 'typescript',
      file: hsFile
    };
  }

  private getDiagnosticRange(diagnostic: ts.Diagnostic) {
    if (!diagnostic.file || diagnostic.start === undefined) {
      return createRange(0, 0, 0, 0);
    }

    const sourceTextLength = diagnostic.file.getFullText().length;
    const startPosition = diagnostic.start;
    const endPosition = Math.min(startPosition + Math.max(diagnostic.length ?? 1, 1), sourceTextLength);
    const start = diagnostic.file.getLineAndCharacterOfPosition(startPosition);
    const end = diagnostic.file.getLineAndCharacterOfPosition(endPosition);

    return createRange(
      start.line + 1,
      start.character + 1,
      end.line + 1,
      Math.max(end.character + 1, start.character + 2)
    );
  }

  getSourceFile(filePath: string): ts.SourceFile | undefined {
    return this.tsProgram.getSourceFile(filePath);
  }

  /** Get the class name from `export default class X` in a source file, or undefined if not found. */
  getDefaultExportClassName(sourceFile: ts.SourceFile): string | undefined {
    let result: string | undefined;
    ts.forEachChild(sourceFile, (node) => {
      if (ts.isClassDeclaration(node) && node.name) {
        const mods = ts.getModifiers(node);
        if (mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
          result = node.name.getText(sourceFile);
        }
      }
      if (ts.isFunctionDeclaration(node) && node.name && result === undefined) {
        const mods = ts.getModifiers(node);
        if (mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
          result = node.name.getText(sourceFile);
        }
      }
    });
    return result;
  }

  getNodeForLocation(filePath: string, line: number, column: number): ts.Node | undefined {
    const sourceFile = this.getSourceFile(filePath);
    if (!sourceFile) {
      return undefined;
    }

    function findNode(node: ts.Node): ts.Node | undefined {
      if (
        node.getStart(sourceFile) <= sourceFile.getPositionOfLineAndCharacter(line, column) &&
        node.getEnd() >= sourceFile.getPositionOfLineAndCharacter(line, column)
      ) {
        return ts.forEachChild(node, findNode) || node;
      }
      return undefined;
    }

    return findNode(sourceFile);
  }


  createTsNodeMap(sourceFile: ts.SourceFile, file: HsFile, state: TranspileState): [NodeByKindMap, NodeByKindMap] {

    // Capture for nested visit callback - ts.forEachChild does not preserve 'this' context
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const tsProgramInstance = this;
    const moduleManager = this.program.moduleManager;
    const nodeMap = new Map<string, ts.Node>();
    const nodeMapByEndLocation = new Map<string, ts.Node>();
    const currentModuleName = moduleManager.getModuleName(file.srcPath);
    const config = this.program.config;
    //add comments
    createDirectiveMap(file);

    const resolveSourceFileForModulePath = (moduleFilePath: string): ts.SourceFile | undefined => {
      const ext = moduleFilePath.endsWith('.ts') ? '' : '.ts';
      const normalizedPath = (moduleFilePath + ext).replace(/\.ts$/, '');
      let importedSourceFile =
        tsProgramInstance.getSourceFile(path.resolve(config.rootDir, moduleFilePath + ext)) ??
        tsProgramInstance.getSourceFile(moduleFilePath + ext);
      if (!importedSourceFile && tsProgramInstance.tsProgram) {
        for (const sf of tsProgramInstance.tsProgram.getSourceFiles()) {
          if (sf.fileName.replace(/\.ts$/, '') === normalizedPath || sf.fileName.endsWith(moduleFilePath + ext)) {
            importedSourceFile = sf;
            break;
          }
        }
      }
      return importedSourceFile;
    };

    const getValueExportNames = (targetSourceFile: ts.SourceFile, moduleFilePath: string, visited = new Set<string>()): string[] => {
      if (visited.has(targetSourceFile.fileName)) {
        return [];
      }
      visited.add(targetSourceFile.fileName);

      const exportNames = new Set<string>();
      const hasExportModifier = (node: ts.Node) => {
        if (!ts.canHaveModifiers(node)) {
          return false;
        }
        return ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
      };

      for (const statement of targetSourceFile.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name && hasExportModifier(statement)) {
          exportNames.add(statement.name.getText(targetSourceFile));
        } else if (ts.isClassDeclaration(statement) && statement.name && hasExportModifier(statement)) {
          exportNames.add(statement.name.getText(targetSourceFile));
        } else if (ts.isVariableStatement(statement) && hasExportModifier(statement)) {
          for (const declaration of statement.declarationList.declarations) {
            if (ts.isIdentifier(declaration.name)) {
              exportNames.add(declaration.name.getText(targetSourceFile));
            }
          }
        } else if (ts.isExportDeclaration(statement) && !(statement as any).isTypeOnly) {
          if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
            for (const exportSpecifier of statement.exportClause.elements) {
              if (!(exportSpecifier as any).isTypeOnly) {
                exportNames.add(exportSpecifier.name.getText(targetSourceFile));
              }
            }
          } else if (!statement.exportClause && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
            const containingFile = { srcPath: `${moduleFilePath}.ts` } as HsFile;
            const nestedModuleFilePath = moduleManager.resolveImportPath(containingFile, statement.moduleSpecifier.text);
            const nestedSourceFile = resolveSourceFileForModulePath(nestedModuleFilePath);
            if (nestedSourceFile) {
              for (const exportName of getValueExportNames(nestedSourceFile, nestedModuleFilePath, visited)) {
                exportNames.add(exportName);
              }
            }
          }
        }
      }

      return [...exportNames];
    };

    function visit(node: ts.Node, parentChainKey?: string) {
      //do not include block comments in the map, as they can collide!
      if (ts.isJSDoc(node)) {
        //continue
        return;
      }

      const position = node.getStart(sourceFile, false);

      // Early diagnostics for disallowed globals so tests don't depend on Babel pass
      try {
        if (ts.isIdentifier(node)) {
          const name = node.getText(sourceFile);
          if (name === 'Buffer') {
            addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state, false, node);
          } else if (name === 'crypto' || name === 'Crypto') {
            addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(), state, false, node);
          }
        } else if (ts.isPropertyAccessExpression(node)) {
          let leftExpr: ts.Expression = node.expression;
          // Unwrap (Buffer as any) and (Buffer)
          while (ts.isAsExpression(leftExpr) || ts.isParenthesizedExpression(leftExpr)) {
            leftExpr = (leftExpr as any).expression as ts.Expression;
          }
          const left = leftExpr.getText(sourceFile);
          const prop = node.name.getText(sourceFile);
          if (left === 'Buffer') {
            addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state, false, node);
          } else if (left === 'crypto' || left === 'Crypto') {
            addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(prop), state, false, node);
          }

          const nativeStaticReference = getNativeStaticFunctionReference(node, sourceFile);
          if (nativeStaticReference && isNativeStaticFunctionValueContext(node)) {
            addTranspileDiagnostic(
              DiagnosticMessages.nativeStaticFunctionReferenceNotSupported(nativeStaticReference),
              state,
              false,
              node
            );
          }
        } else if (ts.isNewExpression(node)) {
          const callee = node.expression.getText(sourceFile);
          if (callee === 'Buffer') {
            addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state, false, node);
          }
        }
      } catch { /* ignore diagnostics errors */ }

      state.tsNode = node;
      state.privateMapIteration.observe(node, file.typeChecker);

      //DO some useful preparsing and set some flags on the nodes for later tracking
      assignClosureFlags(node, state, typeChecker);

      //TODO - we can put code in here to mark all classes that are views as such
      //and to identify all of the fields in a class that are state
      //and other useful optimizations to speed up the parser

      // Detect Import Declarations
      if (ts.isImportDeclaration(node)) {
        const moduleSpecifier = node.moduleSpecifier.getText(sourceFile).replace(/['"]/g, ''); // Get module name without quotes

        const moduleFilePath = moduleManager.resolveImportPath(file, moduleSpecifier);
        // Resolve the real module name for the imported module using getModuleName
        const importedModuleName = moduleManager.getModuleName(moduleFilePath);

        if (node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
          node.importClause.namedBindings.elements.forEach((importSpecifier) => {
            const importedName = importSpecifier.name.getText(sourceFile); // Original name
            const localName = importSpecifier.propertyName
              ? importSpecifier.propertyName.getText(sourceFile) // Renamed import
              : importedName; // Local name is the same as imported name if not renamed

            // Add alias mapping: localName in the current file -> importedName from the imported module
            moduleManager.addModuleMapping(currentModuleName, localName, importedModuleName, importedName);
          });
        }
        if (node.importClause?.name) {
          const localName = node.importClause.name.getText(sourceFile);
          const targetFile = moduleManager.getFileByModuleName(importedModuleName);
          let defaultExportName = (targetFile as any)?.defaultExportClassName;
          if (defaultExportName === undefined) {
            const importedSourceFile = resolveSourceFileForModulePath(moduleFilePath);
            defaultExportName = importedSourceFile ? tsProgramInstance.getDefaultExportClassName(importedSourceFile) : undefined;
          }
          if (defaultExportName === undefined) {
            defaultExportName = path.basename(moduleFilePath, path.extname(moduleFilePath));
          }
          moduleManager.addModuleMapping(currentModuleName, localName, importedModuleName, defaultExportName);
        }
      }

      //FIXME - need to do something similar to what we do for imports here..
      // Detect Export Declarations (handles export { X as Y } and other export patterns)
      if (ts.isExportDeclaration(node) && !(node as any).isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) {
        const moduleSpecifier = node.moduleSpecifier?.getText(sourceFile).replace(/['"]/g, ''); // Optional module specifier

        node.exportClause.elements.forEach((exportSpecifier) => {
          if ((exportSpecifier as any).isTypeOnly) {
            return;
          }
          const exportedName = exportSpecifier.name.getText(sourceFile); // Local alias (Y in export { X as Y })
          const localName = exportSpecifier.propertyName
            ? exportSpecifier.propertyName.getText(sourceFile) // Original name (X in export { X as Y })
            : exportedName; // If not aliased, use the same name
          if (localName !== exportedName) {
            addTranspileDiagnostic(DiagnosticMessages.noExportAliasing(), state, true, node);
          }
          // If there's a module specifier, resolve the imported module name
          if (moduleSpecifier) {
            const moduleFilePath = moduleManager.resolveImportPath(file, moduleSpecifier);
            const importedModuleName = moduleManager.getModuleName(moduleFilePath);
            // Add alias mapping for re-export with module specifier
            moduleManager.addModuleMapping(currentModuleName, exportedName, importedModuleName, localName);
          } else {

            // Local re-export without a module specifier
            moduleManager.addModuleMapping(currentModuleName, exportedName, currentModuleName, localName);
          }
        });
      }

      if (ts.isExportDeclaration(node) && !(node as any).isTypeOnly && !node.exportClause && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const moduleFilePath = moduleManager.resolveImportPath(file, node.moduleSpecifier.text);
        const importedModuleName = moduleManager.getModuleName(moduleFilePath);
        const importedSourceFile = resolveSourceFileForModulePath(moduleFilePath);
        if (importedSourceFile) {
          for (const exportName of getValueExportNames(importedSourceFile, moduleFilePath)) {
            moduleManager.addModuleMapping(currentModuleName, exportName, importedModuleName, exportName);
          }
        }
      }

      if (ts.isInterfaceDeclaration(node)) {
        state.tsInfo.interfaces[node.name.text] = node;
      }

      if (ts.isTypeAliasDeclaration(node)) {
        state.tsInfo.types[node.name.text] = node;
      }

      const key = `${position}.${node.end}`;
      if (!nodeMap.has(key)) {
        // const nodesAtPositionByType = {} as NodeByKindMap;
        // console.info(`NODE ${position} ${node.getText()}, ${key}`);
        // console.info(`NODE ${position} KEY ${key} ${ts.SyntaxKind[node.kind]}`);
        // nodesAtPositionByType['__only'] = node;
        // nodesAtPositionByType[node.kind] = node;
        nodeMap.set(key, node);
        nodeMapByEndLocation.set(`${node.end}`, node);

      } else {
        // console.warn(`DUPLICATE NODE  ${position} ${node.getFullStart()}, ${node.getText()} - duplicates ${nodeMap.get(key).getText()}`);
        // console.info('fff');
        // const nodesAtPositionByType = nodeMap.get(position);
        // delete nodesAtPositionByType['__only'];
        // nodesAtPositionByType[node.kind] = node;
        // nodesAtPositionByType[node.kind] = node;
      }


      // Recurse into children with the updated chain key
      const metadata = node['logicalChainMetadata'];
      const nextChainKey = metadata?.isLogicalChain ? metadata.chainKey : undefined;
      ts.forEachChild(node, (child) => visit(child, nextChainKey));
    }

    visit(sourceFile);



    doPostProcessing(sourceFile, state.file.typeChecker, state);

    return [nodeMap, nodeMapByEndLocation];
  }

  // Add cleanup method to prevent memory leaks
  cleanup() {
    // Clear TypeScript program references
    if (this.tsProgram) {
      // Clear the type checker reference
      this.checker = undefined as any;

      // Clear the program reference - this allows GC to clean up ASTs
      this.tsProgram = undefined as any;

      // Clear included files tracking
      this.includedFiles = {};
      this.allFilenamesInProgram = [];
    }

    // Clear any caches or maps that might be holding references
    // Add specific cleanup logic here if needed
  }

}

function buildInfoChecksum(options: ts.CompilerOptions, data: string): string {
  return createHash('sha256').update(JSON.stringify(options)).update(data).digest('hex');
}

const CLOSURE_SCOPE_GLOBALS = ['Math', 'Object', 'Array', 'String', 'Number', 'Boolean', 'console'];

function nodeContains(ancestor: ts.Node, node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.parent;
  }
  return false;
}

function computeClosureRequiredScopeVars(sourceFile: ts.SourceFile, checker: ts.TypeChecker): void {
  const requiredSymbolsByNode = new WeakMap<ts.Node, Map<ts.Symbol, string>>();

  function isModuleScopeDeclaration(decl: ts.Declaration): boolean {
    let current: ts.Node | undefined = decl.parent;
    while (current) {
      if (
        ts.isFunctionLike(current) ||
        ts.isBlock(current) ||
        ts.isCaseBlock(current) ||
        ts.isForStatement(current) ||
        ts.isForInStatement(current) ||
        ts.isForOfStatement(current) ||
        ts.isCatchClause(current) ||
        ts.isClassLike(current)
      ) {
        return false;
      }
      if (ts.isSourceFile(current)) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  function isDeclaredOutside(symbol: ts.Symbol, funcNode: ts.Node): boolean {
    const decls = symbol.getDeclarations() || [];
    for (const decl of decls) {
      if (isModuleScopeDeclaration(decl)) {
        continue;
      }
      if (!nodeContains(funcNode, decl)) {
        return true;
      }
      // A nested FunctionDeclaration's binding lives in its enclosing block, so
      // self-references (direct or from inner closures) capture that outer binding.
      if (decl === funcNode && ts.isFunctionDeclaration(decl) && decl.parent && !ts.isSourceFile(decl.parent)) {
        return true;
      }
    }
    return false;
  }

  function visit(node: ts.Node): void {
    ts.forEachChild(node, visit);

    if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node) &&
      !ts.isFunctionDeclaration(node) && !ts.isMethodDeclaration(node)) {
      return;
    }

    const requiredSymbols = new Map<ts.Symbol, string>();
    const fnDecl = node as ts.FunctionLikeDeclaration;
    const body = fnDecl.body;
    if (!body) return;

    // Collect nested required symbols that are ALSO declared outside `node`
    // so local variables shadowed inside `node` do not pull outer bindings into `node`'s scope.
    function collectNested(n: ts.Node): void {
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n)) {
        const nestedMap = requiredSymbolsByNode.get(n);
        if (nestedMap) {
          nestedMap.forEach((name, sym) => {
            if (isDeclaredOutside(sym, node) && !requiredSymbols.has(sym)) {
              requiredSymbols.set(sym, name);
            }
          });
        }
        return; // transitive requirements are already included in `nestedMap`
      }
      ts.forEachChild(n, collectNested);
    }
    collectNested(body);
    for (const param of fnDecl.parameters) {
      if (param.initializer) {
        collectNested(param.initializer);
      }
    }

    // Walk body and parameter defaults for direct captures - skip descending into nested functions
    function walkBodyForIdentifiers(n: ts.Node, funcNode: ts.Node): void {
      if (ts.isIdentifier(n)) {
        const name = n.getText();
        if (CLOSURE_SCOPE_GLOBALS.includes(name)) return;
        if (ts.isTypeReferenceNode(n.parent) || ts.isTypeQueryNode(n.parent)) return;

        // Property names are not lexical references. Their symbols can be
        // declared outside this callback and collide with an unrelated local
        // captured by a sibling callback. Computed keys still visit their value
        // expressions, and shorthand properties resolve to their local value.
        const parent = n.parent;
        if ((ts.isPropertyAccessExpression(parent) && parent.name === n)
          || (ts.isPropertyAssignment(parent) && parent.name === n)
          || (ts.isBindingElement(parent) && parent.propertyName === n)) return;

        const symbol = resolveValueSymbolForNode(n, checker);
        if (!symbol) return;

        if (isDeclaredOutside(symbol, funcNode) && !requiredSymbols.has(symbol)) {
          requiredSymbols.set(symbol, name);
        }
        return;
      }
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n)) {
        return; // skip - already in nestedRequired
      }
      ts.forEachChild(n, (child) => walkBodyForIdentifiers(child, funcNode));
    }
    walkBodyForIdentifiers(body, node);
    for (const param of fnDecl.parameters) {
      if (param.initializer) {
        walkBodyForIdentifiers(param.initializer, node);
      }
    }

    requiredSymbolsByNode.set(node, requiredSymbols);
    const combined = new Set<string>(requiredSymbols.values());
    (node as any)[ClosureInfoFlag.ClosureRequiredScopeVars] = combined;
  }

  visit(sourceFile);
}

function doPostProcessing(sourceFile: ts.SourceFile, typeChecker: ts.TypeChecker, state: TranspileState) {
  function visitAllNodes(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;

      function isSpecialMethodCall(node: ts.Node): boolean {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const methodName = node.expression.name.getText().toLowerCase();
          return ['bind', 'call', 'apply'].includes(methodName);
        }
        return false;
      }

      // IIFE: callee may be ParenthesizedExpression(ArrowFunction|FunctionExpression)
      let innerCallee: ts.Expression = callee;
      while (ts.isParenthesizedExpression(innerCallee)) {
        innerCallee = innerCallee.expression;
      }
      if ((ts.isArrowFunction(innerCallee) || ts.isFunctionExpression(innerCallee)) && !isSpecialMethodCall(node)) {
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
        assignClosureFlagToNode(innerCallee, ClosureInfoFlag.RequiresClosureCall, true);
      }

      // Augment non-special calls with FunctionInfo if flags are set
      // FIX: Only flag calls where the callee was already flagged as needing closure wrapping
      // Direct invocations shouldn't be wrapped unless the callee itself is a closure

      // Helper to check if callee is a variable pointing to module function declarations
      const isCalleeVariablePointingToModuleFunction = (callee: ts.Expression): boolean => {
        if (!ts.isIdentifier(callee)) return false;

        const symbol = typeChecker.getSymbolAtLocation(callee);
        if (!symbol) return false;

        const declarations = symbol.getDeclarations();
        for (const decl of declarations || []) {
          if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) && decl.initializer) {
            if (ts.isConditionalExpression(decl.initializer)) {
              const trueBranch = decl.initializer.whenTrue;
              const falseBranch = decl.initializer.whenFalse;

              // Helper to check if a branch is a module function declaration
              const isModuleFuncBranch = (branch: ts.Expression): boolean => {
                if (!ts.isIdentifier(branch)) return false;
                let branchSymbol = getCachedTypeSymbol(typeChecker, branch);
                if (!branchSymbol) return false;

                if (branchSymbol.flags & ts.SymbolFlags.Alias) {
                  branchSymbol = typeChecker.getAliasedSymbol(branchSymbol);
                }

                if (!branchSymbol || !branchSymbol.declarations) return false;

                return branchSymbol.declarations.some(d => {
                  if (ts.isFunctionDeclaration(d)) {
                    const parent = d.parent;
                    return parent && ts.isSourceFile(parent);
                  }
                  return false;
                });
              };

              // If both branches are module functions, this variable points to a module function
              if (isModuleFuncBranch(trueBranch) && isModuleFuncBranch(falseBranch)) {
                return true;
              }
            }
          }
        }
        return false;
      };

      // Check if callee is a variable that was flagged in its declaration (even if isFunctionReference returns false)
      const unwrappedCallee = unwrapInnerTransparentExpressions(callee);
      let calleeRequiresClosureCall =
        callee[ClosureInfoFlag.RequiresClosureCall] ||
        callee[ClosureInfoFlag.IsTranspiledAsClosure] ||
        unwrappedCallee[ClosureInfoFlag.RequiresClosureCall] ||
        unwrappedCallee[ClosureInfoFlag.IsTranspiledAsClosure];

      // Don't flag if callee is a variable pointing to module function declarations
      const isModuleFunctionCall = isCalleeVariablePointingToModuleFunction(callee);
      if (isModuleFunctionCall) {
        // Don't flag calls to variables pointing to module functions, but continue processing
      }

      // If callee doesn't have flag directly, check if it's a variable that was flagged in its declaration
      if (!calleeRequiresClosureCall && ts.isIdentifier(unwrappedCallee) && !isSpecialMethodCall(node)) {
        if (hasDeclaredClosureCallFlag(unwrappedCallee, typeChecker)) {
          calleeRequiresClosureCall = true;
        }
      }

      // Flag the call if we found the flag on the VariableDeclaration, even if isFunctionReference returns false
      if (calleeRequiresClosureCall && !isSpecialMethodCall(node)) {
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
        assignClosureFlagToNode(callee, ClosureInfoFlag.RequiresClosureCall, true);
      }

      if (!isModuleFunctionCall && isFunctionReference(callee, typeChecker) && !isSpecialMethodCall(node)) {
        // Only flag if callee was already marked as needing closure call (not a direct invocation)
        if (calleeRequiresClosureCall) {

          assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
          // Check if any flags are set on callee or node
          const funcInfo = computeFunctionInfoForTarget(callee, typeChecker);
          if (funcInfo) {
            assignFunctionInfo(callee, funcInfo);
            //TODO this might be a mistake.
            assignFunctionInfo(node, funcInfo);
          }
        }
      }

      // Augment special method calls with FunctionInfo if flags are set
      if (isSpecialMethodCall(node)) {
        const method = (node.expression as ts.PropertyAccessExpression).expression;
        const isArrow = getIsArrowFunctionForBindCall(node, typeChecker);
        if ((node.expression as any).name) {
          (node.expression as any).name[ClosureInfoFlag.IsSpecialBindCall] = true;
          (node.expression as any).name[ClosureInfoFlag.IsArrowFunction] = isArrow;

        }

        if (ts.isPropertyAccessExpression(method)) {
          const methodSymbol = getCachedTypeSymbol(typeChecker, method.name);
          if (methodSymbol?.declarations?.some(d => ts.isMethodDeclaration(d))) {
            assignClosureFlagToNode(node, ClosureInfoFlag.RequiresInstanceThisArg, true);
          } else {
            assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
          }
          // Check if any flags are set on method or node
          if (method[ClosureInfoFlag.RequiresClosureCall] ||
            method[ClosureInfoFlag.IsTranspiledAsClosure] ||
            node[ClosureInfoFlag.RequiresInstanceThisArg] ||
            node[ClosureInfoFlag.RequiresClosureCall] ||
            node[ClosureInfoFlag.IsSpecialBindCall]) {
            const funcInfo = computeFunctionInfoForTarget(method, typeChecker);
            if (funcInfo) {
              assignFunctionInfo(method, funcInfo);
            }
          }
        } else {
          assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
          // Check flags on node (non-PropertyAccessExpression case)
          if (node[ClosureInfoFlag.RequiresClosureCall] ||
            node[ClosureInfoFlag.IsSpecialBindCall]) {
            const funcInfo = computeFunctionInfoForTarget(callee, typeChecker); // Fallback to callee
            if (funcInfo) {
              assignFunctionInfo(callee, funcInfo);
            }
          }
        }
      }
    }

    // HS-1135: an arrow / function-expression value assigned to an object-literal property whose
    // contextual-type member is a METHOD signature (e.g. `make(): T`) transpiles to a closure
    // OBJECT, but the declared method type makes every call site emit a direct `()` call →
    // "Function Call Operator ( ) attempted on non-function" crash on Roku. Detect at the
    // definition site (only here are the arrow/funcExpr value AND the method-signature type both
    // visible; the call site cannot distinguish this from a safe class-instance value). Also
    // catches shorthand `{ make }` and identifier-backed `{ make: makeImpl }` whose identifier
    // resolves to a same-file `const make = () => ...` declaration (same closure-object value);
    // plus literal computed keys (`['make']`, `[0]`) which are statically resolvable.
    if (ts.isObjectLiteralExpression(node)) {
      const contextualType = typeChecker.getContextualType(node);
      if (contextualType) {
        const resolveToArrowOrFuncExpr = (
          id: ts.Identifier
        ): ts.ArrowFunction | ts.FunctionExpression | undefined => {
          const symbol = typeChecker.getSymbolAtLocation(id);
          const decl = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
          if (decl && ts.isVariableDeclaration(decl) && decl.initializer) {
            if (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) {
              return decl.initializer;
            }
          }
          return undefined;
        };
        for (const prop of node.properties) {
          // Resolve the property name. Handles Identifier / StringLiteral / NumericLiteral, plus
          // literal `ComputedPropertyName` whose expression is a string or numeric literal.
          let keyText: string | undefined;
          if (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) {
            const name = prop.name;
            if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
              keyText = name.text;
            } else if (ts.isComputedPropertyName(name)) {
              const expr = name.expression;
              if (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr)) {
                keyText = expr.text;
              }
            }
          }
          if (!keyText) continue;

          // Determine if the value is (or resolves to) an arrow / function expression. The
          // diagnostic anchor is the most-specific node: the literal arrow/funcExpr if inline,
          // otherwise the identifier reference (so the squiggle points at the misuse, not the
          // safe declaration elsewhere).
          let anchor: ts.Node | undefined;
          if (ts.isPropertyAssignment(prop)) {
            const init = prop.initializer;
            if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
              anchor = init;
            } else if (ts.isIdentifier(init) && resolveToArrowOrFuncExpr(init)) {
              anchor = init;
            }
          } else if (ts.isShorthandPropertyAssignment(prop)) {
            // For shorthand `{ make }`, `getSymbolAtLocation(prop.name)` returns the PROPERTY
            // symbol of the literal type, not the local. Use the dedicated TS helper that
            // resolves to the in-scope value, then apply the same VariableDeclaration check.
            const valueSymbol = typeChecker.getShorthandAssignmentValueSymbol(prop);
            const decl = valueSymbol?.valueDeclaration ?? valueSymbol?.declarations?.[0];
            if (
              decl &&
              ts.isVariableDeclaration(decl) &&
              decl.initializer &&
              (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))
            ) {
              anchor = prop.name;
            }
          }
          if (!anchor) continue;

          const propertySymbol = typeChecker.getPropertyOfType(contextualType, keyText);
          // `make(): T` is a MethodSignature; `make: () => T` is a PropertySignature (NOT flagged).
          const isMethodSignature = propertySymbol?.declarations?.some(d => ts.isMethodSignature(d));
          if (isMethodSignature) {
            addTranspileDiagnostic(
              DiagnosticMessages.arrowAssignedToMethodSignatureMember(keyText),
              state,
              false,
              anchor
            );
          }
        }
      }
    }

    //TURN on for extra type debugging
    // if (ts.isPropertyAccessExpression || ts.isElementAccessExpression) {
    //   printDebugInfoForMemberExpressions(node);
    // }

    ts.forEachChild(node, visitAllNodes);
  }

  visitAllNodes(sourceFile);
  computeClosureRequiredScopeVars(sourceFile, typeChecker);
}

// Helper to get type info from a node
function getTypeInfo(node: ts.Node): { typeName: string; declaration?: ts.Declaration } | undefined {
  const type = getCachedType(typeChecker, node);
  if (!type) return undefined;

  const typeName = typeChecker.typeToString(type);
  const symbol = type.getSymbol();
  const declaration = symbol?.declarations?.[0];

  return { typeName, declaration };
}

// Visitor for member expressions
// eslint-disable-next-line @typescript-eslint/no-unused-vars, unused-imports/no-unused-vars
function printDebugInfoForMemberExpressions(node: ts.Node) {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const parent = node.expression as ExtendedNode;

    // If parent has type info, use it to resolve the current node's type
    if (parent.__typeDeclaration) {
      const parentType = getCachedType(typeChecker, parent);
      const propertyName = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)
          ? node.argumentExpression.text
          : undefined;

      if (propertyName && parentType) {
        const properties = parentType.getProperties();
        const property = properties.find(p => p.name === propertyName);
        if (property && property.declarations?.[0]) {
          const propType = getCachedTypeOfSymbolAtLocation(typeChecker, property, node);
          (node as ExtendedNode).__typeName = typeChecker.typeToString(propType);
          (node as ExtendedNode).__typeDeclaration = property.declarations[0];
        }
      }
    }

    // If no parent info or resolution failed, fall back to direct type info
    if (!(node as ExtendedNode).__typeName) {
      const typeInfo = getTypeInfo(node);
      if (typeInfo) {
        (node as ExtendedNode).__typeName = typeInfo.typeName;
        (node as ExtendedNode).__typeDeclaration = typeInfo.declaration;
      }
    }
  }

  // Set type info on base nodes (like identifiers or variables)
  if (ts.isIdentifier(node) || ts.isVariableDeclaration(node)) {
    const typeInfo = getTypeInfo(node);
    if (typeInfo) {
      (node as ExtendedNode).__typeName = typeInfo.typeName;
      (node as ExtendedNode).__typeDeclaration = typeInfo.declaration;
    }
  }

  ts.forEachChild(node, printDebugInfoForMemberExpressions);
}

function isExternalDiagnostic(diagnostic: ts.Diagnostic, includedFiles: Record<string, boolean>): boolean {
  if (diagnostic.file) {
    const filePath = diagnostic.file.fileName;
    return !includedFiles[filePath];
  }
  return false;
}

// Global list to track modified nodes
const modifiedNodes: { node: ts.Node, flags: Partial<Record<ClosureInfoFlag, boolean>> }[] = [];

function assignClosureFlagToNode(node: ts.Node, flag: ClosureInfoFlag, value: boolean) {
  // Assign the flag
  node[flag] = value;
  // Log the assignment
  // console.info(`Assigned ${flag} = ${value} to node: ${ts.SyntaxKind[node.kind]} - "${node.getText()}"`);
  // Add to modifiedNodes if not already present, or update flags
  const existing = modifiedNodes.find(entry => entry.node === node);
  if (existing) {
    existing.flags[flag] = value;
  } else {
    modifiedNodes.push({ node, flags: { [flag]: value } });
  }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars, unused-imports/no-unused-vars
function reportFlaggedNodes(sourceFile: ts.SourceFile) {
  console.info(`\n=== Flagged Nodes Report ${sourceFile.fileName}===`);
  if (modifiedNodes.length === 0) {
    console.info("No nodes were flagged.");
    return;
  }
  modifiedNodes.forEach(({ node, flags }, index) => {
    console.info(`Node ${index + 1}: ${ts.SyntaxKind[node.kind]} - "${node.getText()}" from "${node.parent?.getText()}"`);
    console.info("  Flags:");
    for (const flag in flags) {
      if (flags[flag as ClosureInfoFlag] !== undefined) {
        console.info(`    ${flag}: ${flags[flag as ClosureInfoFlag]}`);
      }
    }
  });
  console.info("===========================\n");
}

/**
 * Flags arguments that need truthy-preserve-invalid handling.
 * This happens when a nullable argument is passed to a boolean parameter with a default value.
 * We need to preserve `invalid` so BrightScript can apply the default value.
 */
function flagArgumentsForTruthyDefaultHandling(callNode: ts.CallExpression, typeChecker: ts.TypeChecker) {
  const signature = typeChecker.getResolvedSignature(callNode);
  if (!signature) return;

  for (let i = 0; i < callNode.arguments.length; i++) {
    const arg = callNode.arguments[i];
    if (i >= signature.parameters.length) continue;

    const param = signature.parameters[i];
    const paramType = getCachedTypeOfSymbolAtLocation(typeChecker, param, callNode);
    const argType = getCachedType(typeChecker, arg);

    // Skip if argument is already strictly boolean
    if (isStrictBooleanType(argType)) continue;

    // Check: param is boolean, arg is nullable, and param has default value
    const paramIsBool = isStrictBooleanType(paramType);
    const argIsNullable = isNullableType(argType, typeChecker);

    const paramDecl = param.valueDeclaration;
    const paramHasDefault = paramDecl &&
                            ts.isParameter(paramDecl) &&
                            paramDecl.initializer !== undefined;

    if (paramIsBool && argIsNullable && paramHasDefault) {
      (arg as any)['_needsTruthyPreserveInvalid'] = true;
    }
  }
}

function assignClosureFlags(node: ts.Node, state: TranspileState, typeChecker: ts.TypeChecker) {

  // Handle VariableDeclaration (e.g., const runner = condition ? func1 : func2)
  if (ts.isVariableDeclaration(node) && node.initializer) {
    const initializer = node.initializer;

    // Check if initializer is a conditional expression with function references
    if (ts.isConditionalExpression(initializer)) {
      const trueBranch = initializer.whenTrue;
      const falseBranch = initializer.whenFalse;

      // Helper to check if an identifier is a module function declaration (should NOT be wrapped)
      const isModuleFunctionDeclaration = (identifier: ts.Identifier): boolean => {
        if (!ts.isIdentifier(identifier)) return false;
        let symbol = getCachedTypeSymbol(typeChecker, identifier);
        if (!symbol) return false;

        // Resolve import alias if needed (same as isRealFunction)
        if (symbol.flags & ts.SymbolFlags.Alias) {
          symbol = typeChecker.getAliasedSymbol(symbol);
        }

        if (!symbol || !symbol.declarations) return false;

        // Check if it's a function declaration in a module (SourceFile parent)
        return symbol.declarations.some(d => {
          if (ts.isFunctionDeclaration(d)) {
            const parent = d.parent;
            return parent && ts.isSourceFile(parent);
          }
          return false;
        });
      };

      // Check if branches are function references that need closure wrapping
      // Module function declarations should NOT be flagged
      let trueBranchNeedsClosure = false;
      let falseBranchNeedsClosure = false;

      if (ts.isIdentifier(trueBranch)) {
        // Don't flag module function declarations
        if (!isModuleFunctionDeclaration(trueBranch)) {
          const trueType = getCachedType(typeChecker, trueBranch);
          const hasCallSignatures = !!(trueType && trueType.getCallSignatures().length > 0);
          trueBranchNeedsClosure = hasCallSignatures;
        }
      }

      if (ts.isIdentifier(falseBranch)) {
        // Don't flag module function declarations
        if (!isModuleFunctionDeclaration(falseBranch)) {
          const falseType = getCachedType(typeChecker, falseBranch);
          const hasCallSignatures = !!(falseType && falseType.getCallSignatures().length > 0);
          falseBranchNeedsClosure = hasCallSignatures;
        }
      }

      const shouldFlag = trueBranchNeedsClosure || falseBranchNeedsClosure;

      if (shouldFlag && ts.isIdentifier(node.name)) {
        assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
      }
    } else if (ts.isIdentifier(node.name)) {
      // Check if initializer is a function reference
      const shouldFlag =
        initializer[ClosureInfoFlag.RequiresClosureCall] ||
        hasDeclaredClosureCallFlag(initializer, typeChecker) ||
        isFunctionReference(initializer, typeChecker);
      if (shouldFlag) {
        assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
      }
    }

    return;
  }

  if (ts.isCallExpression(node)) {
    const expression = node.expression;

    const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
    if (funcInfo) {
      assignFunctionInfo(node, funcInfo);
    }

    // Helper to check if expression is a variable pointing to module function declarations
    const isExpressionVariablePointingToModuleFunction = (expr: ts.Expression): boolean => {
      if (!ts.isIdentifier(expr)) return false;

      const symbol = getCachedTypeSymbol(typeChecker, expr);
      if (!symbol) return false;

      const declarations = symbol.getDeclarations();
      for (const decl of declarations || []) {
        if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) && decl.initializer) {
          if (ts.isConditionalExpression(decl.initializer)) {
            const trueBranch = decl.initializer.whenTrue;
            const falseBranch = decl.initializer.whenFalse;

            // Helper to check if a branch is a module function declaration
            const isModuleFuncBranch = (branch: ts.Expression): boolean => {
              if (!ts.isIdentifier(branch)) return false;
              let branchSymbol = getCachedTypeSymbol(typeChecker, branch);
              if (!branchSymbol) return false;

              if (branchSymbol.flags & ts.SymbolFlags.Alias) {
                branchSymbol = typeChecker.getAliasedSymbol(branchSymbol);
              }

              if (!branchSymbol || !branchSymbol.declarations) return false;

              return branchSymbol.declarations.some(d => {
                if (ts.isFunctionDeclaration(d)) {
                  const parent = d.parent;
                  return parent && ts.isSourceFile(parent);
                }
                return false;
              });
            };

            // If both branches are module functions, this variable points to a module function
            if (isModuleFuncBranch(trueBranch) && isModuleFuncBranch(falseBranch)) {
              return true;
            }
          }
        }
      }
      return false;
    };

    // Skip flagging if expression is a variable pointing to module function declarations
    const isModuleFunctionCall = isExpressionVariablePointingToModuleFunction(expression);

    if (isModuleFunctionCall) {
      // Don't flag calls to variables pointing to module functions, but continue processing for other aspects
    } else if (isFunctionReference(expression, typeChecker)) {
      assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
    } else if (ts.isCallExpression(expression)) {
      // Handle nested calls (e.g., outer()())
      const innerType = getCachedType(typeChecker, expression);
      if (innerType.getCallSignatures().length > 0) {
        assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
        assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
      }
    } else if (ts.isIdentifier(expression) && expression[ClosureInfoFlag.IsTranspiledAsClosure]) {
      assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
    } else if (ts.isNonNullExpression(expression) || (ts.isPropertyAccessExpression(node) && ts.isOptionalChain(node))) {
      // // Handle non-null expressions (e.g., foo!())
      // const innerType = getCachedType(typeChecker, expression);
      // if (innerType.getCallSignatures().length > 0) {
      //   assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
      //   assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      //   assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
      // }
    } else if (ts.isPropertyAccessExpression(expression)) {
      if (isFunctionReference(expression, typeChecker)) {
        assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
        assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
      }
    }
    //might not work for non identifier expressions
    const symbol = getCachedTypeSymbol(typeChecker, node.expression);
    if (!symbol) return false;

    // Check if the expression is already flagged as a closure (e.g., pointerToF)
    if (ts.isIdentifier(expression) && expression[ClosureInfoFlag.IsTranspiledAsClosure]) {
      // Don’t set RequiresClosureCall or IsTranspiledAsFunctionCall here—allow direct invocation
      console.info(`Direct invocation of closure-wrapped function: ${expression.getText()}(...)`);
      assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, false); // Ensure direct call
      assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, false); // Avoid double-wrapping
    }
    const rawInitializer = (symbol.valueDeclaration as any)?.initializer;
    if (rawInitializer) {
      const unwrappedInitializer = unwrapInnerTransparentExpressions(rawInitializer);
      if (rawInitializer.isTranspiledAsClosure || (unwrappedInitializer as any)?.isTranspiledAsClosure) {
        assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
        assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
      }
    }

    // Flag arguments that need truthy-preserve-invalid handling for default parameters
    flagArgumentsForTruthyDefaultHandling(node, typeChecker);

    return;
  }

  if (ts.isPropertyAccessExpression(node)) {
    const parent = node.parent;
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.left === node) return;

    if (isConditionalContext(node)) {
      return;
    }

    const symbol = getCachedTypeSymbol(typeChecker, node.name);
    const isMethod = symbol?.declarations?.some(d => ts.isMethodDeclaration(d) || ts.isMethodSignature(d));

    // Skip methods when invoked, but not function-typed properties
    // if (isMethod && ts.isCallExpression(parent) && parent.expression === node) return;
    if (isMethod && (ts.isNonNullExpression(node.parent) && isDirectlyInvoked(node.parent)) || isDirectlyInvoked(node)) return;

    // Set requiresInstanceThisArg for method pointers passed as call arguments
    if (isMethod && ts.isCallExpression(parent) && parent.expression !== node && parent.arguments.includes(node)) {
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresInstanceThisArg, true);
      const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
      if (funcInfo) {
        assignFunctionInfo(node, funcInfo);
      }

    }

    // NEW: Use isFunctionReference to check if this property access is a function reference
    if (isFunctionReference(node, typeChecker)) {
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true); // Flag the property name (e.g., 'adder')
      const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
      if (funcInfo) {
        assignFunctionInfo(node, funcInfo);
      }
    }

    // Fallback: Check if the property has a call signature or its declarations are flagged
    if (hasCallSignature(node) || (symbol?.declarations?.some(d => d[ClosureInfoFlag.RequiresClosureCall]))) {
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
      const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
      if (funcInfo) {
        assignFunctionInfo(node, funcInfo);
      }
    }

    if (isMethod) {
      assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsClosure, true);
      const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
      if (funcInfo) {
        assignFunctionInfo(node, funcInfo);
      }
    }

    return;
  }

  if (ts.isCallExpression(node)) {
    const expression = node.expression;
    if (isFunctionReference(expression, typeChecker)) {
      assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
      if (funcInfo) {
        assignFunctionInfo(node, funcInfo);
      }
      const funcInfo2 = computeFunctionInfoForTarget(expression, typeChecker);
      if (funcInfo2) {
        assignFunctionInfo(node, funcInfo);
      }
    }
    return;
  }

  if (ts.isParameter(node)) {
    const paramType = getCachedType(typeChecker, node);
    if (paramType?.getCallSignatures().length > 0 || isFunctionReference(node, typeChecker)) {
      assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
    }

    // ✅ NEW: If the parameter comes from a function argument that requires closure handling, inherit the flag
    const parent = node.parent;
    if (ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) || ts.isArrowFunction(parent)) {
      const paramIndex = parent.parameters.indexOf(node);
      const functionSymbol = getCachedTypeSymbol(typeChecker, parent.name!);

      if (functionSymbol) {
        const functionDeclarations = functionSymbol.declarations;
        for (const decl of functionDeclarations) {
          if (ts.isCallExpression(decl.parent)) {
            const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
            const argument = decl.parent.arguments[paramIndex];
            if (argument && (argument[ClosureInfoFlag.RequiresClosureCall] || isFunctionReference(argument, typeChecker))) {
              assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
              if (funcInfo) {
                assignFunctionInfo(node.name, funcInfo);
              }

            }
          }
        }
      }
    }
  }

  if (ts.isPropertyDeclaration(node)) {
    if (hasCallSignature(node) || isFunctionReference(node, typeChecker)) {
      assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
      const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
      if (funcInfo) {
        assignFunctionInfo(node, funcInfo);
      }
    }
    return;
  }

  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const left = node.left;
    const right = node.right;


    // Handle PropertyAccessExpression assignments (e.g., obj.method = func)
    if ((right[ClosureInfoFlag.RequiresClosureCall] || isFunctionReference(right, typeChecker)) && ts.isPropertyAccessExpression(left)) {
      assignClosureFlagToNode(left, ClosureInfoFlag.RequiresClosureCall, true);
      // NEW: Also flag the property name (e.g., 'adder') and its symbol
      assignClosureFlagToNode(left.name, ClosureInfoFlag.RequiresClosureCall, true);

      const symbol = getCachedTypeSymbol(typeChecker, left.name);
      if (symbol) {
        symbol.declarations?.forEach(d => assignClosureFlagToNode(d, ClosureInfoFlag.RequiresClosureCall, true));
      }
    }

    // Handle Identifier assignments (e.g., const runner = func or const runner = condition ? func1 : func2)
    if (ts.isIdentifier(left)) {
      // Helper to check if an identifier is a module function declaration (should NOT be wrapped)
      const isModuleFunctionDeclaration = (identifier: ts.Identifier): boolean => {
        if (!ts.isIdentifier(identifier)) return false;
        let symbol = getCachedTypeSymbol(typeChecker, identifier);
        if (!symbol) return false;

        // Resolve import alias if needed (same as isRealFunction)
        if (symbol.flags & ts.SymbolFlags.Alias) {
          symbol = typeChecker.getAliasedSymbol(symbol);
        }

        if (!symbol || !symbol.declarations) return false;

        // Check if it's a function declaration in a module (SourceFile parent)
        return symbol.declarations.some(d => {
          if (ts.isFunctionDeclaration(d)) {
            const parent = d.parent;
            return parent && ts.isSourceFile(parent);
          }
          return false;
        });
      };

      // Check if right side is a function reference or conditional expression with function references
      let shouldFlag = false;

      if (ts.isConditionalExpression(right)) {
        // Check both branches of the conditional
        const trueBranch = right.whenTrue;
        const falseBranch = right.whenFalse;

        // Don't flag if both branches are module function declarations
        const trueIsModuleFunc = ts.isIdentifier(trueBranch) && isModuleFunctionDeclaration(trueBranch);
        const falseIsModuleFunc = ts.isIdentifier(falseBranch) && isModuleFunctionDeclaration(falseBranch);

        if (trueIsModuleFunc && falseIsModuleFunc) {
          shouldFlag = false; // Both branches are module functions, don't flag
        } else {
          shouldFlag = (trueBranch[ClosureInfoFlag.RequiresClosureCall] || (ts.isIdentifier(trueBranch) && !trueIsModuleFunc && isFunctionReference(trueBranch, typeChecker))) ||
                       (falseBranch[ClosureInfoFlag.RequiresClosureCall] || (ts.isIdentifier(falseBranch) && !falseIsModuleFunc && isFunctionReference(falseBranch, typeChecker)));
        }
      } else {
        // For non-conditional assignments, check if right side is a module function
        const rightIsModuleFunc = ts.isIdentifier(right) && isModuleFunctionDeclaration(right);
        if (!rightIsModuleFunc) {
          shouldFlag =
            right[ClosureInfoFlag.RequiresClosureCall] ||
            hasDeclaredClosureCallFlag(right, typeChecker) ||
            isFunctionReference(right, typeChecker);
        }
      }

      if (shouldFlag) {
        assignClosureFlagToNode(left, ClosureInfoFlag.RequiresClosureCall, true);
        const leftSymbol = getCachedTypeSymbol(typeChecker, left);
        leftSymbol?.getDeclarations()?.forEach(decl => {
          if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)) {
            assignClosureFlagToNode(decl.name, ClosureInfoFlag.RequiresClosureCall, true);
          }
        });
      }
    }

    return;
  }

  if (ts.isIdentifier(node)) {
    if (isConditionalContext(node)) {
      return; // Early exit for cases like if (someFuncPointer)
    }

    // Helper to check if an identifier references a variable that points to a module function declaration
    const isVariablePointingToModuleFunction = (identifier: ts.Identifier): boolean => {
      const symbol = getCachedTypeSymbol(typeChecker, identifier);
      if (!symbol) return false;

      // Check if this identifier is a variable declaration
      const declarations = symbol.getDeclarations();
      for (const decl of declarations || []) {
        if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name) && decl.initializer) {
          // Check if the initializer is a conditional expression with module function branches
          if (ts.isConditionalExpression(decl.initializer)) {
            const trueBranch = decl.initializer.whenTrue;
            const falseBranch = decl.initializer.whenFalse;

            // Helper to check if a branch is a module function declaration
            const isModuleFuncBranch = (branch: ts.Expression): boolean => {
              if (!ts.isIdentifier(branch)) return false;
              let branchSymbol = getCachedTypeSymbol(typeChecker, branch);
              if (!branchSymbol) return false;

              if (branchSymbol.flags & ts.SymbolFlags.Alias) {
                branchSymbol = typeChecker.getAliasedSymbol(branchSymbol);
              }

              if (!branchSymbol || !branchSymbol.declarations) return false;

              return branchSymbol.declarations.some(d => {
                if (ts.isFunctionDeclaration(d)) {
                  const parent = d.parent;
                  return parent && ts.isSourceFile(parent);
                }
                return false;
              });
            };

            // If both branches are module functions, this variable points to a module function
            if (isModuleFuncBranch(trueBranch) && isModuleFuncBranch(falseBranch)) {
              return true;
            }
          }
        }
      }
      return false;
    };

    if (isFunctionReference(node, typeChecker)) {
      // Don't flag if this identifier references a variable pointing to a module function
      if (isVariablePointingToModuleFunction(node)) {
        return; // Don't flag module function references
      }

      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
    }
    const { valueNode, parent } = unwrapOuterTransparentExpressions(node);

    // Exclude invocation and declaration contexts
    const isInvokedOrDeclared =
      (!!parent && ts.isCallExpression(parent) && parent.expression === valueNode) || // e.g., _add(), (_add as any)()
      (ts.isPropertyAccessExpression(node.parent) &&
        ts.isCallExpression(node.parent.parent) &&
        node.parent.parent.expression === node.parent) || // e.g., this.setOnAdd(...)
      (ts.isFunctionDeclaration(node.parent) && node.parent.name === node) || // e.g., function _add(...)
      (ts.isMethodDeclaration(node.parent) && node.parent.name === node); // e.g., configure() {...}

    // Include assignments and argument passing as valid contexts for wrapping
    const isAssignedOrPassed =
      (!!parent && ts.isVariableDeclaration(parent) && parent.initializer === valueNode) ||
      (!!parent && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === valueNode) ||
      (!!parent && ts.isCallExpression(parent) && parent.arguments && parent.arguments.includes(valueNode as ts.Expression)) ||
      isConditionalBranchPassedAsCallArgument(valueNode) ||
      (!!parent && ts.isArrayLiteralExpression(parent) && parent.elements.includes(valueNode as ts.Expression)) || // e.g., [task1, task2]
      // Object-literal property values: { key: task1 } / { task1 }. The value's
      // parent is the PropertyAssignment (or ShorthandPropertyAssignment), NOT
      // the ObjectLiteralExpression — checking node.parent for the object
      // literal never matched, so bare function references escaped unwrapped
      // and later crashed on arity when invoked via hs_callable_invoke.
      // Scoped to FUNCTION-TYPED PROPERTY members only: METHOD-signature
      // members (make(): T) get direct dispatch-free `()` call sites and must
      // stay raw (mirrors the HS-1135 contract).
      isFunctionPropertyValueInObjectLiteral(valueNode, typeChecker);

    // Debug logging to verify
    if (isRealFunction(node, typeChecker)) {
      // console.info(`Identifier: ${node.getText()}, isInvokedOrDeclared: ${isInvokedOrDeclared}, isAssignedOrPassed: ${isAssignedOrPassed}`);
      // Generated struct exports are constructor/factory entry points. Their
      // consumers deliberately retain the raw BrightScript function and call
      // it directly (for example, screen/view constructor registries). Turning
      // one into an hs_function_create value makes that direct call invalid.
      //
      // Keep the general BUG-4 wrapping rule for ordinary module callbacks;
      // only the canonical generated-struct factory source is exempt.
      if (!isInvokedOrDeclared && isAssignedOrPassed && !isGeneratedStructFactoryReference(node, typeChecker)) {
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsClosure, true);
        if (valueNode !== node) {
          assignClosureFlagToNode(valueNode, ClosureInfoFlag.IsTranspiledAsClosure, true);
        }
        const funcInfo = computeFunctionInfoForTarget(node, typeChecker);
        if (funcInfo) {
          assignFunctionInfo(node, funcInfo);
        }
        if (parent && ts.isVariableDeclaration(parent) && parent.initializer === valueNode && ts.isIdentifier(parent.name)) {
          assignClosureFlagToNode(parent.name, ClosureInfoFlag.RequiresClosureCall, true);
        } else if (
          parent &&
          ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          parent.right === valueNode &&
          ts.isIdentifier(parent.left)
        ) {
          assignClosureFlagToNode(parent.left, ClosureInfoFlag.RequiresClosureCall, true);
          const leftSymbol = getCachedTypeSymbol(typeChecker, parent.left);
          leftSymbol?.getDeclarations()?.forEach(decl => {
            if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)) {
              assignClosureFlagToNode(decl.name, ClosureInfoFlag.RequiresClosureCall, true);
            }
          });
        }
        // ES6 shorthand `{ add }`: the identifier is simultaneously the property
        // NAME and VALUE. Babel splits it into separate key/value nodes whose
        // `tsNode` both back-map to the ShorthandPropertyAssignment (not this
        // inner identifier), so the emit-side closure wrap keyed on the value's
        // tsNode never sees the flag. Mirror the flag + function info onto the
        // ShorthandPropertyAssignment so the value renders as an
        // hs_function_create closure like the longhand `{ add: add }` form.
        if (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) {
          assignClosureFlagToNode(node.parent, ClosureInfoFlag.IsTranspiledAsClosure, true);
          if (funcInfo) {
            assignFunctionInfo(node.parent, funcInfo);
          }
        }
      }
    }
    return;
  }

}

function isTransparentExpressionWrapper(
  node: ts.Node | undefined
): node is ts.ParenthesizedExpression | ts.AsExpression | ts.TypeAssertion | ts.NonNullExpression | ts.SatisfiesExpression {
  return !!node && (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  );
}

function unwrapOuterTransparentExpressions(node: ts.Node): { valueNode: ts.Node; parent: ts.Node | undefined } {
  let valueNode = node;
  let parent = node.parent;
  while (isTransparentExpressionWrapper(parent) && parent.expression === valueNode) {
    valueNode = parent;
    parent = parent.parent;
  }
  return { valueNode, parent };
}

function unwrapInnerTransparentExpressions(node: ts.Node): ts.Node {
  let current = node;
  while (isTransparentExpressionWrapper(current)) {
    current = current.expression;
  }
  return current;
}

function isVariableInitializedToClosure(
  decl: ts.VariableDeclaration,
  typeChecker: ts.TypeChecker,
  visited = new Set<ts.Symbol>()
): boolean {
  if (!decl.initializer) {
    return false;
  }
  const unwrappedInit = unwrapInnerTransparentExpressions(decl.initializer);
  if (ts.isArrowFunction(unwrappedInit) || ts.isFunctionExpression(unwrappedInit)) {
    return true;
  }
  if (!ts.isIdentifier(unwrappedInit)) {
    return false;
  }
  if (isRealFunction(unwrappedInit, typeChecker) && !isGeneratedStructFactoryReference(unwrappedInit, typeChecker)) {
    return true;
  }
  let initSymbol = getCachedTypeSymbol(typeChecker, unwrappedInit);
  if (!initSymbol) {
    return false;
  }
  if (initSymbol.flags & ts.SymbolFlags.Alias) {
    initSymbol = typeChecker.getAliasedSymbol(initSymbol);
  }
  if (!initSymbol || visited.has(initSymbol)) {
    return false;
  }
  visited.add(initSymbol);
  for (const initDecl of initSymbol.getDeclarations() || []) {
    if (ts.isVariableDeclaration(initDecl) && isVariableInitializedToClosure(initDecl, typeChecker, visited)) {
      return true;
    }
  }
  return false;
}

function hasDeclaredClosureCallFlag(
  node: ts.Node,
  typeChecker: ts.TypeChecker,
  visited = new Set<ts.Symbol>()
): boolean {
  const inner = unwrapInnerTransparentExpressions(node);
  if (inner[ClosureInfoFlag.RequiresClosureCall] || inner[ClosureInfoFlag.IsTranspiledAsClosure]) {
    return true;
  }
  if (!ts.isIdentifier(inner)) {
    return false;
  }
  let symbol = getCachedTypeSymbol(typeChecker, inner);
  if (!symbol) {
    return false;
  }
  if (symbol.flags & ts.SymbolFlags.Alias) {
    symbol = typeChecker.getAliasedSymbol(symbol);
  }
  if (!symbol || visited.has(symbol)) {
    return false;
  }
  visited.add(symbol);
  const declarations = symbol.getDeclarations();
  for (const decl of declarations || []) {
    if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)) {
      if (decl.name[ClosureInfoFlag.RequiresClosureCall]) {
        return true;
      }
      if (isVariableInitializedToClosure(decl, typeChecker, new Set(visited))) {
        return true;
      }
      if (decl.initializer && hasDeclaredClosureCallFlag(decl.initializer, typeChecker, visited)) {
        return true;
      }
    }
  }
  return false;
}

// A callback passed through a ternary still crosses the same closure ABI boundary
// as a direct call argument. Walk only through consequent/alternate positions so
// ternary conditions and ternaries assigned to locals retain their existing raw
// module-function behavior. The loop naturally handles nested ternaries.
function isConditionalBranchPassedAsCallArgument(node: ts.Node): boolean {
  let valueNode = unwrapOuterTransparentExpressions(node).valueNode;
  let isConditionalBranch = false;

  while (
    ts.isConditionalExpression(valueNode.parent) &&
    (valueNode.parent.whenTrue === valueNode || valueNode.parent.whenFalse === valueNode)
  ) {
    valueNode = unwrapOuterTransparentExpressions(valueNode.parent).valueNode;
    isConditionalBranch = true;
  }

  return isConditionalBranch &&
    !!valueNode.parent &&
    ts.isCallExpression(valueNode.parent) &&
    valueNode.parent.arguments.includes(valueNode as ts.Expression);
}

function hasCallSignature(node: ts.Node): boolean {
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return false;
  const type = getCachedType(typeChecker, node);
  if (!type) return false;
  return type.getCallSignatures().length > 0;
}


// True when `node` is the VALUE of an object-literal property whose
// contextual-type member is a function-typed PROPERTY (make: () => T) — i.e.
// NOT a METHOD signature (make(): T). Function-typed properties are invoked
// through hs_callable_invoke dual dispatch, so a named-function value must be
// closure-wrapped to be arity-safe. Method-signature members emit direct
// dispatch-free `()` calls and must remain raw functions (see HS-1135).
// Untyped object literals (no contextual type) count as property values: their
// call sites already use closure-aware dispatch because arrow values in the
// same position produce closures.
function isFunctionPropertyValueInObjectLiteral(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
  const prop = node.parent;
  let propName: ts.PropertyName | undefined;
  if (ts.isPropertyAssignment(prop) && prop.initializer === node) {
    propName = prop.name;
  } else if (ts.isShorthandPropertyAssignment(prop) && prop.name === node) {
    propName = prop.name;
  } else {
    return false;
  }
  const objectLiteral = prop.parent;
  if (!objectLiteral || !ts.isObjectLiteralExpression(objectLiteral)) {
    return false;
  }
  // Resolve the member key text (same forms HS-1135 handles).
  let keyText: string | undefined;
  if (ts.isIdentifier(propName) || ts.isStringLiteral(propName) || ts.isNumericLiteral(propName)) {
    keyText = propName.text;
  } else if (ts.isComputedPropertyName(propName)) {
    const expr = propName.expression;
    if (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr)) {
      keyText = expr.text;
    }
  }
  if (keyText) {
    const contextualType = typeChecker.getContextualType(objectLiteral);
    const memberSymbol = contextualType ? typeChecker.getPropertyOfType(contextualType, keyText) : undefined;
    const isMethodSignatureMember = !!memberSymbol?.declarations?.some(
      (d) => ts.isMethodSignature(d) || ts.isMethodDeclaration(d)
    );
    if (isMethodSignatureMember) {
      return false; // direct-dispatch member: keep the raw function value
    }
  }
  return true;
}

function isFunctionReference(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node)) {
    node = node.expression;
  }
  // Extend to handle Identifier, PropertyAccessExpression, and ElementAccessExpression
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) {
    return false;
  }

  let reference: ts.Expression = node;
  let parent = node.parent;
  while (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent) || ts.isNonNullExpression(parent) || ts.isSatisfiesExpression(parent)) {
    reference = parent;
    parent = parent.parent;
  }

  // Skip declaration contexts (class/function/method declarations, type nodes)
  if (ts.isClassDeclaration(parent) && (ts.isIdentifier(node) && parent.name === node)) return false;
  if (ts.isFunctionDeclaration(parent) && (ts.isIdentifier(node) && parent.name === node)) return false;
  if (ts.isMethodDeclaration(parent) && (ts.isIdentifier(node) && parent.name === node)) return false;
  if (ts.isTypeReferenceNode(parent) || ts.isTypeNode(parent)) return false;

  // Check if the node is a parameter in any ancestor
  let ancestor = parent;
  while (ancestor) {
    if (ts.isParameter(ancestor) && (ts.isIdentifier(node) && ancestor.name === node)) return false;
    ancestor = ancestor.parent;
  }

  // Define contexts where this might be a function reference
  const isInvocation = ts.isCallExpression(parent) && parent.expression === reference;
  const isVarAssignmentRHS = (ts.isVariableDeclaration(parent) && parent.initializer === reference) ||
    (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === reference && ts.isIdentifier(parent.left));
  const isPropertyAccessForMethod = ts.isPropertyAccessExpression(node) && isClassMethodOrFunctionPointer(node, typeChecker);
  // Shorthand object-literal property value `{ add }`: the identifier IS the
  // property-name node, so none of the above contexts match. It is still a
  // function reference used as a value (mirrors the longhand `{ add: add }`),
  // so accept it here and rely on the shorthand-aware symbol resolution below.
  const isShorthandPropertyValue = ts.isShorthandPropertyAssignment(parent) && parent.name === node;

  if (!isInvocation && !isVarAssignmentRHS && !isPropertyAccessForMethod && !isShorthandPropertyValue) {
    return false;
  }

  // ElementAccessExpression: Check the type or symbol
  if (ts.isElementAccessExpression(node)) {
    if (isInvocation && ts.isStringLiteral(node.argumentExpression)) {
      const propertySymbol = typeChecker.getPropertyOfType(getCachedType(typeChecker, node.expression), node.argumentExpression.text);
      if (propertySymbol?.declarations?.some(d => ts.isMethodDeclaration(d) || ts.isMethodSignature(d))) {
        return false;
      }
    }
    const type = getCachedType(typeChecker, reference);
    if (type && type.getCallSignatures().length > 0) {
      return true; // Callable type (e.g., Function from Function[])
    }
    // Fallback: Check the base array’s type or flags
    const baseSymbol = getCachedTypeSymbol(typeChecker, node.expression); // e.g., "eventHandlers"
    if (baseSymbol?.declarations?.some(d => {
      const type = getCachedType(typeChecker, d);
      return type && type.getCallSignatures().length > 0;
    })) {
      return true;
    }
    return type?.symbol?.escapedName === 'Function' || (type?.symbol?.flags & ts.SymbolFlags.Function) > 0;
  }

  const symbol = resolveValueSymbolForNode(node, typeChecker);
  if (!symbol) return false;

  if (symbol.declarations?.some(d => ts.isImportSpecifier(d) || ts.isImportClause(d) || ts.isExportSpecifier(d))) {
    return isImportedFunctionObject(symbol, typeChecker);
  }

  if (ts.isPropertyAccessExpression(node)) {
    if (isConditionalContext(node)) {
      return; // Early exit for cases like if (someFuncPointer)
    }
    const propertySymbol = getCachedTypeSymbol(typeChecker, node.name);
    const isRegularMethod = propertySymbol?.declarations?.some(d => ts.isMethodDeclaration(d) || ts.isMethodSignature(d));
    if (isRegularMethod) {
      if (isInvocation) {
        return false; // Direct method call
      }
      if (isVarAssignmentRHS || (ts.isCallExpression(parent) && parent.arguments.includes(reference))) {
        return true; // Method reference being passed/assigned
      }
      return false;
    }
    if (propertySymbol?.declarations?.some(d => d[ClosureInfoFlag.RequiresClosureCall] || d[ClosureInfoFlag.IsTranspiledAsClosure])) {
      return true;
    }
    const type = getCachedType(typeChecker, reference);
    if (type?.getCallSignatures().length > 0) {
      return true;
    }
    return type?.symbol?.escapedName === 'Function' || (type?.symbol?.flags & ts.SymbolFlags.Function) > 0;
  }

  return isFunctionObject(node, typeChecker) ||
    (reference !== node && !isRealFunction(node, typeChecker) && getCachedType(typeChecker, reference).getCallSignatures().length > 0);
}

// Resolve the VALUE symbol a node references. For an ES6 shorthand property
// (`{ add }`), the identifier is simultaneously the property-name node, so
// `getSymbolAtLocation` returns the object-literal PROPERTY symbol (of the
// literal type) rather than the in-scope local. TS exposes
// `getShorthandAssignmentValueSymbol` for exactly this — it resolves to the
// value the shorthand stands for (the local `const`/function). Everywhere else
// this is the ordinary cached symbol. Without this, a shorthand whose value is
// a module function was invisible to isRealFunction/isFunctionReference, so the
// BUG-4 closure wrap never fired and the value emitted as a bare (fixed-arity)
// reference that crashed with &hf1 on over-arity dispatch.
function resolveValueSymbolForNode(node: ts.Node, typeChecker: ts.TypeChecker): ts.Symbol | undefined {
  if (
    ts.isIdentifier(node) &&
    ts.isShorthandPropertyAssignment(node.parent) &&
    node.parent.name === node
  ) {
    const valueSymbol = typeChecker.getShorthandAssignmentValueSymbol(node.parent);
    if (valueSymbol) return valueSymbol;
  }
  return getCachedTypeSymbol(typeChecker, ts.isIdentifier(node) ? node : (node as ts.PropertyAccessExpression).name);
}

function isGeneratedStructFactoryReference(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) {
    return false;
  }

  const symbol = resolveValueSymbolForNode(node, typeChecker);
  if (!symbol) return false;

  const resolvedSymbol = symbol.flags & ts.SymbolFlags.Alias
    ? typeChecker.getAliasedSymbol(symbol)
    : symbol;

  return resolvedSymbol.declarations?.some((declaration) =>
    ts.isFunctionDeclaration(declaration) &&
    /-generated-struct\.tsx?$/.test(declaration.getSourceFile().fileName.replace(/\\/g, '/'))
  ) ?? false;
}

function isRealFunction(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) {
    return false;
  }

  const symbol = resolveValueSymbolForNode(node, typeChecker);
  if (!symbol || !symbol.declarations) return false;

  let resolvedSymbol = symbol;
  if (symbol.flags & ts.SymbolFlags.Alias) {
    resolvedSymbol = typeChecker.getAliasedSymbol(symbol); // Resolve import alias
  }

  return resolvedSymbol?.declarations?.some(decl => {
    const parent = decl.parent;
    if (ts.isFunctionDeclaration(decl) && parent && ts.isSourceFile(parent)) {
      return true; // Local or imported module/global function
    }
    if (ts.isMethodDeclaration(decl)) {
      return true; // Class method
    }
    return false; // Exclude VariableDeclaration with function initializers
  });
}

// New helper to check if an imported function matches our rule (arrow function, function expression, or Function type)
function isImportedFunctionObject(symbol: ts.Symbol, typeChecker: ts.TypeChecker): boolean {
  // Named imports point at aliases. An exported arrow (including an async
  // arrow) or closure-wrapped function value lives in a closure object,
  // unlike a module function declaration.
  if (symbol.flags & ts.SymbolFlags.Alias) {
    const target = typeChecker.getAliasedSymbol(symbol).valueDeclaration;
    if (target && ts.isVariableDeclaration(target) && isVariableInitializedToClosure(target, typeChecker)) {
      return true;
    }
  }
  if (!symbol.declarations) return false;

  for (const decl of symbol.declarations) {
    // Handle import specifiers (e.g., import { sum } from './module')
    if (ts.isImportSpecifier(decl)) {
      const importClause = decl.parent.parent;
      const moduleSpecifier = importClause.parent.moduleSpecifier;
      if (ts.isStringLiteral(moduleSpecifier)) {
        const moduleName = moduleSpecifier.text;
        const moduleSymbol = getCachedTypeSymbol(typeChecker, moduleSpecifier);
        if (moduleSymbol) {
          const exportSymbol = typeChecker.getExportSymbolOfSymbol(symbol);
          if (exportSymbol) {
            return isFunctionObjectInModule(exportSymbol, typeChecker, moduleName);
          }
        }
      }
    }
    // Handle export specifiers (e.g., re-exports)
    else if (ts.isExportSpecifier(decl)) {
      const exportClause = decl.parent.parent;
      const moduleSpecifier = exportClause?.moduleSpecifier;
      if (ts.isStringLiteral(moduleSpecifier)) {
        const moduleName = moduleSpecifier.text;
        const moduleSymbol = getCachedTypeSymbol(typeChecker, moduleSpecifier);
        if (moduleSymbol) {
          const exportSymbol = typeChecker.getExportSymbolOfSymbol(symbol);
          if (exportSymbol) {
            return isFunctionObjectInModule(exportSymbol, typeChecker, moduleName);
          }
        }
      }
    }
    // Handle direct declarations in the module
    else if (ts.isFunctionDeclaration(decl)) {
      // Top-level function declarations are not wrapped (per your rule)
      return false;
    } else if (ts.isVariableDeclaration(decl)) {
      const initializer = decl.initializer;
      if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) {
        return true; // Arrow function or function expression → Wrap in BrightScript function object
      }
      const type = getCachedType(typeChecker, decl);
      if (type && (typeChecker.typeToString(type) === 'Function' || type.getCallSignatures().length > 0)) {
        return true; // Function type or callable → Wrap
      }
    }
  }
  return false;
}

function isFunctionObject(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
  const type = getCachedType(typeChecker, node);
  if (type && type.symbol) {
    const symbol = type.symbol;
    if (symbol.flags & ts.SymbolFlags.Function) {
      // Check if any declaration is in a module or class context
      if (symbol.declarations?.some(decl => {
        const parent = decl.parent;
        return parent && (
          ts.isSourceFile(parent) || // Module/global function
          ts.isClassDeclaration(parent) // Class method
        );
      })) {
        return false; // Module function or class method, no closure handling
      }
    }
  }
  // Proceed with existing checks
  if (ts.isIdentifier(node)) {
    const symbol = getCachedTypeSymbol(typeChecker, node);
    if (!symbol) return false;

    if (symbol.declarations?.some(d => ts.isFunctionDeclaration(d) && d.parent && ts.isSourceFile(d.parent))) {
      return false; // Top-level function declaration
    }

    if (type && (typeChecker.typeToString(type) === 'Function' || type.getCallSignatures().length > 0)) {
      return true; // Function type or callable, requires wrapping
    }

    if (symbol.declarations?.some(d => ts.isVariableDeclaration(d))) {
      for (const decl of symbol.declarations) {
        if (ts.isVariableDeclaration(decl)) {
          const initializer = decl.initializer;
          if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
            return true; // Arrow function or function expression
          }
        }
      }
    }
  }
  return false;
}

function isClassMethodOrFunctionPointer(node: ts.PropertyAccessExpression, typeChecker: ts.TypeChecker): boolean {
  const symbol = getCachedTypeSymbol(typeChecker, node.name);
  if (!symbol) return false;

  return symbol.declarations?.some(d =>
    ts.isMethodDeclaration(d) ||
    ts.isMethodSignature(d) ||
    ts.isFunctionDeclaration(d) ||
    ts.isFunctionExpression(d) ||
    ts.isArrowFunction(d)
  ) || false;
}

// Helper to check if a function in a module needs wrapping
function isFunctionObjectInModule(symbol: ts.Symbol, typeChecker: ts.TypeChecker, moduleName: string): boolean {
  if (!symbol.declarations) return false;

  for (const decl of symbol.declarations) {
    if (ts.isFunctionDeclaration(decl)) {
      return false; // Top-level function declaration → No wrapping
    } else if (ts.isVariableDeclaration(decl)) {
      const initializer = decl.initializer;
      if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) {
        return true; // Arrow function or function expression → Wrap
      }
      const type = getCachedType(typeChecker, decl);
      if (type && (typeChecker.typeToString(type) === 'Function' || type.getCallSignatures().length > 0)) {
        return true; // Function type or callable → Wrap
      }
    }
  }
  return false;
}


///////////////////
///////////////////
///////////////////
///////////////////
///////////////////

function getResolvedFunctionDeclaration(node: ts.Node, typeChecker: ts.TypeChecker): ts.Node | null {
  // Handle common node types that might resolve to a function
  let symbol: ts.Symbol | undefined;

  if (ts.isIdentifier(node)) {
    symbol = getCachedTypeSymbol(typeChecker, node);
  } else if (ts.isPropertyAccessExpression(node)) {
    symbol = getCachedTypeSymbol(typeChecker, node.name);
  } else if (ts.isElementAccessExpression(node)) {
    // Handle array-like access (e.g., arr[0])
    const type = getCachedType(typeChecker, node);
    if (type && type.getCallSignatures().length > 0) {
      // Check the base expression for a declaration
      const baseSymbol = getCachedTypeSymbol(typeChecker, node.expression); // e.g., "arr"
      if (baseSymbol && baseSymbol.declarations && baseSymbol.declarations.length > 0) {
        const baseDecl = baseSymbol.declarations[0];
        if (ts.isVariableDeclaration(baseDecl) || ts.isPropertyDeclaration(baseDecl)) {
          return baseDecl.initializer && (ts.isArrowFunction(baseDecl.initializer) || ts.isFunctionExpression(baseDecl.initializer))
            ? baseDecl.initializer
            : baseDecl;
        }
      }
      // Fallback to type symbol if no base declaration
      symbol = type.symbol;
      if (type.symbol && (type.symbol.escapedName === 'Function' || (type.symbol.flags & ts.SymbolFlags.Function) > 0)) {
        // Type indicates a function, but no specific declaration—return null and let caller decide
        return null;
      }
    } else {
      return null; // Not callable
    }
  } else if (ts.isNonNullExpression(node)) {
    // Recursively resolve the inner expression, ignoring the "!" operator
    return getResolvedFunctionDeclaration(node.expression, typeChecker);
  } else if (ts.isCallExpression(node)) {
    // Recursively resolve the callee
    return getResolvedFunctionDeclaration(node.expression, typeChecker);
  } else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    // Direct function nodes
    return node;
  } else {
    return null; // Not a function-related node
  }

  if (!symbol || !symbol.declarations || symbol.declarations.length === 0) {
    return null;
  }

  // Resolve aliases (e.g., imports)
  let resolvedSymbol = symbol;
  if (symbol.flags & ts.SymbolFlags.Alias) {
    resolvedSymbol = typeChecker.getAliasedSymbol(symbol);
  }

  // Find the first function-like declaration
  for (const decl of resolvedSymbol.declarations) {
    if (ts.isFunctionDeclaration(decl) || ts.isMethodDeclaration(decl) ||
      ts.isArrowFunction(decl) || ts.isFunctionExpression(decl)) {
      return decl;
    } else if (ts.isPropertyDeclaration(decl) && decl.initializer) {
      if (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) {
        return decl.initializer;
      }
    } else if (ts.isVariableDeclaration(decl) && decl.initializer) {
      if (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) {
        return decl.initializer;
      }
    }
  }

  // Leverage existing utilities for validation
  if (isRealFunction(node, typeChecker) || isFunctionReference(node, typeChecker)) {
    // If utilities confirm it’s a function but no direct match, use first declaration
    return resolvedSymbol.declarations[0];
  }

  return null; // No function declaration found
}

//Sadly this is not quite working right
function computeFunctionInfoForTarget(node: ts.Node, typeChecker: ts.TypeChecker): FunctionInfo | null {
  // console.info(`Computing FunctionInfo for ${ts.SyntaxKind[node.kind]}: "${node.getText()}"`);

  const declaration = getResolvedFunctionDeclaration(node, typeChecker);
  if (!declaration) {
    // console.info(`No declaration found for ${ts.SyntaxKind[node.kind]}: "${node.getText()}"`);
    return null;
  }

  // console.info(`Found declaration: ${ts.SyntaxKind[declaration.kind]} - "${declaration.getText()}"`);

  let funcNode: ts.Node | null = null;
  if (ts.isPropertyDeclaration(declaration) && declaration.initializer) {
    if (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)) {
      funcNode = declaration.initializer;
      // console.info(`Using initializer: ${ts.SyntaxKind[funcNode.kind]} - "${funcNode.getText()}"`);
    } else {
      // console.info(`Initializer is not a function: ${ts.SyntaxKind[declaration.initializer.kind]} - "${declaration.initializer.getText()}"`);
      return null;
    }
  } else if (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration) ||
    ts.isArrowFunction(declaration) || ts.isFunctionExpression(declaration)) {
    funcNode = declaration;
    // console.info(`Direct function node: ${ts.SyntaxKind[funcNode.kind]} - "${funcNode.getText()}"`);
  } else {
    // Fallback: Check the declared type to infer function-ness
    const declaredType = getCachedType(typeChecker, declaration);
    if (declaredType?.getCallSignatures().length > 0) {
      funcNode = declaration; // Not a real function node, but enough to assign FunctionInfo
    } else {
      return null; // Not callable
    }
  }

  if (!funcNode) {
    // console.info(`No function node resolved`);
    return null;
  }

  let isArrowFunction = false;
  let isGlobalFunction = false;
  let isExportedFunction = false;
  let isClassMethod = false;
  let isDeclaredLocally = false;
  let requiresFunctionWrapper = false;
  let requiresCallInvocation = false;
  let requiresInstanceThisArg = false;
  let isSpecialBindCall = false;
  let isTranspiledAsClosure = false;
  let isTranspiledAsFunctionCall = false;

  // Determine function properties from funcNode
  if (ts.isFunctionDeclaration(funcNode)) {
    isGlobalFunction = ts.isSourceFile(funcNode.parent) && !funcNode.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    isExportedFunction = funcNode.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    isDeclaredLocally = !isGlobalFunction && !isExportedFunction && funcNode.parent && !ts.isSourceFile(funcNode.parent);
  } else if (ts.isMethodDeclaration(funcNode)) {
    isClassMethod = true;
  } else if (ts.isArrowFunction(funcNode)) {
    isArrowFunction = true;
    isDeclaredLocally = true;
  } else if (ts.isFunctionExpression(funcNode)) {
    isDeclaredLocally = true;
  }

  // Use the original node (PropertyAccessExpression) for context-based flags
  const parent = node.parent;

  // Context-based flags
  // const isInvocation = ts.isCallExpression(parent) && parent.expression === node;
  const isInvocation = isDirectlyInvoked(node as any);
  const isBindCall = ts.isCallExpression(parent) && ts.isPropertyAccessExpression(parent.expression) &&
    parent.expression.name.getText().toLowerCase() === 'bind';

  if (isArrowFunction || ts.isFunctionExpression(funcNode) || (ts.isFunctionDeclaration(funcNode) && isDeclaredLocally)) {
    requiresFunctionWrapper = true;
    requiresCallInvocation = true;
    isTranspiledAsClosure = true;
  } else if (isRealFunction(node, typeChecker)) {
    requiresCallInvocation = true;
  } else if (isClassMethod) {
    requiresCallInvocation = true;
    if (!isInvocation) {
      requiresFunctionWrapper = true;
      requiresInstanceThisArg = true;
      isTranspiledAsClosure = true;
    }
  }

  if (isInvocation && isFunctionReference(node, typeChecker)) {
    isTranspiledAsFunctionCall = true;
  }

  if (isBindCall) {
    isSpecialBindCall = true;
    if (!isArrowFunction && isClassMethod) {
      requiresInstanceThisArg = true;
    }
  }

  return {
    declaration: funcNode,
    isArrowFunction,
    isGlobalFunction,
    isExportedFunction,
    isClassMethod,
    isDeclaredLocally,
    requiresFunctionWrapper,
    requiresCallInvocation,
    requiresInstanceThisArg,
    isSpecialBindCall,
    isTranspiledAsClosure,
    isTranspiledAsFunctionCall
  };
}

function isDirectlyInvoked(node: ts.Node): boolean {
  while (ts.isParenthesizedExpression(node.parent) || ts.isAsExpression(node.parent) || ts.isTypeAssertionExpression(node.parent) || ts.isNonNullExpression(node.parent) || ts.isSatisfiesExpression(node.parent)) {
    node = node.parent;
  }
  // I am the call expression (e.g., foo(), obj.foo!())
  if (ts.isCallExpression(node)) return true;

  // I am the target of a call expression
  if (
    ts.isCallExpression(node.parent) &&
    node.parent.expression === node
  ) return true;

  // I am a non-null assertion inside a call: foo!()
  if (
    ts.isNonNullExpression(node) &&
    ts.isCallExpression(node.parent) &&
    node.parent.expression === node
  ) return true;

  return false;
}


//THIS IS AN INCREDIBLE HACK NEEDED TO WORK OUT IF SOMETHING IS AN ARROW FUNCTION
function getIsArrowFunctionForBindCall(node: ts.CallExpression, typeChecker: ts.TypeChecker): boolean {

  if (!ts.isPropertyAccessExpression(node.expression)) {
    return false;
  }

  const propertyAccess = node.expression;

  // Get the target function (e.g., "obj.addValue")
  const target = propertyAccess.expression;

  if (!ts.isPropertyAccessExpression(target) && !ts.isIdentifier(target)) {
    return false;
  }

  // Get the symbol for the target (e.g., "addValue")
  let targetSymbol: ts.Symbol | undefined;
  if (ts.isIdentifier(target)) {
    targetSymbol = getCachedTypeSymbol(typeChecker, target);
  } else if (ts.isPropertyAccessExpression(target)) {
    targetSymbol = getCachedTypeSymbol(typeChecker, target.name);
  }

  if (!targetSymbol) {
    return false;
  }

  if (!targetSymbol.declarations || targetSymbol.declarations.length === 0) {
    return false;
  }

  // Get the declaration (focus on PropertyDeclaration with initializer)
  const declaration = targetSymbol.declarations.find(decl =>
    ts.isPropertyDeclaration(decl) && decl.initializer
  ) || targetSymbol.declarations[0]; // Fallback to first declaration if not a property

  if (ts.isPropertyDeclaration(declaration) && declaration.initializer) {
    if (ts.isArrowFunction(declaration.initializer)) {
      return true;
    } else if (ts.isFunctionExpression(declaration.initializer)) {
      return false;
    } else {
      return false;
    }
  } else if (ts.isArrowFunction(declaration)) {
    return true;
  } else if (ts.isFunctionExpression(declaration) || ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) {
    return false;
  }

  if ((declaration as any).initializer) {
    if (ts.isArrowFunction((declaration as any).initializer)) {
      return true;
    }
  }

  return false;
}

function isConditionalContext(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;

  if (isTransparentExpressionWrapper(parent) && parent.expression === node) {
    return isConditionalContext(parent);
  }

  // If statement: node must be the condition
  if (ts.isIfStatement(parent) && parent.expression === node) {
    return true;
  }

  // Ternary: node must be the condition
  if (ts.isConditionalExpression(parent) && parent.condition === node) {
    return true;
  }

  // While loop: node must be the condition
  if (ts.isWhileStatement(parent) && parent.expression === node) {
    return true;
  }

  // Do-while loop: node must be the condition
  if (ts.isDoStatement(parent) && parent.expression === node) {
    return true;
  }

  // For loop: node must be the condition (not initializer or incrementor)
  if (ts.isForStatement(parent) && parent.condition === node) {
    return true;
  }

  // TypeOf expression: node must be the expression being checked
  if (ts.isTypeOfExpression(parent) && parent.expression === node) {
    return true;
  }

  if (
    (ts.isBinaryExpression(parent) &&
      (
        // Logical operators
        parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || // &&
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken || // ||
        // Comparison operators
        parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken || // !==
        parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken || // ===
        parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken || // !=
        parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken || // ==
        parent.operatorToken.kind === ts.SyntaxKind.LessThanToken || // <
        parent.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken || // <=
        parent.operatorToken.kind === ts.SyntaxKind.GreaterThanToken || // >
        parent.operatorToken.kind === ts.SyntaxKind.GreaterThanEqualsToken // >=
      ) &&
      (parent.left === node || parent.right === node)) ||
    (ts.isPrefixUnaryExpression(parent) &&
      parent.operator === ts.SyntaxKind.ExclamationToken && // !
      parent.operand === node)
  ) {
    // Recursively check if this expression is itself a condition
    return isConditionalContext(parent);
  }

  return false;
}

function createDirectiveMap(file: HsFile) {
  const lineMap: Record<number, string[]> = {};
  const sourceText = file.fileContents;
  const lines = sourceText.split(/\r?\n/); // Split on \n or \r\n

  // Regex to match // hs: or // eslint: directives
  const directiveRegex = /^\s*\/\/\s*((hs|eslint).*)$/;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const match = lineText.match(directiveRegex);
    if (match) {
      const directiveText = match[1].trim();
      const lineNumber = i + 1; // 1-based line number
      if (!lineMap[lineNumber]) {
        lineMap[lineNumber] = [];
      }
      lineMap[lineNumber].push(directiveText);
    }
  }

  // Parse block comments /* hs:disable .... */ or /* eslint-disable .... */
  let pos = 0;
  while (pos < sourceText.length) {
    const blockStart = sourceText.indexOf('/*', pos);
    if (blockStart === -1) break;
    const blockEnd = sourceText.indexOf('*/', blockStart + 2);
    if (blockEnd === -1) break;
    const content = sourceText.substring(blockStart + 2, blockEnd);
    const lineNumber = sourceText.substring(0, blockStart).split(/\r?\n/).length;
    const directiveMatch = content.match(/(hs|eslint):\s*(disable|enable)(?:\s+([\s\S]*))?/);
    if (directiveMatch) {
      const codesPart = directiveMatch[3] ? directiveMatch[3].trim().replace(/\s+/g, ' ') : '';
      const directiveText = directiveMatch[1] + ':' + directiveMatch[2] + (codesPart ? ' ' + codesPart : '');
      if (!lineMap[lineNumber]) {
        lineMap[lineNumber] = [];
      }
      lineMap[lineNumber].push(directiveText);
    }
    pos = blockEnd + 2;
  }

  file.directiveMap = lineMap;

  // Build suppression map immediately after parsing directives
  file.buildSuppressionMap();
}
