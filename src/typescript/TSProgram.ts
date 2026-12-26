import ts from 'typescript';
import { runtimeParameters } from './runtime-parameters.js';
import { decoratorDiagnostics } from './decorator-diagnostics.js';
import { sourceReadDirectory } from '../build-outputs.js';
import { createHash } from 'crypto';
import type { TypeScriptBuildInfo } from '../build-cache.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { HsDiagnostic, IProgram } from '../interfaces.js';
import { getCompilerHost, getVirtualFileNames, getVirtualTsConfig } from './im-memory-compiler-host.js';
import { HsFile } from '../HsFile.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { TranspileState } from '../emitter/TranspileState.js';
import { DiagnosticSeverity } from 'vscode-languageserver-protocol';
import { clearTypeCaches, getObjectContext, isNestedType, getCachedType, getCachedTypeOfSymbolAtLocation, getCachedTypeSymbol, isNullableType, isStrictBooleanType } from '../TypeUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import path from 'path';
import { readFileSync } from 'fs';
import { HSDATE_SUPPORTED_STATIC_METHODS } from '../emitter/date-utils.js';
import { HSPROMISE_SUPPORTED_STATIC_METHODS } from '../emitter/promise-utils.js';
import { createRange } from '../utils.js';
import {
  SUPPORTED_ARRAY_STATIC_METHODS,
  SUPPORTED_JSON_METHODS,
} from '@tantawowa/hosanna-supported-apis';

export class TypeScriptValidationError extends Error {
  constructor(public readonly diagnosticCount: number) {
    super(`TypeScript compilation failed with ${diagnosticCount} diagnostic${diagnosticCount === 1 ? '' : 's'}. Please fix the errors and try again.`);
    this.name = 'TypeScriptValidationError';
  }
}

export enum ClosureInfoFlag {
  /**
   * Indicates that this node represents an inline function (e.g., `() => {}` or `function () {}`)
   * that must be immediately wrapped in `hs_function_create` during emission.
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
   * appended during emission. Set on the invocation itself, based on the callee’s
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
   * Computed during TS pre-parse; used by IR when building closure scopes.
   */
  ClosureRequiredScopeVars = "closureRequiredScopeVars"
}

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

export function isGlobalObjectConstructor(node: ts.Node, program: ts.Program): boolean {
  const checker = program.getTypeChecker();
  while (node) {
    const target = unwrapInnerTransparentExpressions(node);
    if (!ts.isIdentifier(target) && !ts.isPropertyAccessExpression(target)) return false;
    const symbol = getCachedTypeSymbol(checker, target);
    const declaration = symbol?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration)) return false;
    if (symbol.name === 'Object' && program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return true;
    if (!ts.isVariableDeclarationList(declaration.parent) || !(declaration.parent.flags & ts.NodeFlags.Const) ||
        declaration.end > target.pos || declaration.getSourceFile() !== target.getSourceFile()) return false;
    node = declaration.initializer;
  }
  return false;
}

