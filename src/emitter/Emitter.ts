import ts from 'typescript';
import { runtimeParameters } from '../typescript/runtime-parameters.js';
import { HsFile } from '../HsFile.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { unsafeAnyOperation } from './UnsafeAnyOperation.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { createRange } from '../utils.js';
import {
  bindProgram,
  isIdentifier,
  type ArrowFunctionExpression,
  type ClassMethod,
  type FunctionDeclaration,
  type FunctionExpression,
  type Identifier,
  type ImportDeclaration,
  type Node,
  type NodePath,
  type Program,
} from '../ir/index.js';
import { handlerFor, traverseEnterHandlers, traverseExitHandlers } from './EmitVisitor.js';
import { EmissionNode, IProgram } from '../interfaces.js';
import { getEnumValue, queuePendingEnumValue, resolveMemberExpression, setEnumValue } from './enumMap.js';
import { TranspileState } from './TranspileState.js';
import { createSourceNode, getSourceNodeWithComments, isTypeRoLongInteger } from './EmitUtils.js';

import { registerPotentialStructCall } from './StructData.js';
import { onEnterForInStatement, onEnterForOfStatement, onEnterForStatement } from './iteration-utils.js';
import { onPreprocessCallExpressionEnter } from './CallExpression-utils.js';
import { getCachedType } from '../TypeUtils.js';
import { sanitizeDisplayPath } from '../diagnostic-path.js';
import { isNestedSynchronousFunctionDeclaration } from './LocalIdentifierBindings.js';

function prepareParameters(
  fn: FunctionDeclaration | FunctionExpression | ArrowFunctionExpression | ClassMethod,
  state: TranspileState,
  closure: boolean
) {
  const parameters = fn.tsNode && ts.isFunctionLike(fn.tsNode) ? runtimeParameters(fn.tsNode.parameters) : undefined;
  const indices: Record<string, number> = closure ? Object.create(null) : undefined;
  if (closure) {
    fn['isFunctionObject'] = true;
    fn['isArrowFunction'] = true;
    fn['paramIndexMap'] = indices;
  }
  for (let i = 0; i < fn.params.length; i++) {
    const param = fn.params[i];
    const value = param.type === 'TSParameterProperty' ? param.parameter : param;
    const id = value.type === 'AssignmentPattern' ? value.left : value;
    if (!isIdentifier(id)) continue;
    if (indices) indices[id.name] = i;
    const annotation = id.typeAnnotation?.typeAnnotation;
    const direct =
      annotation?.type === 'TSTypeReference' && isIdentifier(annotation.typeName, { name: 'roLongInteger' });
    const tsParam = parameters?.[i];
    if (
      direct ||
      (tsParam &&
        ts.isIdentifier(tsParam.name) &&
        tsParam.name.text === id.name &&
        isTypeRoLongInteger(getCachedType(state.file.typeChecker, tsParam), state))
    ) {
      (id.extra ??= {}).isRoLongInteger = true;
    }
  }
}

export function registerDeclaration(node: Node, state: TranspileState) {
  if (node.type === 'ClassDeclaration') {
    if (state.classUtil.validateClass(node, state)) {
      state.classUtil.addClass(node.id.name, node);
      state.moduleManager.addClassToModule(state.file.srcPath, node.id.name, node, state);
      node['file'] = state.file;
    }
  } else if (node.type === 'TSInterfaceDeclaration') {
    state.classUtil.addInterface(node);
  } else if (node.type === 'TSEnumDeclaration') {
    const enumName = node.id.name;
    for (const [index, member] of node.members.entries()) {
      const name = (member.id as Identifier).name;
      const initializer =
        member.initializer?.type === 'UnaryExpression' ? member.initializer.argument : member.initializer;
      if (initializer?.type === 'NumericLiteral') {
        setEnumValue(enumName, name, String(initializer.value));
      } else if (initializer?.type === 'StringLiteral') {
        setEnumValue(enumName, name, `"${initializer.value}"`);
      } else if (initializer?.type === 'MemberExpression') {
        const reference = resolveMemberExpression(initializer);
        const value = getEnumValue(reference);
        if (value === undefined) queuePendingEnumValue(enumName, name, reference);
        else setEnumValue(enumName, name, value);
      } else {
        if (initializer) console.warn(`Unsupported initializer type for enum ${enumName}.${name}`);
        setEnumValue(enumName, name, String(index));
      }
    }
  }
}

export class Emitter {
  private readonly roots = new WeakMap<HsFile, NodePath<Program>>();

