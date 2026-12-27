import { Op } from '../ir/instructions.js';
import {
  isArrayPattern, isArrowFunctionExpression, isArrowParameterDefault, isAssignmentExpression, isAssignmentPattern, isCallExpression,
  isIdentifier, isMemberExpression, isObjectPattern, isObjectProperty, isRestElement,
  type ArrowFunctionExpression, type FunctionDeclaration, type MemberExpression, type NodeByKind, type NodePath, type OptionalMemberExpression,
  type ObjectPattern, type Program,
} from '../ir/index.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js'
import { TranspileState } from './TranspileState.js'
import { addIndentationToStatements, childChunks, chunks, createSourceNode, emitToken, getTempVariableName, isNumericLiteralInRoLongIntegerCast } from './EmitUtils.js'
import { formatNumberLiteral, getChunksText, isValidStandaloneBrsCallStatement, splitSurroundingCommentChunks } from './brs-utils.js'

import { HsSourceNode } from './HsSourceNode.js'
import { onSpreadElementExit } from './SpreadUtils.js'
import { handleBinaryExpression, literalPowerSide } from './BinaryExpression-utils.js'
import { indentNode } from '../lib/SourceIndentationUtil.js'
import { expressionMayHaveSideEffects, handleUnaryExpression, onEnterUnaryExpression } from './UnaryExpression-utils.js'
import { UNSUPPORTED_REGEX_FLAGS } from '@tantawowa/hosanna-supported-apis'
import { addTranspileDiagnostic } from '../diagnosticUtils.js'
import { handleCallExpression } from './CallExpression-utils.js'
import { onInlineArrayCallEnter } from './InlineArrayCallbackLowering.js'
import { analyzeLiveClosureBindings, getBlockLivePreInitVars } from './LiveClosureBindings.js'
import { analyzeLocalIdentifierBindings, isNestedSynchronousFunctionDeclaration } from './LocalIdentifierBindings.js'
import { handleConditionalExpression } from './NullishCoalescing-utils.js'
import { handleIdentifier } from './Identifier-utils.js'
import { handleMemberExpression } from './MemberExpression-utils.js'
import { handleBreakStatement, handleContinueStatement, handleDoWhileStatement, handleForInStatement, handleForOfStatement, handleForStatement, handleWhileStatement } from './iteration-utils.js'
import { handleTemplateLiteral } from './string-utils.js'
import { handleAssignmentExpression } from './Assginment-utils.js'
import { handleArrayExpression } from './Array-utils.js'
import { handleObjectExpression, handleObjectProperty } from './Object-utils.js'
import { handleUpdateExpression } from './UpdateExpression-utils.js'
import { handleLogicalExpression, handleLogicalExpressionEnter } from './LogicalExpression-utils.js'
import { handleClassBody, handleClassDeclaration, handleClassMethod, handleClassProperty, handleNewExpression, handleSuper, computeMethodArityPadding } from './Class-utils.js'
import { handleSwitchCase, handleSwitchStatement } from './Switch-utils.js'
import { handleCatchClause, handleTryStatement } from './TryCatch-utilts.js'
import { handleIfStatement } from './IfStatement-utils.js'
import { evaluateConditionalFlagExpression, containsFlagIdentifier } from './ConditionalCompilation.js'
import { logLevelByName } from './TranspileState.js'
import { handleFunctionDeclaration, handleNestedFunctionDeclaration, handleReturnStatement } from './FunctionDeclaration-utils.js'
import { handleVariableDeclarator } from './VariableDeclaratorHandler.js'
import { checkForAwait, isAsyncAwaitEnabled, onAsyncClassMethodExit, onAsyncFunctionDeclarationExit, onAsyncFunctionEnter, onAwaitExpressionExit, onYieldExpressionExit, renderAsyncLocalBindings } from './AsyncFunction-utils.js'
import { MAX_ROKU_SAFE_INT } from '../utils.js'