function getNativeStaticFunctionReference(node: ts.PropertyAccessExpression, program: ts.Program): string | undefined {
  if (node.name.text === 'is' && isGlobalObjectConstructor(node.expression, program)) {
    const { valueNode, parent } = unwrapOuterTransparentExpressions(node);
    return parent && ts.isCallExpression(parent) && parent.expression === valueNode ? undefined : 'Object.is';
  }
  if (!ts.isIdentifier(node.expression)) return;
  const objectName = node.expression.text;
  const methodName = node.name.text;
  if (!SUPPORTED_NATIVE_STATIC_METHODS[objectName]?.has(methodName) || !isNativeStaticFunctionValueContext(node) ||
      node.expression.getText() !== objectName || node.name.getText() !== methodName) {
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

    this.validateDiagnostics(ts.getPreEmitDiagnostics(builder
      ? { ...this.tsProgram, getSemanticDiagnostics: builder.getSemanticDiagnostics }
      : this.tsProgram));
    if (builder) {
      const options = builder.getCompilerOptions();
      builder.emit(undefined, (fileName, data) => {
        if (fileName === options.tsBuildInfoFile) {
          this.buildInfo = { data, checksum: buildInfoChecksum(options, data) };
        }
      }, undefined, true);
    }
  }

  private validateDiagnostics(records: readonly ts.Diagnostic[]) {
    const ignoreSet = new Set((this.config.ignoreErrorCodes ?? []).map(c => c.toString()));
    // In virtual builds we intentionally allow missing global types (e.g. Buffer) so our own diagnostics can surface
    if (this.config.isVirtualBuild) {
      ignoreSet.add('2304'); // Cannot find name 'X'
      ignoreSet.add('2591'); // Cannot find name 'X' (variant in some TS versions)
      console.info(`Virtual build: ignoring error codes 2304, and 2591 (cannot find name 'X')`);
    }
    const diagnostics = records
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
  }

  private parseProgram<T>(host: ts.CompilerHost, files: string[], options: ts.CompilerOptions, parse: () => T): T {
    try {
      return parse();
    } catch (error) {
      const { diagnostics, failure } = decoratorDiagnostics(error, host, files, options);
      this.validateDiagnostics(diagnostics);
      const file = this.program.getFile(failure.file.fileName);
      const target = file && !file.isExcludedFromPlatform ? file : this.program.getFile('__project', true);
      target.addDiagnostic({
        ...DiagnosticMessages.genericParserMessage(`TypeScript ${ts.version} cannot parse a decorator followed by 'await'.`),
        range: this.getDiagnosticRange(failure),
      });
      throw new TypeScriptValidationError(1);
    }
  }

  private preserveSourceByteOrderMarks(host: ts.CompilerHost): ts.CompilerHost {
    const marked = new Map<string, string>();
    for (const file of this.program.getFiles()) {
      if (file.needsTranpsile && file.fileContents?.startsWith('\uFEFF')) {
        marked.set(host.getCanonicalFileName(path.resolve(file.resolvedSourcePath)), file.fileContents);
      }
    }
    if (marked.size) {
      const readFile = host.readFile;
      host.readFile = name => marked.get(host.getCanonicalFileName(path.resolve(name))) ?? readFile(name);
    }
    return host;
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
    const parsedConfig = ts.parseJsonConfigFileContent(tsConfig, {
      ...ts.sys, readDirectory: sourceReadDirectory(this.config),
    }, this.config.cwd);
    this.allFilenamesInProgram = parsedConfig.fileNames;
    this.includedFiles = {};
    parsedConfig.fileNames.forEach((fileName) => {
      this.includedFiles[fileName] = true;
    });

    this.program.moduleManager.discoverAliasedFiles(parsedConfig);
    const { fileNames, options } = parsedConfig;
    if (options.incremental !== undefined || options.composite || options.tsBuildInfoFile) {
      const host = this.preserveSourceByteOrderMarks(ts.createCompilerHost(options));
      this.tsProgram = this.parseProgram(host, fileNames, options, () => ts.createProgram(fileNames, options, host));
      this.buildInfo = undefined;
      return;
    }
    const compilerOptions = {
      ...options,
      incremental: true,
      assumeChangesOnlyAffectDirectDependencies: false,
      tsBuildInfoFile: path.join(this.config.outDir, '.hosanna.tsbuildinfo'),
    };
    const host = this.preserveSourceByteOrderMarks(ts.createIncrementalCompilerHost(compilerOptions));
    const cached = this.buildInfo;
    this.buildInfo = undefined;
    let previous: ts.EmitAndSemanticDiagnosticsBuilderProgram | undefined;
    if (typeof cached?.data === 'string' && cached.checksum === buildInfoChecksum(compilerOptions, cached.data)) {
      previous = ts.readBuilderProgram(compilerOptions, { ...host, readFile: () => cached.data });
      if (previous) this.buildInfo = cached;
    }
    // Without an old program TypeScript uses file versions as initial signatures, invalidating importers on the first body edit.
    previous ??= ts.createEmitAndSemanticDiagnosticsBuilderProgram([], compilerOptions, host);
    const builder = this.parseProgram(host, fileNames, compilerOptions, () =>
      ts.createEmitAndSemanticDiagnosticsBuilderProgram(fileNames, compilerOptions, host, previous));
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
    clearTypeCaches();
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
    const rootNames = getVirtualFileNames();

    this.includedFiles = {};
    rootNames.forEach((fileName) => {
      this.includedFiles[fileName] = true;
    });

    console.info(`INPUT CONFIG ${JSON.stringify(tsConfig)}`);
    console.info('');
    console.info('');

    console.warn('using virtualized files for ts program');
    try {
      const host = getCompilerHost();
      this.tsProgram = this.parseProgram(host, rootNames, parsedConfig.options, () => host.createProgram(rootNames, parsedConfig.options));
    } catch (e: any) {
      if (e instanceof TypeScriptValidationError) throw e;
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

  private getDiagnosticRange(diagnostic: Pick<ts.Diagnostic, 'file' | 'start' | 'length'>) {
    if (!diagnostic.file || diagnostic.start === undefined) {
      return createRange(0, 0, 0, 0);
    }

    const sourceTextLength = diagnostic.file.getFullText().length;
    const startPosition = diagnostic.start;
    const endPosition = Math.min(startPosition + (diagnostic.length ?? 0), sourceTextLength);
    const start = diagnostic.file.getLineAndCharacterOfPosition(startPosition);
    const end = diagnostic.file.getLineAndCharacterOfPosition(endPosition);

    return createRange(
      start.line + 1,
      start.character + 1,
      end.line + 1,
      endPosition === startPosition ? start.character + 2 : end.character + 1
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


  analyzeFile(sourceFile: ts.SourceFile, file: HsFile, state: TranspileState, declarationsRegistered = false): void {

    const typeChecker = this.checker;
    const moduleManager = this.program.moduleManager;
    const callsAndLiterals: (ts.CallExpression | ts.ObjectLiteralExpression)[] = [];
    const functions: ts.FunctionLikeDeclaration[] = [];
    const currentModuleName = moduleManager.getModuleName(file.srcPath);
    const config = this.program.config;
    createDirectiveMap(file);

    const resolveSourceFileForModulePath = (moduleFilePath: string): ts.SourceFile | undefined => {
      const ext = moduleFilePath.endsWith('.ts') ? '' : '.ts';
      const normalizedPath = (moduleFilePath + ext).replace(/\.ts$/, '');
      let importedSourceFile =
        this.getSourceFile(path.resolve(config.rootDir, moduleFilePath + ext)) ??
        this.getSourceFile(moduleFilePath + ext);
      if (!importedSourceFile && this.tsProgram) {
        for (const sf of this.tsProgram.getSourceFiles()) {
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

    file.hasNestedTypes = false;
    const visit = (node: ts.Node): void => {
      if (ts.isJSDoc(node)) return;
      if (node.kind <= ts.SyntaxKind.LastToken && !ts.isIdentifier(node) && node.kind !== ts.SyntaxKind.ThisKeyword) {
        state.tsNode = node;
        return;
      }

      try {
        if (ts.isIdentifier(node)) {
          const name = node.text;
          if (name === 'Buffer' && node.getText(sourceFile) === name) {
            addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state, false, node);
          } else if ((name === 'crypto' || name === 'Crypto') && node.getText(sourceFile) === name) {
            addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(), state, false, node);
          }
        } else if (ts.isPropertyAccessExpression(node)) {
          let leftExpr: ts.Expression = node.expression;
          // Unwrap (Buffer as any) and (Buffer)
          while (ts.isAsExpression(leftExpr) || ts.isParenthesizedExpression(leftExpr)) {
            leftExpr = (leftExpr as any).expression as ts.Expression;
          }
          const left = ts.isIdentifier(leftExpr) ? leftExpr.text : undefined;
          if (left === 'Buffer' && leftExpr.getText(sourceFile) === left) {
            addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state, false, node);
          } else if ((left === 'crypto' || left === 'Crypto') && leftExpr.getText(sourceFile) === left) {
            addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(node.name.getText(sourceFile)), state, false, node);
          }

          const nativeStaticReference = getNativeStaticFunctionReference(node, this.tsProgram);
          if (nativeStaticReference) {
            addTranspileDiagnostic(
              DiagnosticMessages.nativeStaticFunctionReferenceNotSupported(nativeStaticReference),
              state,
              false,
              node
            );
          }
        } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
          const key = node.propertyName ?? node.name;
          const declaration = node.parent.parent;
          if ((ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === 'is' &&
              ts.isVariableDeclaration(declaration) && declaration.initializer &&
              isGlobalObjectConstructor(declaration.initializer, this.tsProgram)) {
            addTranspileDiagnostic(DiagnosticMessages.nativeStaticFunctionReferenceNotSupported('Object.is'), state, false, node);
          }
        } else if (ts.isNewExpression(node)) {
          if (ts.isIdentifier(node.expression) && node.expression.text === 'Buffer' && node.expression.getText(sourceFile) === 'Buffer') {
            addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state, false, node);
          }
        }
      } catch { /* ignore diagnostics errors */ }

      state.tsNode = node;
      if (!declarationsRegistered) state.privateMapIteration.observe(node, typeChecker);
      if (ts.isIdentifier(node)) {
        assignClosureFlags(node, state, typeChecker);
        return;
      }
      if (isNestedType(node)) file.hasNestedTypes = true;
      switch (node.kind) {
        case ts.SyntaxKind.CallExpression:
        case ts.SyntaxKind.PropertyAccessExpression:
        case ts.SyntaxKind.BinaryExpression:
        case ts.SyntaxKind.Parameter:
        case ts.SyntaxKind.VariableDeclaration:
          assignClosureFlags(node, state, typeChecker);
      }

      if (!declarationsRegistered && ts.isImportDeclaration(node)) {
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
            defaultExportName = importedSourceFile ? this.getDefaultExportClassName(importedSourceFile) : undefined;
          }
          if (defaultExportName === undefined) {
            defaultExportName = path.basename(moduleFilePath, path.extname(moduleFilePath));
          }
          moduleManager.addModuleMapping(currentModuleName, localName, importedModuleName, defaultExportName);
        }
      }

      //FIXME - need to do something similar to what we do for imports here..
      // Detect Export Declarations (handles export { X as Y } and other export patterns)
      if (!declarationsRegistered && ts.isExportDeclaration(node) && !(node as any).isTypeOnly && node.exportClause && ts.isNamedExports(node.exportClause)) {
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

      if (!declarationsRegistered && ts.isExportDeclaration(node) && !(node as any).isTypeOnly && !node.exportClause && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const moduleFilePath = moduleManager.resolveImportPath(file, node.moduleSpecifier.text);
        const importedModuleName = moduleManager.getModuleName(moduleFilePath);
        const importedSourceFile = resolveSourceFileForModulePath(moduleFilePath);
        if (importedSourceFile) {
          for (const exportName of getValueExportNames(importedSourceFile, moduleFilePath)) {
            moduleManager.addModuleMapping(currentModuleName, exportName, importedModuleName, exportName);
          }
        }
      }

      if (!declarationsRegistered && ts.isInterfaceDeclaration(node)) {
        state.tsInfo.interfaces[node.name.text] = node;
      }

      if (!declarationsRegistered && ts.isTypeAliasDeclaration(node)) {
        state.tsInfo.types[node.name.text] = node;
      }

      if (ts.isCallExpression(node) || ts.isObjectLiteralExpression(node)) callsAndLiterals.push(node);
      ts.forEachChild(node, visit);
      if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) ||
          (ts.isFunctionDeclaration(node) && !ts.isSourceFile(node.parent))) {
        functions.push(node);
      }
    };

    visit(sourceFile);
    doPostProcessing(callsAndLiterals, state.file.typeChecker, state);
    computeClosureRequiredScopeVars(functions, state.file.typeChecker);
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

const CLOSURE_SCOPE_GLOBALS = ['Array', 'String', 'Boolean', 'console'];

function nodeContains(ancestor: ts.Node, node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.parent;
  }
  return false;
}