  constructor(
    private config: FinalizedHsConfig,
    private program: IProgram
  ) {}

  transpile(file: HsFile, state: TranspileState): boolean {
    if (file.extension !== '.ts') {
      return true;
    }
    if (!file.ast) {
      console.error(`cannot transpile file ${file.srcPath} because it has no ast`);
      file.addDiagnostic({
        ...DiagnosticMessages.genericParserMessage('Missing IR for source file.'),
        range: createRange(0, 0, 0, 0),
      });
      return false;
    }

    if (file.ast.comments.length) {
      const comment = file.ast.comments[0];
      if (comment.value.includes(`hs:exclude-from-platform roku`)) {
        console.debug('[SKIP PLATFORM ROKU] - not parsing or transpiling: ', file.srcPath);
        file.isExcludedFromPlatform = true;
        return true;
      }
      if (comment.value.includes(`hs:exclude-from-platform {name:roku,  transpile:parseOnly}`)) {
        console.debug('[PARSE ONLY ROKU] - not transpiling: ', file.srcPath);
        file.isNotWriting = true;
      }
    }

    const isIncludingComments = state.config.transpileOptions.includeComments === true;
    const unsafe = new WeakSet<ts.Node>();
    function emit(path: NodePath) {
      while (path) {
        const node: EmissionNode = path.node;
        const enter = handlerFor(traverseEnterHandlers, node.type);
        if (enter) {
          node.loc.filename = file.srcPath;
          state.nodePath = path;
          state.node = node;
          enter(node, state);
        }
        if (path.firstChild) {
          path = path.firstChild;
          continue;
        }
        while (path) {
          if (!finishNode(path)) return;
          if (path.next) {
            path = path.next;
            break;
          }
          path = path.parentPath;
        }
      }
    }

    function finishNode(path: NodePath): boolean {
      const node: EmissionNode = path.node;
      if (node.bs) return true;
      if (state.isErrorDetected) return false;
      const mapped = node.tsNode;
      if (mapped && mapped.kind > ts.SyntaxKind.LastToken && !state.isSuppressingDiagnostics) {
        const tsNode = ts.isExpressionStatement(mapped) && path.isExpression() ? mapped.expression : mapped;
        const operation = unsafeAnyOperation(tsNode, file.typeChecker, unsafe);
        if (operation && !path.find(ancestor => isSkippingNode(ancestor.node))) {
          state.nodePath = path;
          addTranspileDiagnostic(DiagnosticMessages.unsafeAnyOperation(operation), state, false, tsNode);
        }
      }
      const handler = handlerFor(traverseExitHandlers, node.type);
      if (!handler) return true;
      node.loc.filename = file.srcPath;
      if (node.leadingComments || node.trailingComments) addFilenameToComments(node);
      state.nodePath = path;
      state.node = node;
      if (node.leadingComments && isSkippingNode(node)) return true;
      let sourceNode = handler(node, state);
      if (!sourceNode) return true;
      if (node.hsAsyncSlot) {
        node.hsAsyncValue = sourceNode;
        sourceNode = createSourceNode(node, [node.hsAsyncSlot]);
      }
      node.bs = isIncludingComments ? getSourceNodeWithComments(node, sourceNode) : [sourceNode];
      return true;
    }

    try {
      const root = this.roots.get(file);
      this.roots.delete(file);
      emit(root);
    } catch (error: any) {
      state.isErrorDetected = true;
      const sourceCode = (
        state.nodePath?.isProgram() ? state.nodePath : state.nodePath?.getStatementParent()
      )?.toString();
      const fileLocation = state.nodePath?.node?.loc;
      const sourcePath = fileLocation?.filename || file.srcPath;
      const displayPath = sanitizeDisplayPath(
        sourcePath,
        this.config.cwd,
        this.config.emitFullPaths,
        this.config.rootDir
      );
      const fileLocationText = `${displayPath}:${fileLocation?.start.line ?? 0}:${fileLocation?.start.column ?? 0}`;
      const details = `\nLocation: ${fileLocationText}\nStatement: ${sourceCode}`;
      const rawMessage = `Error occurred during BrightScript emission: ${error.message}
          \n ${details}
          Stack Trace:
          ${formatStackTrace(error.stack)}`;
      file.addDiagnostic({
        ...DiagnosticMessages.genericParserMessage(rawMessage),
        range: createRange(0, 0, 0, 0),
      });
    }

    file.isErrorDetected = state.isErrorDetected;
    if (state.isErrorDetected) console.warn(`error detected during transpile - skipping file: ${file.srcPath} `);
    return !state.isErrorDetected;
  }