function reportGeneratorNotSupported(node: { generator?: boolean; _hsGeneratorDiagnosticAdded?: boolean }, state: TranspileState) {
  if (node._hsGeneratorDiagnosticAdded) {
    return;
  }
  node._hsGeneratorDiagnosticAdded = true;
  addTranspileDiagnostic(DiagnosticMessages.generatorFunctionNotSupported(), state, false);
}

function populateClosureParamIndexMap(node: ArrowFunctionExpression | FunctionDeclaration, state: TranspileState) {
  node['paramIndexMap'] = Object.create(null);
  for (let index = 0; index < node.params.length; index++) {
    const param = node.params[index];

    if (isArrowParameterDefault(param, node)) continue;
    if (isIdentifier(param)) {
      node['paramIndexMap'][param.name] = index;
    } else if (isAssignmentPattern(param) && isIdentifier(param.left)) {
      node['paramIndexMap'][param.left.name] = index;
    } else if (isObjectPattern(param)) {
      param.properties.forEach((el) => {
        if (isObjectProperty(el) && isIdentifier(el.key)) {
          const localName = isIdentifier(el.value)
            ? el.value.name
            : isAssignmentPattern(el.value) && isIdentifier(el.value.left)
              ? el.value.left.name
              : el.key.name;
          node['paramIndexMap'][localName] = `${index}.${el.key.name}`;
        }
      });
    } else if (isArrayPattern(param)) {
      param.elements.forEach((el, i) => {
        if (isIdentifier(el)) {
          node['paramIndexMap'][el.name] = [index, i];
        } else {
          addTranspileDiagnostic(DiagnosticMessages.unsupportedArrayPatternElementInClosure(), state);
        }
      });
    }
  }
}

function isObjectPatternInLocalArrayDeclarator(path: NodePath): boolean {
  const objectPattern = path.node as ObjectPattern;
  if (!objectPattern.properties.every((prop) => isObjectProperty(prop))) {
    return false;
  }

  let parentPath = path.parentPath;
  if (parentPath?.isAssignmentPattern() && parentPath.node.left === objectPattern) {
    parentPath = parentPath.parentPath;
  }
  if (!parentPath?.isArrayPattern()) {
    return false;
  }

  const declaratorPath = parentPath.parentPath;
  if (!declaratorPath?.isVariableDeclarator() || declaratorPath.node.id !== parentPath.node) {
    return false;
  }

  const declarationPath = declaratorPath.parentPath;
  if (!declarationPath?.isVariableDeclaration()) {
    return false;
  }
  if ((declarationPath.node as any)['isModuleItem'] === true) {
    return false;
  }

  const declarationOwner = declarationPath.parentPath;
  if (!declarationOwner) {
    return false;
  }
  if (declarationOwner.isProgram() || declarationOwner.isExportNamedDeclaration()) {
    return false;
  }
  if (
    (declarationOwner.isForOfStatement() || declarationOwner.isForInStatement()) &&
    declarationOwner.node.left === declarationPath.node
  ) {
    return false;
  }

  return true;
}

type EmitHandlers<Result> = {
  [K in keyof NodeByKind]?: (node: NodeByKind[K], state: TranspileState) => Result;
};

export function handlerFor<K extends keyof NodeByKind, R>(handlers: EmitHandlers<R>, kind: K): (node: NodeByKind[K], state: TranspileState) => R {
  return handlers[kind];
}