function computeClosureRequiredScopeVars(functions: ts.FunctionLikeDeclaration[], checker: ts.TypeChecker): void {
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

  for (const node of functions) {
    const body = node.body;
    if (!body) continue;
    const requiredSymbols = new Map<ts.Symbol, string>();

    const identifiers: ts.Identifier[] = [];
    function collect(n: ts.Node): void {
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n)) {
        requiredSymbolsByNode.get(n)?.forEach((name, symbol) => {
          if (!requiredSymbols.has(symbol) && isDeclaredOutside(symbol, node)) requiredSymbols.set(symbol, name);
        });
        return;
      }
      if (ts.isIdentifier(n)) {
        const parent = n.parent;
        if (ts.isTypeReferenceNode(parent) || ts.isTypeQueryNode(parent)
          || (ts.isPropertyAccessExpression(parent) && parent.name === n)
          || (ts.isPropertyAssignment(parent) && parent.name === n)
          || (ts.isBindingElement(parent) && parent.propertyName === n)) return;
        identifiers.push(n);
        return;
      }
      ts.forEachChild(n, collect);
    }

    collect(body);
    for (const param of node.parameters) {
      if (param.initializer) collect(param.initializer);
    }
    for (const identifier of identifiers) {
      const name = identifier.getText();
      if (CLOSURE_SCOPE_GLOBALS.includes(name)) continue;
      const symbol = resolveValueSymbolForNode(identifier, checker);
      if (symbol && !requiredSymbols.has(symbol) && isDeclaredOutside(symbol, node)) requiredSymbols.set(symbol, name);
    }

    requiredSymbolsByNode.set(node, requiredSymbols);
    const combined = new Set<string>(requiredSymbols.values());
    (node as any)[ClosureInfoFlag.ClosureRequiredScopeVars] = combined;
  }
}

