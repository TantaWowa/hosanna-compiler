import * as ts from 'typescript';
import * as parser from "@babel/parser";
import { HsFile } from '../HsFile.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { unsafeAnyOperation } from './UnsafeAnyOperation.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { createRange } from '../utils.js';
import { Identifier, Program, ImportDeclaration, isIdentifier } from '@babel/types';
import { traverseEnterHandlers, traverseExitHandlers } from './BabelVisitor.js';
import { HSBabelNode, IProgram } from '../interfaces.js';
import { getEnumValue, queuePendingEnumValue, resolveMemberExpression, setEnumValue } from './enumMap.js';
import { TranspileState } from './TranspileState.js';
import { Node, NodePath } from '@babel/traverse';
// import traverse, { Node, NodePath } from '@babel/traverse';
import { chunks, createSourceNode, getSourceNodeWithComments } from './BabelUtils.js';


import * as babelTraverse from "@babel/traverse";
import { registerPotentialStructCall } from './StructData.js';
import { onEnterForInStatement, onEnterForOfStatement, onEnterForStatement } from './iteration-utils.js';
import { onPreprocessCallExpressionEnter } from './CallExpression-utils.js';
import { getCachedType } from '../TypeUtils.js';
import { nodeRangeKey } from '../typescript/TSProgram.js';
import { isTypeRoLongInteger } from './BabelUtils.js';
import { hasExcludeFromPlatformRokuDirective } from '../lib/excludeFromPlatformDirective.js';
import { sanitizeDisplayPath } from '../diagnostic-path.js';
import { isNestedSynchronousFunctionDeclaration } from './LocalIdentifierBindings.js';

const traverse = babelTraverse.default;

export const attachTypescriptNodespedBabelNodeTypes = {
  CallExpression: true,
  BinaryExpression: true,
  Identifier: true,
  FunctionDeclaration: true,
  VariableDeclaration: true,
  VariableDeclarator: true,
  MemberExpression: true,
  ArrayExpression: true,
  ArrowFunctionExpression: true,
  // Add other relevant types as needed
};

const validNodeTypes = new Set([
  // 'TemplateElement',
  // 'ClassBody',
  // 'TSInterfaceDeclaration',
  'TSInterfaceBody',
  'TSTypeAnnotation',
  'TSTypeAliasDeclaration',
  'TSEnumDeclaration',
  'Program'
]);

function markParamRoLongIntegerIfNeeded(param: any, tsParam?: ts.ParameterDeclaration, state?: TranspileState) {
  const unwrapped = param?.type === 'TSParameterProperty' ? param.parameter : param;
  const target = unwrapped?.type === 'AssignmentPattern' ? unwrapped.left : unwrapped;
  if (!target) return;
  const isDirectRoLong = target?.typeAnnotation?.typeAnnotation?.typeName?.name === 'roLongInteger';
  const isTypedRoLong = !isDirectRoLong
    && tsParam
    && state?.file?.typeChecker
    && ts.isIdentifier(tsParam.name)
    && tsParam.name.text === target.name
    && isTypeRoLongInteger(getCachedType(state.file.typeChecker, tsParam), state);
  if (!isDirectRoLong && !isTypedRoLong) return;
  if (!target.extra) target.extra = {};
  target.extra.isRoLongInteger = true;
}