export const traverseEnterHandlers: EmitHandlers<void> = {
  Program(node, state) {
    analyzeLocalIdentifierBindings(state);
    analyzeLiveClosureBindings(state);
  },

  SwitchStatement(node, state) {
    node.discriminant['tmpDiscriminantVarName'] = getTempVariableName();
  },

  IfStatement(node, state) {
    const mightBeFlagConditional = containsFlagIdentifier(node.test as any);
    const evalRes = mightBeFlagConditional
      ? evaluateConditionalFlagExpression(node.test as any, state.config)
      : { canEvaluate: false } as any;
    if (evalRes.canEvaluate && typeof evalRes.value === 'boolean' && evalRes.value === false) {
      node['_hsSuppressDiags'] = true;
      state.suppressDiagnosticsDepth++;
    }
  },

  FunctionExpression: (node, state) => {
    if (node.generator) {
      reportGeneratorNotSupported(node, state);
    }
    onAsyncFunctionEnter(node, state);
    state.pushFunction(state.nodePath);
  },

  ExpressionStatement: (node, state) => {
    state.expressionStack.push(node);
    const expr = node.expression;
    if (isCallExpression(expr) && isMemberExpression(expr.callee)) {
      const callee = expr.callee as MemberExpression;
      const objectName = isIdentifier(callee.object) ? callee.object.name : (callee.object as any)?.name;
      const functionName = isIdentifier(callee.property) ? callee.property.name : (callee.property as any)?.name;
      if (objectName === 'console' && functionName) {
        const loggingFunctions: Record<string, boolean> = { log: true, debug: true, info: true, warn: true, error: true, assert: true };
        const timeFunctions: Record<string, boolean> = { time: true, timeEnd: true, timeLog: true };
        if (functionName in loggingFunctions) {
          const functionLogLevel = logLevelByName[functionName as keyof typeof logLevelByName] ?? 3;
          const isRemoteLogMethod = functionName !== 'assert' && state.config.transpileOptions.remoteLog;
          if (!isRemoteLogMethod && functionLogLevel > state.activeLogLevel) {
            node['_hsSuppressDiags'] = true;
            state.suppressDiagnosticsDepth++;
          }
        } else if (functionName in timeFunctions && !state.config.transpileOptions.emitLogTimings) {
          node['_hsSuppressDiags'] = true;
          state.suppressDiagnosticsDepth++;
        } else if (functionName === 'remote' && !state.config.transpileOptions.remoteLogging && !state.config.transpileOptions.remoteLog) {
          node['_hsSuppressDiags'] = true;
          state.suppressDiagnosticsDepth++;
        }
      }
    }
  },

  SpreadElement: (node, state) => {
    node.argument['isBeingSpread'] = true;
  },

  CallExpression: (node, state) => {
    onInlineArrayCallEnter(node, state);
  },

  OptionalCallExpression: (node, state) => {
    onInlineArrayCallEnter(node, state);
  },

  ArrowFunctionExpression: (node, state) => {
    const inlineInfo = (node as any)['_hsInlineArrayCallback'];
    if (inlineInfo) {
      state.inlineArrayCallbackStack.push(inlineInfo);
      return;
    }
    onAsyncFunctionEnter(node, state);
    state.pushFunction(state.nodePath);

    // Check if it's not a top-level function and not an HSImport
    const isTopLevelFunction = state.nodePath.scope.parent === null; // No parent means it's top-level
    const isHSImport = node['isHSImport'];

    // Mark as a function object if not top-level and not an HSImport
    if (!isTopLevelFunction && !isHSImport) {
      node['isFunctionObject'] = true;
      node['isArrowFunction'] = true;
    }
    if (!node['isAsyncLowered']) {
      populateClosureParamIndexMap(node, state);
    }
  },

  RestElement: (node, state) => {
    // Find the parent function node of this rest element
    const functionNode = state.nodePath.getFunctionParent()?.node;

    if (functionNode) {
      functionNode['isVariadic'] = true;

      // Optionally add any other flags or attributes you need for transpilation
      functionNode['variadicParam'] = node;
      functionNode['variadicParamIndex'] = functionNode.params.indexOf(node as any);
    }
    node['isVariadic'] = true;
  },

  FunctionDeclaration: (node, state) => {
    if (node.generator && !(node.async && isAsyncAwaitEnabled(state))) {
      reportGeneratorNotSupported(node, state);
    }
    if (isNestedSynchronousFunctionDeclaration(state.nodePath, state)) {
      node['_hsNestedSynchronousFunction'] = true;
      state.pushFunction(state.nodePath);
      node['isFunctionObject'] = true;
      node['isArrowFunction'] = true;
      populateClosureParamIndexMap(node, state);
      return;
    }
    state.currentFunction = state.nodePath as any;
    onAsyncFunctionEnter(node as any, state);
  },

  ClassMethod(node, state) {
    if (node.generator && !(node.async && isAsyncAwaitEnabled(state))) {
      reportGeneratorNotSupported(node, state);
    }
    state.currentFunction = state.nodePath as any;
    onAsyncFunctionEnter(node as any, state);
  },

  ClassProperty(node, state) {
    state.currentClassProperty = state.nodePath as any;
  },

  ObjectMethod(node, state) {
    if (node.generator) {
      reportGeneratorNotSupported(node, state);
    }
  },

  LogicalExpression(node, state) {
    return handleLogicalExpressionEnter(node, state);
  },

  UnaryExpression(node, state) {
    onEnterUnaryExpression(node, state);
  }
};