function doPostProcessing(nodes: (ts.CallExpression | ts.ObjectLiteralExpression)[], typeChecker: ts.TypeChecker, state: TranspileState) {
  for (const node of nodes) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;

      const methodName = ts.isPropertyAccessExpression(callee) ? callee.name.getText().toLowerCase() : undefined;
      const specialCall = methodName === 'bind' || methodName === 'call' || methodName === 'apply';

      // IIFE: callee may be ParenthesizedExpression(ArrowFunction|FunctionExpression)
      let innerCallee: ts.Expression = callee;
      while (ts.isParenthesizedExpression(innerCallee)) {
        innerCallee = innerCallee.expression;
      }
      if ((ts.isArrowFunction(innerCallee) || ts.isFunctionExpression(innerCallee)) && !specialCall) {
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
        assignClosureFlagToNode(innerCallee, ClosureInfoFlag.RequiresClosureCall, true);
      }

      // Check if callee is a variable that was flagged in its declaration (even if isFunctionReference returns false)
      const unwrappedCallee = unwrapInnerTransparentExpressions(callee);
      let calleeRequiresClosureCall =
        callee[ClosureInfoFlag.RequiresClosureCall] ||
        callee[ClosureInfoFlag.IsTranspiledAsClosure] ||
        unwrappedCallee[ClosureInfoFlag.RequiresClosureCall] ||
        unwrappedCallee[ClosureInfoFlag.IsTranspiledAsClosure];

      if (!specialCall) {
        if (!calleeRequiresClosureCall && ts.isIdentifier(unwrappedCallee)) {
          calleeRequiresClosureCall = hasDeclaredClosureCallFlag(unwrappedCallee, typeChecker);
        }
        if (calleeRequiresClosureCall) {
          assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
          assignClosureFlagToNode(callee, ClosureInfoFlag.RequiresClosureCall, true);
        }
      }

      if (specialCall) {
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
        } else {
          assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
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
      const contextualType = getObjectContext(typeChecker, node);
      if (contextualType) {
        const resolveToArrowOrFuncExpr = (
          id: ts.Identifier
        ): ts.ArrowFunction | ts.FunctionExpression | undefined => {
          const symbol = getCachedTypeSymbol(typeChecker, id);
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
  }
}

function isExternalDiagnostic(diagnostic: ts.Diagnostic, includedFiles: Record<string, boolean>): boolean {
  if (diagnostic.file) {
    const filePath = diagnostic.file.fileName;
    return !includedFiles[filePath];
  }
  return false;
}

function assignClosureFlagToNode(node: ts.Node, flag: ClosureInfoFlag, value: boolean) {
  node[flag] = value;
}

/**
 * Flags arguments that need truthy-preserve-invalid handling.
 * This happens when a nullable argument is passed to a boolean parameter with a default value.
 * We need to preserve `invalid` so BrightScript can apply the default value.
 */
function flagArgumentsForTruthyDefaultHandling(callNode: ts.CallExpression, typeChecker: ts.TypeChecker) {
  if (!callNode.arguments.length) return;
  const signature = typeChecker.getResolvedSignature(callNode);
  if (!signature) return;

  for (let i = 0; i < callNode.arguments.length && i < signature.parameters.length; i++) {
    const param = signature.parameters[i];
    const declaration = param.valueDeclaration;
    if (!declaration || !ts.isParameter(declaration) || !declaration.initializer) continue;
    const paramType = getCachedTypeOfSymbolAtLocation(typeChecker, param, callNode);
    if (!isStrictBooleanType(paramType)) continue;
    const arg = callNode.arguments[i];
    const argType = getCachedType(typeChecker, arg);
    if (!isStrictBooleanType(argType) && isNullableType(argType, typeChecker)) {
      (arg as any)['_needsTruthyPreserveInvalid'] = true;
    }
  }
}

function isModuleFunctionDeclaration(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node)) return false;
  let symbol = getCachedTypeSymbol(checker, node);
  if (!symbol) return false;
  if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  return !!symbol?.declarations?.some(d => ts.isFunctionDeclaration(d) && ts.isSourceFile(d.parent));
}