  prepare(file: HsFile, transpileState: TranspileState, declarationsRegistered = false) {
    transpileState.file = file;
    transpileState.config = this.config;

    const moduleManager = this.program.moduleManager;
    const root = bindProgram(file.ast.program, file.bindingScopes);
    this.roots.set(file, root);
    root.walk({
      enter(path: NodePath) {
        const node = path.node;
        transpileState.nodePath = path;
        if (
          node.type === 'CallExpression' &&
          node.callee.type === 'Identifier' &&
          node.callee.name === 'hs_native_roku'
        ) {
          for (let owner = path.getFunctionParent(); owner; owner = owner.getFunctionParent()) {
            owner.setData('unsafeTruthyCall', true);
            owner.setData('unsafeOrZeroCall', true);
            owner.setData('unsafeOptionalEqualityCall', true);
            owner.setData('unsafeStringConversion', true);
          }
        }
        if (node.type === 'Program') {
          if (!declarationsRegistered) moduleManager.registerModule(file, node);
          moduleManager.collectModuleIdentifiers(path as NodePath<Program>, file, transpileState);
        } else if (node.type === 'ImportDeclaration') {
          moduleManager.handleImportDeclaration(
            path as NodePath<ImportDeclaration>,
            file,
            transpileState.config,
            transpileState
          );
        } else if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
          prepareParameters(node, transpileState, !!path.scope.parent && !node['isHSImport']);
        } else if (node.type === 'FunctionDeclaration') {
          prepareParameters(node, transpileState, isNestedSynchronousFunctionDeclaration(path, transpileState));
        } else if (node.type === 'ClassDeclaration') {
          transpileState.currentClass = node;
        } else if (node.type === 'ClassMethod') {
          prepareParameters(node, transpileState, false);
        } else if (node.type === 'ClassProperty') {
          if (getCachedType(file.typeChecker, node.tsNode)?.aliasSymbol?.name === 'roLongInteger') {
            (node.extra ??= {}).isRoLongInteger = true;
          }
        } else if (node.type === 'ForInStatement') {
          onEnterForInStatement(node, transpileState);
        } else if (node.type === 'ForOfStatement') {
          onEnterForOfStatement(node, transpileState);
        } else if (node.type === 'ForStatement') {
          onEnterForStatement(node, transpileState);
        } else if (node.type === 'VariableDeclarator' && isIdentifier(node.id)) {
          const declaration = path.parent.tsNode;
          if (declaration && ts.isVariableDeclarationList(declaration)) {
            const name = declaration.declarations[0]?.name;
            if (name && isTypeRoLongInteger(getCachedType(file.typeChecker, name), transpileState)) {
              (node.id.extra ??= {}).isRoLongInteger = true;
            }
          }
        } else if (node.type === 'TSAsExpression') {
          const annotation = node.typeAnnotation;
          if (annotation.type !== 'TSTypeReference' || !isIdentifier(annotation.typeName)) return;
          const value = node.expression;
          if (annotation.typeName.name === 'roLongInteger' && value.type === 'NumericLiteral') {
            (value.extra ??= {}).isRoLongInteger = true;
          } else if (annotation.typeName.name === 'AsyncFunctionPointer') {
            (value.extra ??= {}).isAsyncFunctionPointerCast = true;
          }
        }
      },
      exit(path: NodePath) {
        const node = path.node;
        if (node.type === 'Program') {
          moduleManager.markModuleIdentifiers(path as NodePath<Program>, file);
        } else if (
          node.type === 'TSEnumDeclaration' ||
          node.type === 'ClassDeclaration' ||
          node.type === 'TSInterfaceDeclaration'
        ) {
          if (!declarationsRegistered) registerDeclaration(node, transpileState);
        } else if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
          registerPotentialStructCall(node);
          onPreprocessCallExpressionEnter(node, transpileState);
        }
      },
    });
  }
}

function addFilenameToComments(node: Node) {
  if (node.leadingComments) {
    for (const comment of node.leadingComments) {
      comment.loc.filename = node.loc.filename;
    }
  }
  if (node.trailingComments) {
    for (const comment of node.trailingComments) {
      comment.loc.filename = node.loc.filename;
    }
  }
}

function formatStackTrace(stack: string | undefined): string {
  return (stack || '')
    .split('\n')
    .map(line => `  ${line.trim()}`)
    .join('\n');
}

function isSkippingNode(node: Node) {
  return node.leadingComments?.some(comment => comment.value.includes('hs:exclude-from-platform roku')) === true;
}