function emitMember(node: MemberExpression | OptionalMemberExpression, state: TranspileState) {
  const member = handleMemberExpression(node, state);
  const result = state.functionManager.getMemberExpressionFunctionPointerSafeChunks(node, state, member);
  if (member instanceof HsSourceNode && member === result && !node['transpiledCodeBefore']) return member;
  return createSourceNode(node, [result]);
}

export const traverseExitHandlers: EmitHandlers<HsSourceNode | undefined> = {
  Program: (node, state) => {
    const path = state.nodePath as NodePath<Program>;
    let body = state.moduleManager.createModuleInitializerFunction(path, state);
    for (const key of ['stringArrayIndex', 'inverseTrig', 'receiverCall']) {
      const helper = path.getData<HsSourceNode>(key);
      if (helper) body = createSourceNode(node, [body, helper]);
    }
    const receivers = path.getData<HsSourceNode[]>('receiverMethods');
    return receivers ? createSourceNode(node, [body, receivers]) : body;
  },
  ArrowFunctionExpression: (node, state) => {
    if ((node as any)['_hsInlineArrayCallback']) {
      state.inlineArrayCallbackStack.pop();
      return createSourceNode(node, chunks(node.body));
    }
    state.popFunction(state.nodePath);
    return state.functionManager.onArrowExpressionExit(node, state);
  },

  FunctionExpression: (node, state) => {
    return state.functionManager.onFunctionExpressionExit(node, state);
  },

  FunctionDeclaration: (node, state) => {
    if (node['_hsNestedSynchronousFunction']) {
      state.popFunction(state.nodePath);
      return handleNestedFunctionDeclaration(node, state);
    }
    const asyncLowered = onAsyncFunctionDeclarationExit(node as any, state);
    if (asyncLowered) {
      return asyncLowered;
    }
    return handleFunctionDeclaration(node, state);
  },

  AssignmentPattern: (node, state) => {
    return createSourceNode(node, [
      chunks(node.left),
      ' = ',
      chunks(node.right)
    ]);
  },

  StringLiteral: node => emitToken(node, Op.QuotedString, node.value),

  Identifier: (node, state) => {
    return handleIdentifier(node, state);
  },

  VariableDeclarator: (node, state) => {
    return renderAsyncLocalBindings(node) ?? handleVariableDeclarator(node, state);
  },
  VariableDeclaration: (node, state) => {
    // BrightScript has no multi-declarator statement: each declarator must be
    // emitted on its own line, or `let a = 1, b = 2` would render as `a = 1b = 2`
    return createSourceNode(node,
      [...childChunks(node.declarations, state.newline), '\n']
    )
  },

  OptionalMemberExpression: emitMember,

  OptionalCallExpression: (node, state) => {
    // Handle optional method invocations (e.g., `thing?.functionCall()`)
    return handleCallExpression(node, state, true);
  },

  TemplateElement: node => emitToken(node, Op.QuotedString, node.value.raw),
  TemplateLiteral: (node, state) => {
    return handleTemplateLiteral(node, state);
  },

  NumericLiteral: (node, state) => {
    const wide = node.value > MAX_ROKU_SAFE_INT || node.extra?.isRoLongInteger;
    if (wide) {
      const explicitlyCastAsRoLongInteger = !!node.extra?.isRoLongInteger || isNumericLiteralInRoLongIntegerCast(state);
      if (Number.isSafeInteger(node.value) && !node.extra?.isRoLongInteger) {
        if (!node.extra) {
          node.extra = {};
        }
        node.extra.isRoLongInteger = true; // Mark this as a RoLongInteger
      }
      // Only emit diagnostic when value exceeds max AND not explicitly cast as roLongInteger.
      // roLongInteger cast (small or large) is intentional—e.g. 4294967296 for ARGB, 0xffffffff for max uint32.
      if (node.value > MAX_ROKU_SAFE_INT && !explicitlyCastAsRoLongInteger) {
        addTranspileDiagnostic(DiagnosticMessages.numericLiteralExceedsMaxRokuSafeInt(node.value), state, false);
      }
    }

    const exponent = literalPowerSide(state.nodePath) === 'right';
    if (wide && !exponent && Number.isSafeInteger(node.value)) return emitToken(node, Op.Long, node.value.toString());
    const parent = state.nodePath.parent;
    const negativeZero = node.value === 0 && parent.type === 'UnaryExpression' && parent.operator === '-';
    return createSourceNode(node, formatNumberLiteral(node.value, exponent || wide || negativeZero));
  },

  CallExpression: (node, state) => {
    return handleCallExpression(node, state);
  },

  ExpressionStatement: (node, state) => {
    if ((node as any)['_hsSuppressDiags']) {
      state.suppressDiagnosticsDepth--;
    }
    const { expression } = node;

    const currentExpressionStatement = state.expressionStack.pop();

    if (expression.type === 'UnaryExpression' && expression.operator === 'void') {
      addTranspileDiagnostic(DiagnosticMessages.statementVoidExpressionErased(), state, false);
      return createSourceNode(node, expressionMayHaveSideEffects(expression.argument) ? ['', ...chunks(expression.argument)] : '');
    }

    let value = expression;
    while (value.type === 'TSAsExpression' || value.type === 'TSTypeAssertion' ||
           value.type === 'TSNonNullExpression' || value.type === 'TSSatisfiesExpression') {
      value = value.expression;
    }

    const unusedAccess = isMemberExpression(value) || value.type === 'OptionalMemberExpression';
    const unusedCast = value !== expression && !isCallExpression(value);
    if (!isAssignmentExpression(value) && value.type !== 'UpdateExpression' &&
        (unusedAccess || unusedCast || currentExpressionStatement?.['hasIllegalChain'])) {
      const { leading, core, trailing } = splitSurroundingCommentChunks(chunks(expression));
      const text = getChunksText(core);
      if (text.trim() && !isValidStandaloneBrsCallStatement(text)) {
        return createSourceNode(node, [...leading, 'hs_discard(', ...core, ')', ...trailing]);
      }
    }

    return createSourceNode(node, ['', ...chunks(expression)]);
  },

  BlockStatement: (node, state) => {
    const preInitVars = getBlockLivePreInitVars(node, state);
    const hoistedFunctions = node.body.filter((stmt) => Boolean((stmt as any)['_hsHoistedNestedFunction']));
    const orderedBody = hoistedFunctions.length > 0
      ? [...hoistedFunctions, ...node.body.filter((stmt) => !(stmt as any)['_hsHoistedNestedFunction'])]
      : node.body;
    const bodyChunks = childChunks(addIndentationToStatements(orderedBody), '\n');
    if (preInitVars.length === 0) {
      return createSourceNode(node, bodyChunks);
    }
    const preInitChunks = preInitVars.map((varName) => indentNode(node, `${varName} = { v: invalid }\n`));
    return createSourceNode(node, [...preInitChunks, ...bodyChunks]);
  },

  BinaryExpression: (node, state) => {
    return handleBinaryExpression(node, state);
  },

  ReturnStatement: (node, state) => {
    return handleReturnStatement(node, state);
  },

  ObjectProperty: (node, state) => {
    return handleObjectProperty(node, state);
  },

  AssignmentExpression: (node, state) => {
    return handleAssignmentExpression(node, state);
  },

  ConditionalExpression: (node, state) => {
    return handleConditionalExpression(node, state);
  },

  NullLiteral: (node) => {
    return emitToken(node, Op.Invalid);
  },

  TSNonNullExpression: (node, state) => {
    return createSourceNode(node, chunks(node.expression));
  },

  ObjectPattern: (node, state) => {
    if ((node as any)._hsAsyncPattern) {
      return createSourceNode(node, '');
    }
    //is this a function parameter?

    if (state.nodePath.parent.type === 'FunctionDeclaration' || state.nodePath.parent.type === 'FunctionExpression' || state.nodePath.parent.type === 'ArrowFunctionExpression' || state.nodePath.parent.type === 'ClassMethod') {

      //CHECK does this only exist on functions
      const tmpVar = getTempVariableName();

      node['objectPatternInitializers'] = node.properties.map((property) => {
        if (isObjectProperty(property)) {
          const key = isIdentifier(property.key) ? property.key.name : chunks(property.key);
          //TODO check for possible null boolean
          if (isAssignmentPattern(property.value)) {
            return indentNode(property, [
              chunks(property.value.left),
              ' = ',
              'hs_coalesce(',
              `${tmpVar}.`,
              key,
              ', ',
              chunks(property.value.right),
              ')',
              state.newline
            ]);
          } else {
            return indentNode(property, [
              chunks(property.value),
              ' = ',
              `${tmpVar}.`,
              key,
              state.newline
            ]);
          }
        } else {
          //FIXME - do not know what this could be
          return indentNode(property, [
            `${tmpVar}.`,
            chunks(property),
            state.newline
          ]);
        }
      });
      return createSourceNode(node, tmpVar);
    } else if (state.nodePath.parent.type === 'VariableDeclarator') {
      //supported  - and handled elsewhere
      return createSourceNode(node, '');
    } else if (isObjectPatternInLocalArrayDeclarator(state.nodePath)) {
      // Supported in local tuple/array destructuring declarations and handled by handleArrayDestructuring.
      return createSourceNode(node, '');
    } else {
      //unsupported object pattern
      addTranspileDiagnostic(DiagnosticMessages.objectDestructuringInUnsupportedContext(state.nodePath.parent.type), state);
      return createSourceNode(node, '');
    }
  },

  ArrayPattern: (node, state) => {
    if ((node as any)._hsAsyncPattern) {
      return createSourceNode(node, '');
    }
    // Check if this is a function parameter
    if (state.nodePath.parent.type === 'FunctionDeclaration' ||
      state.nodePath.parent.type === 'FunctionExpression' ||
      state.nodePath.parent.type === 'ArrowFunctionExpression' || state.nodePath.parent.type === 'ClassMethod') {

      const tmpVar = getTempVariableName();

      node['arrayPatternInitializers'] = node.elements.map((element, index) => {
        if (!element) {
          // Handle empty elements (e.g., [,,x])
          return null;
        }

        if (isAssignmentPattern(element)) {
          // Handle default values (e.g., [x = 5])
          return indentNode(element, [
            chunks(element.left),
            ' = ',
            'hs_coalesce(',
            `${tmpVar}[${index}]`,
            ', ',
            chunks(element.right),
            ')',
            state.newline
          ]);
        } else if (isIdentifier(element)) {
          // Handle simple identifiers (e.g., [x])
          return indentNode(element, [
            chunks(element),
            ' = ',
            `${tmpVar}[${index}]`,
            state.newline
          ]);
        } else if (isRestElement(element)) {
          // Handle rest elements (e.g., [...rest])
          return indentNode(element, [
            chunks(element.argument),
            ' = ',
            `${tmpVar}.slice(${index})`,
            state.newline
          ]);
        } else {
          // Handle nested patterns or other cases
          return indentNode(element, [
            chunks(element),
            ' = ',
            `${tmpVar}[${index}]`,
            state.newline
          ]);
        }
      }).filter(Boolean); // Remove null entries from empty elements

      return createSourceNode(node, tmpVar);
    } else if (state.nodePath.parent.type === 'VariableDeclarator') {
      //supported  - and handled elsewhere
      return createSourceNode(node, '');
    } else {
      // Unsupported array pattern
      addTranspileDiagnostic(DiagnosticMessages.arrayDestructuringInUnsupportedContext(state.nodePath.parent.type), state);
      return createSourceNode(node, '');
    }
  },

  ThisExpression: (node, state) => {
    // Check if we're inside a non-arrow function expression that will become a closure
    // We only check FunctionExpression nodes (not ClassMethod or FunctionDeclaration)
    // because `this` is valid in class methods and function declarations
    if (state.functionExpression && state.functionExpression.node.type === 'FunctionExpression') {
      const funcNode = state.functionExpression.node;
      const isArrowFunction = isArrowFunctionExpression(funcNode);

      // Only check non-arrow functions
      if (!isArrowFunction) {
        // A function expression becomes a closure if:
        // 1. It's already marked as isClosure (determined during traversal)
        // 2. It's not isOwnModuleItem (module-level functions don't become closures)
        // 3. It's being assigned or passed (will be wrapped as a closure)
        const willBecomeClosure =
          funcNode['isClosure'] ||
          funcNode['isTranspiledAsClosure'] ||
          (!funcNode['isOwnModuleItem'] && (
            // Check parent context to see if function is being assigned or passed
            state.functionExpression.parentPath.isAssignmentExpression() ||
            state.functionExpression.parentPath.isVariableDeclarator() ||
            (state.functionExpression.parentPath.isCallExpression() && state.functionExpression.parentPath.node.arguments.includes(funcNode as any)) ||
            state.functionExpression.parentPath.isObjectProperty()
          ));

        if (willBecomeClosure) {
          addTranspileDiagnostic(DiagnosticMessages.thisInNonArrowClosure(), state, false);
        }
      }
    }

    return emitToken(node, Op.Receiver);
  },

  BooleanLiteral: (node) => {
    return emitToken(node, node.value ? Op.True : Op.False);
  },

  UpdateExpression: (node, state) => {
    return handleUpdateExpression(node, state);
  },

  LogicalExpression: (node, state) => {
    return handleLogicalExpression(node, state);
  },

  ObjectExpression: (node, state) => {
    return handleObjectExpression(node, state);
  },

  ArrayExpression: (node, state) => {
    return handleArrayExpression(node, state);
  },

  SpreadElement: (node, state) => {
    return onSpreadElementExit(node, state);
  },
  ForStatement: (node, state) => {
    return handleForStatement(node, state);
  },

  WhileStatement: (node, state) => {
    return handleWhileStatement(node, state);
  },

  DoWhileStatement: (node, state) => {
    return handleDoWhileStatement(node, state);
  },

  ForInStatement: (node, state) => {
    return handleForInStatement(node, state);
  },

  ForOfStatement: (node, state) => {
    checkForAwait(node, state);
    return handleForOfStatement(node, state);
  },
  BreakStatement: (node, state) => {
    return handleBreakStatement(node, state);
  },

  ContinueStatement: (node, state) => {
    return handleContinueStatement(node, state);
  },

  MemberExpression: emitMember,

  IfStatement: (node, state) => {
    return handleIfStatement(node, state);
  },


  UnaryExpression: (node, state) => {
    return handleUnaryExpression(node, state);
  },

  ImportSpecifier: (node, state) => {
    //TBD
    return createSourceNode(node, '');
  },

  EmptyStatement: (node, state) => {
    return createSourceNode(node, '');
  },

  SwitchCase: (node, state) => {
    return handleSwitchCase(node, state);
  },

  SwitchStatement: (node, state) => {
    return handleSwitchStatement(node, state);
  },

  AwaitExpression: (node, state) => {
    return onAwaitExpressionExit(node as any, state);
  },

  ThrowStatement: (node, state) => {
    return createSourceNode(node, ['throw ', chunks(node.argument)]);
  },

  TryStatement: (node, state) => {
    return handleTryStatement(node, state);
  },

  CatchClause: (node, state) => {
    return handleCatchClause(node, state);
  },

  ObjectMethod: (node, state) => {
    addTranspileDiagnostic(DiagnosticMessages.functionExpressionOnAnonymousObject(), state, false);
    return undefined;
  },


  //IMPORTS

  ExportNamedDeclaration: (node, state) => {
    return createSourceNode(node, chunks(node.declaration));
  },

  ImportDeclaration: (node, state) => {
    return createSourceNode(node, ``);
  },

  NewExpression: (node, state) => {
    // Disallow `new Buffer(...)`
    try {
      const calleeName = (node.callee as any)?.name;
      if (calleeName === 'Buffer') {
        addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state);
        return undefined;
      }
    } catch { /* ignore */ }
    return handleNewExpression(node, state);
  },

  ClassMethod: (node, state) => {
    // BRS enforces exact arity: pad methods that narrow an implemented or
    // overridden signature (must run before the async wrapper is staged)
    node['hsArityPad'] = computeMethodArityPadding(node, state);
    onAsyncClassMethodExit(node as any, state);
    return handleClassMethod(node, state);
  },

  ClassProperty: (node, state) => {
    return handleClassProperty(node, state);
  },

  ClassPrivateProperty: (node, state) => {
    addTranspileDiagnostic(DiagnosticMessages.privateClassMemberNotSupported(), state, false);
    return undefined;
  },

  ClassPrivateMethod: (node, state) => {
    addTranspileDiagnostic(DiagnosticMessages.privateClassMemberNotSupported(), state, false);
    return undefined;
  },

  YieldExpression: (node, state) => {
    const asyncYield = onYieldExpressionExit(node as any, state);
    if (asyncYield) {
      return asyncYield;
    }
    const generatorNode = state.nodePath.getFunctionParent()?.node as any;
    if (!generatorNode?._hsGeneratorDiagnosticAdded) {
      reportGeneratorNotSupported(generatorNode || node, state);
    }
    return undefined;
  },

  ClassDeclaration: (node, state) => {
    return handleClassDeclaration(node, state);
  },

  ClassBody: (node, state) => {
    return handleClassBody(node, state);
  },

  Super: (node, state) => {
    return handleSuper(node, state);
  },
  RegExpLiteral: (node, state) => {
    const pattern = node.pattern.replace(/"/g, '""'); // Updated to fix escaping
    const flags = node.flags || ""; // default to empty if no flags are provided

    for (const flag of UNSUPPORTED_REGEX_FLAGS) {
      if (flags.includes(flag)) {
        addTranspileDiagnostic(DiagnosticMessages.unsupportedRegexFlag(flag), state);
      }
    }

    return createSourceNode(node, [
      `hs_Regex("`,
      pattern,
      `", "`,
      flags,
      `")`
    ]);
  },


  TSParameterProperty: (node, state) => {
    return createSourceNode(node, chunks(node.parameter));
  },

  TSTypeReference(node, state) {
    if (isIdentifier(node.typeName, { name: 'Date' })) {
      addTranspileDiagnostic(DiagnosticMessages.dateTypeNotSupported(), state);
    }
    return undefined;
  },

  TSModuleBlock(node, state) {
    addTranspileDiagnostic(DiagnosticMessages.tsModuleBlockNotSupported(), state);
    return undefined;
  },

  TSModuleDeclaration(node, state) {
    addTranspileDiagnostic(DiagnosticMessages.moduleDeclarationNotSupported(), state);
    return undefined;
  },

  TSVoidKeyword: (node, state) => {
    return createSourceNode(node, 'void');
  },

  TSAsExpression: (node, state) => {
    return createSourceNode(node, chunks(node.expression));
  },

  TSTypeAssertion: node => createSourceNode(node, chunks(node.expression)),

  TSSatisfiesExpression: (node, state) => {
    addTranspileDiagnostic(DiagnosticMessages.satisfiesExpressionErased(), state, false);
    return createSourceNode(node, chunks(node.expression));
  },

};