function isNamespaceFunction(node: ts.PropertyAccessExpression, checker: ts.TypeChecker): boolean {
  return isModuleFunctionDeclaration(node.name, checker)
    && !!(getCachedType(checker, node.expression)?.symbol?.flags & ts.SymbolFlags.ValueModule);
}

function requiresClosureBranch(node: ts.Expression, checker: ts.TypeChecker): boolean {
  return ts.isIdentifier(node) && !isModuleFunctionDeclaration(node, checker) && hasCallSignature(node, checker);
}

function selectsModuleFunction(node: ts.Expression, checker: ts.TypeChecker): boolean {
  if (!ts.isIdentifier(node)) return false;
  const symbol = getCachedTypeSymbol(checker, node);
  return !!symbol?.declarations?.some(decl => {
    if (!ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name) || !decl.initializer) return false;
    const value = decl.initializer;
    return ts.isConditionalExpression(value) && isModuleFunctionDeclaration(value.whenTrue, checker)
      && isModuleFunctionDeclaration(value.whenFalse, checker);
  });
}

function readsClosureCallFlag(parent: ts.Node): boolean {
  return ts.isVariableDeclaration(parent) || ts.isCallExpression(parent) || ts.isConditionalExpression(parent) ||
    isTransparentExpressionWrapper(parent) ||
    (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) ||
    (ts.isPropertyAccessExpression(parent) &&
      (parent.name.text === 'bind' || parent.name.text === 'call' || parent.name.text === 'apply'));
}