export function attachTypescriptNodes(path: NodePath, file: HsFile, useOffsets = false) {
  const babelNode = path.node as any;
  const loc = babelNode.loc.start;
  const endLoc = babelNode.loc.end;
  const position = useOffsets && babelNode.start != null ? babelNode.start :
    file.tsSourceFile.getPositionOfLineAndCharacter(loc.line - 1, loc.column);
  const endPosition = useOffsets && babelNode.end != null ? babelNode.end :
    file.tsSourceFile.getPositionOfLineAndCharacter(endLoc.line - 1, endLoc.column);
  const key = nodeRangeKey(file.tsSourceFile, position, endPosition);
  const onlyNode = file.tsNodeMap.get(key);

  // console.info(' CHECKING PATH ', path.toString());
  if (onlyNode) {
    if (babelNode.tsNode && babelNode.tsNode !== onlyNode) {
      console.warn(`!!! TS NODE already exists for ${babelNode.type} at file: ${file.srcPath} line ${loc.line}: ${babelNode.tsNode.getText()}`);
    }
    // console.debug(`attaching ts node for ${babelNode.type} at file: ${file.srcPath} line ${loc.line}`);
    babelNode.tsNode = onlyNode;
    onlyNode['babelNode'] = babelNode;
  } else if (validNodeTypes.has(babelNode.type)) {
    // do nothing
    // console.error(`!!!MISSING TYPE file: ${file.srcPath}   line ${loc.line} type: ${babelNode.type}`);

  } else {
    const nodeByEnd = file.tsNodeByEndPositionMap.get(endPosition);
    // console.error(`!!!!COULD NOT find ts node for position ${file.srcPath} ${position} line ${loc.line} type: ${babelNode.type} key ${key}`);
    //if it's a class delcaration, see if we have it in our map!
    if (babelNode.type === 'ClassDeclaration') {
      if (nodeByEnd) {
        // console.warn('Managed to match a class declaration by end position');
        //check if the tsnode is a ts.class declaration
        if (ts.isClassDeclaration(nodeByEnd as any)) {
          // console.debug(`found ts node ${nodeByEnd.getText()} in map`);
          babelNode.tsNode = nodeByEnd;
          nodeByEnd['babelNode'] = babelNode;
        }
      }
    } else if (babelNode.type === 'TSInterfaceDeclaration') {
      if (nodeByEnd) {
        // console.warn('Managed to match a class declaration by end position');
        //check if the tsnode is a ts.class declaration
        if (ts.isInterfaceDeclaration(nodeByEnd as any)) {
          // console.debug(`found ts node ${nodeByEnd.getText()} in map`);
          babelNode.tsNode = nodeByEnd;
          nodeByEnd['babelNode'] = babelNode;
        }
      }
    } else if (babelNode.type === 'Identifier') {
      //it might have been a variable declaration, that clashed with a type
      if (nodeByEnd && (nodeByEnd?.parent as any)?.name) {
        // console.warn('Managed to match an identifier by end position');
        //check if the tsnode is a ts.class declaration
        if (ts.isIdentifier((nodeByEnd.parent as any)?.name as any)) {
          // console.debug(`found ts node ${nodeByEnd.getText()} in map`);
          babelNode.tsNode = (nodeByEnd.parent as any).name;
          (nodeByEnd.parent as any).name['babelNode'] = babelNode;
        }
      }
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
  } else if (node.type === 'InterfaceDeclaration' || node.type === 'TSInterfaceDeclaration') {
    state.classUtil.addInterface(node as any);
  } else if (node.type === 'TSEnumDeclaration') {
    const enumName = node.id.name;
    for (const [index, member] of node.members.entries()) {
      const name = (member.id as Identifier).name;
      const initializer = member.initializer?.type === 'UnaryExpression' ? member.initializer.argument : member.initializer;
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

type EmissionStep = NodePath | { enter: NodePath };

export class BabelProgram {
  private readonly emissionSteps = new WeakMap<HsFile, EmissionStep[]>();

  constructor(private config: FinalizedHsConfig, private program: IProgram) {

  }

  parse(file: HsFile) {
    const code = file.fileContents;
    // Set isExcludedFromPlatform early so we never report diagnostics for excluded files
    if (hasExcludeFromPlatformRokuDirective(code)) {
      file.isExcludedFromPlatform = true;
    }
    try {

      const ast = parser.parse(code, {
        sourceType: 'module', // or 'unambiguous' depending on your code
        plugins: [
          'typescript',
          'nullishCoalescingOperator',
          'optionalChaining',
          ['decorators', { decoratorsBeforeExport: true }],
          'classProperties'
        ],
      });
      file.ast = ast;
      file.program = this.program;

      if (!file.ast) {
        file.addDiagnostic({
          ...DiagnosticMessages.genericParserMessage('file ast was corrupt after parsing'),
          range: createRange(0, 0, 0, 0)
        })
      }

      return true;
    } catch (error: any) {
      const hsFile = new HsFile(file.srcPath, code, undefined);
      hsFile.program = this.program;

      //get the file location from the path
      const details = `\nLocation: ${sanitizeDisplayPath(file.srcPath, this.config.cwd, this.config.emitFullPaths, this.config.rootDir)}`;
      const rawMessage = `Error occurred during Babel transpile: ${error.message}
          \n ${details}
          Stack Trace:
          ${formatStackTrace(error.stack)}`;
      const diagnostic = {
        ...DiagnosticMessages.genericParserMessage(rawMessage),
        range: createRange(0, 0, 0, 0)
      };
      hsFile.addDiagnostic(diagnostic)
      file.addDiagnostic(diagnostic);

      // hsFile.addDiagnostic({
      //   ...DiagnosticMessages.genericParserMessage(error.message),
      //   range: createRange(0, 0, 0, 0)
      // })
      return false;
    }
  }


  private visitForEmission(file: HsFile, visitor: { enter(path: NodePath): void; exit(path: NodePath): void }) {
    const steps = this.emissionSteps.get(file);
    if (!steps) {
      traverse(file.ast, visitor);
      return;
    }
    this.emissionSteps.delete(file);
    for (const step of steps) {
      if ('enter' in step) {
        visitor.enter(step.enter);
      } else {
        visitor.exit(step);
        if (step.shouldStop) break;
      }
    }
  }

  transpile(file: HsFile, state: TranspileState): boolean {
    if (file.extension !== '.ts') {
      return true;
    }
    if (!file.ast) {
      console.error(`cannot transpile file ${file.srcPath} because it has no ast`);
      file.addDiagnostic({
        ...DiagnosticMessages.genericParserMessage('ERROR. File has no ast after babel transpile!'),
        range: createRange(0, 0, 0, 0)
      })
      return false;
    }


    if ((file.ast as any)?.comments && (file.ast as any)?.comments?.length > 0) {
      const comment = (file.ast as any).comments[0];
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

    //FIXME - check for actula running platform
    //first attach scope to the ast
    // this.attachScopeInfo(file.ast);
    const isIncludingComments = state.config.transpileOptions.includeComments === true;
    const unsafe = new WeakSet<ts.Node>();
    try {
      this.visitForEmission(file, {
        exit(path: NodePath) {

          if (chunks(path.node)) {
            console.debug('was already processed');
            return;
          }
          if (state.isErrorDetected) {
            console.debug('error detected during transpile - ignoring');
            path.stop(); // Stop traversal
            return;
          }
          const node = path.node;
          // console.info(`got node ${node.type}`);
          const mapped = (node as HSBabelNode).tsNode;
          if (mapped && !state.isSuppressingDiagnostics) {
            // A semicolon-free expression shares its source range with its statement.
            const tsNode = ts.isExpressionStatement(mapped) && path.isExpression() ? mapped.expression : mapped;
            const operation = unsafeAnyOperation(tsNode, file.typeChecker, unsafe);
            if (operation && !path.find(ancestor => isSkippingNode(ancestor.node))) {
              state.nodePath = path;
              addTranspileDiagnostic(DiagnosticMessages.unsafeAnyOperation(operation), state, false, tsNode);
            }
          }
          const handler = traverseExitHandlers[node.type];
          if (handler) {
            node.loc['filename'] = file.srcPath;
            //FIXME - babel type issues
            addFilenameToComments(node);
            state.nodePath = path;
            state.node = path.node as HSBabelNode;
            if (isSkippingNode(node as any)) {
              node['bs'] = createSourceNode(node as any, '');
              return;
            }
            let sourceNode = handler(node, state);
            if (sourceNode && node['hsAsyncSlot']) {
              // The async assembler evaluates this operand before suspending.
              node['hsAsyncValue'] = sourceNode;
              sourceNode = createSourceNode(node, [node['hsAsyncSlot']]);
            }
            if (sourceNode) {
              node['bs'] = {
                sourceNode: isIncludingComments ? getSourceNodeWithComments(node as any, sourceNode) : [sourceNode],
                originalLocation: node.loc
              }
            }
          } else {
            // console.warn(`>>> !!! NO EXIT HANDLER !!! nodeType: ${node.type}`);
          }
        },
        enter(path: NodePath) {
          const node = path.node;

          const traverseHandler = traverseEnterHandlers[node.type];
          if (traverseHandler) {
            node.loc['filename'] = file.srcPath;
            state.nodePath = path;
            state.node = path.node as HSBabelNode;
            traverseHandler(node, state);
          }
        }
      });
    } catch (error: any) {
      state.isErrorDetected = true;
      const sourceCode = (state.nodePath?.isProgram() ? state.nodePath : state.nodePath?.getStatementParent())?.toString();
      //get the file location from the path
      const fileLocation = state.nodePath?.node?.loc;
      const sourcePath = fileLocation?.filename || file.srcPath;
      const displayPath = sanitizeDisplayPath(sourcePath, this.config.cwd, this.config.emitFullPaths, this.config.rootDir);
      const fileLocationText = `${displayPath}:${fileLocation?.start.line ?? 0}:${fileLocation?.start.column ?? 0}`;
      const details = `\nLocation: ${fileLocationText}\nStatement: ${sourceCode}`;
      const rawMessage = `Error occurred during Babel transpile: ${error.message}
          \n ${details}
          Stack Trace:
          ${formatStackTrace(error.stack)}`;
      file.addDiagnostic({
        ...DiagnosticMessages.genericParserMessage(rawMessage),
        range: createRange(0, 0, 0, 0)
      })
    }

    file.isErrorDetected = state.isErrorDetected;
    // console.info('creating source from map');
    if (state.isErrorDetected) {
      console.warn(`error detected during transpile - skipping file: ${file.srcPath} `);
      // file.addDiagnostic({
      //   ...DiagnosticMessages.genericParserMessage('error detected during transpile'),
      //   range: createRange(0, 0, 0, 0)
      // })
    }

    // console.info(`got source ${file.transpiledCode}`)
    return !state.isErrorDetected;
  }


  preprocessAST(file: HsFile, transpileState: TranspileState, declarationsRegistered = false) {
    // const transpileState = new TranspileState(this.program);
    transpileState.file = file;
    transpileState.config = this.config;

    const moduleManager = this.program.moduleManager;
    const useOffsets = file.tsSourceFile.text === file.fileContents;
    let steps: EmissionStep[] | undefined = [];
    console.debug('Preprocessing AST for file', file.srcPath);
    traverse(file.ast, {
      Scopable(path) {
        file.bindingScopes.add(path.scope);
      },
      CallExpression(path) {
        if (path.node.callee.type !== 'Identifier' || path.node.callee.name !== 'hs_native_roku') return;
        for (let owner = path.getFunctionParent(); owner; owner = owner.getFunctionParent()) {
          owner.setData('unsafeTruthyCall', true);
        }
      },
      enter(path: NodePath<any>) {
        const node = path.node;
        if (traverseEnterHandlers[node.type]) steps?.push({ enter: path });
        transpileState.nodePath = path;
        // console.info(`zzzz ${node?.type}`);
        // if (path) {
        //   try {
        //     console.info(`zzzz ${path?.toString()}`);
        //   } catch (error) {
        //     console.error(`Error converting path to string: ${error.message}`);
        //   }
        // }
        attachTypescriptNodes(path, file, useOffsets);
        if (node.type === 'Program') {
          if (!declarationsRegistered) moduleManager.registerModule(file, node);
          moduleManager.collectModuleIdentifiers(path as NodePath<Program>, file, transpileState);
        } else if (node.type === 'ImportDeclaration') {
          moduleManager.handleImportDeclaration(path as NodePath<ImportDeclaration>, file, transpileState.config, transpileState);
        } else if (node.type === 'FunctionExpression') {
          transpileState.pushFunction(path as any);

          const isTopLevelFunction = path.scope.parent === null;
          const isHSImport = node['isHSImport'];

          if (!isTopLevelFunction && !isHSImport) {
            node['isFunctionObject'] = true;
            node['isArrowFunction'] = true;
            transpileState.pushClosureFunction(path as any);
          }

          node['paramIndexMap'] = Object.create(null);
          const fnExprTsParams = (node as any).tsNode && ts.isFunctionLike((node as any).tsNode)
            ? (node as any).tsNode.parameters
            : undefined;
          for (let index = 0; index < node.params.length; index++) {
            const param = node.params[index] as any;
            if (param.type !== 'RestElement') {
              node['paramIndexMap'][param.name] = index;
            }
            markParamRoLongIntegerIfNeeded(param, fnExprTsParams?.[index], transpileState);
          }

        } else if (node.type === 'ArrowFunctionExpression') {
          if (node.async && node.body.type !== 'BlockStatement') steps = undefined;
          transpileState.pushFunction(path as any);

          const isTopLevelFunction = path.scope.parent === null;
          const isHSImport = node['isHSImport'];

          if (!isTopLevelFunction && !isHSImport) {
            node['isFunctionObject'] = true;
            node['isArrowFunction'] = true;
            transpileState.pushClosureFunction(path as any);
          }

          node['paramIndexMap'] = Object.create(null);
          const arrowTsParams = (node as any).tsNode && ts.isFunctionLike((node as any).tsNode)
            ? (node as any).tsNode.parameters
            : undefined;
          for (let index = 0; index < node.params.length; index++) {
            const param = node.params[index] as any;
            if (param.type !== 'RestElement') {
              node['paramIndexMap'][param.name] = index;
            }
            markParamRoLongIntegerIfNeeded(param, arrowTsParams?.[index], transpileState);
          }

        } else if (node.type === 'FunctionDeclaration') {
          const fnDeclTsParams = (node as any).tsNode && ts.isFunctionLike((node as any).tsNode)
            ? (node as any).tsNode.parameters
            : undefined;
          if (isNestedSynchronousFunctionDeclaration(path, transpileState)) {
            transpileState.pushFunction(path as any);
            node['isFunctionObject'] = true;
            node['isArrowFunction'] = true;
            transpileState.pushClosureFunction(path as any);
            node['paramIndexMap'] = Object.create(null);
            for (let index = 0; index < node.params.length; index++) {
              const param = node.params[index] as any;
              if (param.type === 'Identifier') {
                node['paramIndexMap'][param.name] = index;
              } else if (param.type === 'AssignmentPattern' && param.left?.type === 'Identifier') {
                node['paramIndexMap'][param.left.name] = index;
              }
              markParamRoLongIntegerIfNeeded(param, fnDeclTsParams?.[index], transpileState);
            }
          } else {
            transpileState.currentFunction = path as any;
            for (let index = 0; index < node.params.length; index++) {
              markParamRoLongIntegerIfNeeded(node.params[index], fnDeclTsParams?.[index], transpileState);
            }
          }

        } else if (node.type === 'ClassDeclaration') {
          transpileState.currentClass = node;

        } else if (node.type === 'ClassMethod') {
          transpileState.currentFunction = path as any;
          const methodTsParams = (node as any).tsNode && ts.isFunctionLike((node as any).tsNode)
            ? (node as any).tsNode.parameters
            : undefined;
          for (let index = 0; index < node.params.length; index++) {
            markParamRoLongIntegerIfNeeded(node.params[index], methodTsParams?.[index], transpileState);
          }

        } else if (node.type === 'ClassProperty') {
          const nodeType = getCachedType(transpileState.file.typeChecker, (node as any).tsNode);
          // console.info(`Found class property: ${node.key}`);
          if ((nodeType as any)?.aliasSymbol?.name === 'roLongInteger') {
            if (!node.extra) {
              node.extra = {};
            }
            node.extra.isRoLongInteger = true;
          }
        } else if (node.type === 'ForInStatement') {
          onEnterForInStatement(node, transpileState);


        } else if (node.type === 'ForOfStatement') {
          onEnterForOfStatement(node, transpileState);


        } else if (node.type === 'ForStatement') {
          onEnterForStatement(node, transpileState);
        } else if (node.type === 'VariableDeclarator' && isIdentifier(node.id)) {
          // Mark roLongInteger for inferred types (e.g. const runId = now() where now returns roLongInteger)
          let inferredLong = false;
          const parentNode = (path as any).parentPath?.node;
          if (parentNode?.type === 'VariableDeclaration') {
            const tsDecl = (parentNode as any).tsNode;
            if (tsDecl) {
              const nameNode = ts.isVariableDeclaration(tsDecl)
                ? tsDecl.name
                : ts.isVariableDeclarationList(tsDecl) && tsDecl.declarations?.[0]
                  ? (tsDecl.declarations[0] as ts.VariableDeclaration).name
                  : undefined;
              if (nameNode) {
                const idType = getCachedType(transpileState.file.typeChecker, nameNode);
                if (idType && isTypeRoLongInteger(idType, transpileState)) inferredLong = true;
              }
            }
          }
          if (!inferredLong && node.init) {
            const initTsNode = (node.init as any)?.tsNode;
            if (initTsNode) {
              const initType = getCachedType(transpileState.file.typeChecker, initTsNode);
              if (initType && isTypeRoLongInteger(initType, transpileState)) inferredLong = true;
            }
          }
          if (inferredLong) {
            if (!node.id.extra) node.id.extra = {};
            node.id.extra.isRoLongInteger = true;
          }
        } else if (node.type === 'TSAsExpression') {
          if (node.typeAnnotation.type === 'TSTypeReference' && node.typeAnnotation.typeName.type === 'Identifier') {
            const typeName = node.typeAnnotation.typeName.name;
            if (typeName === 'roLongInteger') {
              // Only set on NumericLiteral - identifiers must use their declaration's BRS name.
              // Setting on Identifier would wrongly emit largeNum& when the var was declared as largeNum.
              if (node.expression.type === 'NumericLiteral') {
                if (!node.expression.extra) {
                  node.expression.extra = {};
                }
                node.expression.extra.isRoLongInteger = true;
              }
              return;
            } else if (typeName === 'AsyncFunctionPointer') {
              if (!node.expression.extra) {
                node.expression.extra = {};
              }
              node.expression.extra.isAsyncFunctionPointerCast = true;
            }
          }
        }

      },
      exit(path: NodePath) {
        const node = path.node;
        steps?.push(path);
        if (node.type === 'Program') {
          moduleManager.markModuleIdentifiers(path as unknown as NodePath<Program>, file);

        } else if (node.type === 'TSEnumDeclaration' || node.type === 'ClassDeclaration' ||
          node.type === 'InterfaceDeclaration' || node.type === 'TSInterfaceDeclaration') {
          if (!declarationsRegistered) registerDeclaration(node, transpileState);
        } else if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
          // console.info('got call expression', node);
          //check if this is a struct call
          registerPotentialStructCall(node);
          onPreprocessCallExpressionEnter(node as any, transpileState);
        } else if (node.type === 'ArrowFunctionExpression') {
          transpileState.popFunction(path as any);
          transpileState.popClosureFunction();
        } else if (node.type === 'FunctionExpression') {
          transpileState.popFunction(path as any);
        } else if (node.type === 'FunctionDeclaration') {
          transpileState.popFunction(path as any);
          if (node['isFunctionObject']) {
            transpileState.popClosureFunction();
          }
        } else if (node.type === 'ClassMethod') {
          transpileState.popFunction(path as any);
        }
      }
    });
    if (steps) this.emissionSteps.set(file, steps);
    else this.emissionSteps.delete(file);
  }
}

function addFilenameToComments(node: Node) {
  if (node.leadingComments) {
    for (const comment of node.leadingComments) {
      comment.loc['filename'] = node.loc['filename'];
    }
  }
  if (node.trailingComments) {
    for (const comment of node.trailingComments) {
      comment.loc['filename'] = node.loc['filename'];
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
  //check if node has a comment that is equal to // hs:exclude-from-platform roku
  if (node.leadingComments) {
    for (const comment of node.leadingComments) {
      if (comment.value.includes(`hs:exclude-from-platform roku`)) {
        return true;
      }
    }
  }
}

// Add cleanup method to prevent memory leaks
export function cleanupBabelProgram() {
  // Clear enum map caches
  // Note: This would require exposing clear methods from enumMap.js
  // For now, we'll rely on the main cleanup to handle this
}