function assignClosureFlags(node: ts.Node, state: TranspileState, typeChecker: ts.TypeChecker) {

  // Handle VariableDeclaration (e.g., const runner = condition ? func1 : func2)
  if (ts.isVariableDeclaration(node) && node.initializer) {
    const initializer = node.initializer;

    // Check if initializer is a conditional expression with function references
    if (ts.isConditionalExpression(initializer)) {
      const trueBranch = initializer.whenTrue;
      const falseBranch = initializer.whenFalse;

      const shouldFlag = requiresClosureBranch(trueBranch, typeChecker) || requiresClosureBranch(falseBranch, typeChecker);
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

    if (!selectsModuleFunction(expression, typeChecker) && (
      isFunctionReference(expression, typeChecker) ||
      (ts.isCallExpression(expression) && getCachedType(typeChecker, expression).getCallSignatures().length > 0) ||
      (ts.isIdentifier(expression) && expression[ClosureInfoFlag.IsTranspiledAsClosure])
    )) {
      assignClosureFlagToNode(expression, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsFunctionCall, true);
    }
    const symbol = getCachedTypeSymbol(typeChecker, expression);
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

    if (isDirectlyInvoked(node) || isConditionalContext(node)) return;

    const symbol = getCachedTypeSymbol(typeChecker, node.name);
    const isMethod = symbol?.declarations?.some(d => ts.isMethodDeclaration(d) || ts.isMethodSignature(d));

    if (isMethod && ts.isCallExpression(parent) && parent.expression !== node && parent.arguments.includes(node)) {
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresInstanceThisArg, true);
    }
    if (readsClosureCallFlag(parent) && (hasCallSignature(node, typeChecker) ||
        symbol?.declarations?.some(d => d[ClosureInfoFlag.RequiresClosureCall]) || isFunctionReference(node, typeChecker))) {
      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
      assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
    }
    if ((isMethod || isNamespaceFunction(node, typeChecker)) && !ts.isExpressionStatement(unwrapOuterTransparentExpressions(node).parent)) {
      assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsClosure, true);
    }
    return;
  }

  if (ts.isParameter(node)) {
    const paramType = getCachedType(typeChecker, node);
    if (paramType?.getCallSignatures().length > 0) {
      assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
    }

    // ✅ NEW: If the parameter comes from a function argument that requires closure handling, inherit the flag
    const parent = node.parent;
    if (ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) || ts.isArrowFunction(parent)) {
      const paramIndex = runtimeParameters(parent.parameters).indexOf(node);
      if (paramIndex < 0) return;
      const functionSymbol = getCachedTypeSymbol(typeChecker, parent.name!);

      if (functionSymbol) {
        const functionDeclarations = functionSymbol.declarations;
        for (const decl of functionDeclarations) {
          if (ts.isCallExpression(decl.parent)) {
            const argument = decl.parent.arguments[paramIndex];
            if (argument && (argument[ClosureInfoFlag.RequiresClosureCall] || isFunctionReference(argument, typeChecker))) {
              assignClosureFlagToNode(node.name, ClosureInfoFlag.RequiresClosureCall, true);
            }
          }
        }
      }
    }
  }

  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const left = node.left;
    const right = node.right;


    // Handle PropertyAccessExpression assignments (e.g., obj.method = func)
    if (ts.isPropertyAccessExpression(left) && (right[ClosureInfoFlag.RequiresClosureCall] || isFunctionReference(right, typeChecker))) {
      assignClosureFlagToNode(left, ClosureInfoFlag.RequiresClosureCall, true);
      // NEW: Also flag the property name (e.g., 'adder') and its symbol
      assignClosureFlagToNode(left.name, ClosureInfoFlag.RequiresClosureCall, true);

      const symbol = getCachedTypeSymbol(typeChecker, left.name);
      if (symbol) {
        state.file.hasSharedClosureAssignments = true;
        symbol.declarations?.forEach(d => assignClosureFlagToNode(d, ClosureInfoFlag.RequiresClosureCall, true));
      }
    }

    // Handle Identifier assignments (e.g., const runner = func or const runner = condition ? func1 : func2)
    if (ts.isIdentifier(left)) {
      let shouldFlag = false;

      if (ts.isConditionalExpression(right)) {
        // Check both branches of the conditional
        const trueBranch = right.whenTrue;
        const falseBranch = right.whenFalse;

        // Don't flag if both branches are module function declarations
        const trueIsModuleFunc = isModuleFunctionDeclaration(trueBranch, typeChecker);
        const falseIsModuleFunc = isModuleFunctionDeclaration(falseBranch, typeChecker);

        if (trueIsModuleFunc && falseIsModuleFunc) {
          shouldFlag = false; // Both branches are module functions, don't flag
        } else {
          shouldFlag = (trueBranch[ClosureInfoFlag.RequiresClosureCall] || (ts.isIdentifier(trueBranch) && !trueIsModuleFunc && isFunctionReference(trueBranch, typeChecker))) ||
                       (falseBranch[ClosureInfoFlag.RequiresClosureCall] || (ts.isIdentifier(falseBranch) && !falseIsModuleFunc && isFunctionReference(falseBranch, typeChecker)));
        }
      } else {
        // For non-conditional assignments, check if right side is a module function
        const rightIsModuleFunc = isModuleFunctionDeclaration(right, typeChecker);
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
            if (!ts.findAncestor(decl, ts.isFunctionLike)) state.file.hasSharedClosureAssignments = true;
            assignClosureFlagToNode(decl.name, ClosureInfoFlag.RequiresClosureCall, true);
          }
        });
      }
    }

    return;
  }

  if (ts.isIdentifier(node)) {
    const direct = node.parent;
    if (ts.isPropertyAccessExpression(direct) ||
        (ts.isPropertyAssignment(direct) && direct.initializer !== node) ||
        (ts.isVariableDeclaration(direct) && direct.initializer !== node) ||
        (ts.isBinaryExpression(direct) && (direct.right !== node || direct.operatorToken.kind !== ts.SyntaxKind.EqualsToken))) return;
    const { valueNode, parent } = unwrapOuterTransparentExpressions(node);
    if (!parent || (!ts.isCallExpression(parent) && !ts.isVariableDeclaration(parent) &&
        !ts.isBinaryExpression(parent) && !ts.isConditionalExpression(parent) &&
        !ts.isArrayLiteralExpression(parent) && !ts.isPropertyAssignment(parent) &&
        !ts.isShorthandPropertyAssignment(parent)) || isConditionalContext(node)) return;

    if (isFunctionReference(node, typeChecker)) {
      // Don't flag if this identifier references a variable pointing to a module function
      if (selectsModuleFunction(node, typeChecker)) {
        return; // Don't flag module function references
      }

      assignClosureFlagToNode(node, ClosureInfoFlag.RequiresClosureCall, true);
    }
    const isInvokedOrDeclared = ts.isCallExpression(parent) && parent.expression === valueNode;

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

    if (!isInvokedOrDeclared && isAssignedOrPassed && isRealFunction(node, typeChecker)) {
      // Generated struct exports are constructor/factory entry points. Their
      // consumers deliberately retain the raw BrightScript function and call
      // it directly (for example, screen/view constructor registries). Turning
      // one into an hs_function_create value makes that direct call invalid.
      //
      // Keep the general BUG-4 wrapping rule for ordinary module callbacks;
      // only the canonical generated-struct factory source is exempt.
      if (!isGeneratedStructFactoryReference(node, typeChecker)) {
        assignClosureFlagToNode(node, ClosureInfoFlag.IsTranspiledAsClosure, true);
        if (valueNode !== node) {
          assignClosureFlagToNode(valueNode, ClosureInfoFlag.IsTranspiledAsClosure, true);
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
              if (!ts.findAncestor(decl, ts.isFunctionLike)) state.file.hasSharedClosureAssignments = true;
              assignClosureFlagToNode(decl.name, ClosureInfoFlag.RequiresClosureCall, true);
            }
          });
        }
        if (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) {
          assignClosureFlagToNode(node.parent, ClosureInfoFlag.IsTranspiledAsClosure, true);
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

function hasCallSignature(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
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
    const contextualType = getObjectContext(typeChecker, objectLiteral);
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

  if (ts.isParameter(node.parent) && node.parent.name === node) return false;

  // Define contexts where this might be a function reference
  const isInvocation = ts.isCallExpression(parent) && parent.expression === reference;
  if (isInvocation && ts.isPropertyAccessExpression(node) && isNamespaceFunction(node, typeChecker)) return false;
  const isVarAssignmentRHS = (ts.isVariableDeclaration(parent) && parent.initializer === reference) ||
    (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === reference && ts.isIdentifier(parent.left));
  // Shorthand object-literal property value `{ add }`: the identifier IS the
  // property-name node, so none of the above contexts match. It is still a
  // function reference used as a value (mirrors the longhand `{ add: add }`),
  // so accept it here and rely on the shorthand-aware symbol resolution below.
  const isShorthandPropertyValue = ts.isShorthandPropertyAssignment(parent) && parent.name === node;

  if (!isInvocation && !isVarAssignmentRHS && !isShorthandPropertyValue &&
      (!ts.isPropertyAccessExpression(node) || !isClassMethodOrFunctionPointer(node, typeChecker))) {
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
      if (type && (type.getCallSignatures().length > 0 || isFunctionType(type, typeChecker))) {
        return true; // Function type or callable → Wrap
      }
    }
  }
  return false;
}

const functionTypes = new WeakMap<ts.Type, boolean>();

function isFunctionType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const cached = functionTypes.get(type);
  if (cached !== undefined) return cached;
  const result = checker.typeToString(type) === 'Function';
  functionTypes.set(type, result);
  return result;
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

    if (type && (type.getCallSignatures().length > 0 || isFunctionType(type, typeChecker))) {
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
      if (type && (type.getCallSignatures().length > 0 || isFunctionType(type, typeChecker))) {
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
  let blockLine = 1;
  let nextBreak = sourceText.indexOf('\n');
  while (pos < sourceText.length) {
    const blockStart = sourceText.indexOf('/*', pos);
    if (blockStart === -1) break;
    const blockEnd = sourceText.indexOf('*/', blockStart + 2);
    if (blockEnd === -1) break;
    const content = sourceText.substring(blockStart + 2, blockEnd);
    const directiveMatch = content.match(/(hs|eslint):\s*(disable|enable)(?:\s+([\s\S]*))?/);
    if (directiveMatch) {
      while (nextBreak >= 0 && nextBreak < blockStart) {
        blockLine++;
        nextBreak = sourceText.indexOf('\n', nextBreak + 1);
      }
      const codesPart = directiveMatch[3] ? directiveMatch[3].trim().replace(/\s+/g, ' ') : '';
      const directiveText = directiveMatch[1] + ':' + directiveMatch[2] + (codesPart ? ' ' + codesPart : '');
      (lineMap[blockLine] ??= []).push(directiveText);
    }
    pos = blockEnd + 2;
  }

  file.directiveMap = lineMap;

  // Build suppression map immediately after parsing directives
  file.buildSuppressionMap(lines.length);
}
