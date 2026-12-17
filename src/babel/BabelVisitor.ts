import { NodePath } from '@babel/traverse'
import { ArrowFunctionExpression, VariableDeclarator, VariableDeclaration, TemplateElement, TemplateLiteral, NumericLiteral, CallExpression, ExpressionStatement, MemberExpression, IfStatement, FunctionDeclaration, BlockStatement, BinaryExpression, ReturnStatement, ObjectProperty, ObjectExpression, ArrayExpression, AssignmentExpression, NullLiteral, ObjectPattern, ThisExpression, BooleanLiteral, ForStatement, UpdateExpression, WhileStatement, ForOfStatement, UnaryExpression, LogicalExpression, NewExpression, ConditionalExpression, ClassDeclaration, ClassMethod, ClassBody, Super, TSStringKeyword, TSArrayType, TSAnyKeyword, TSTypeAnnotation, TSBooleanKeyword, TSNumberKeyword, TSTypeReference, TSEnumDeclaration, TSEnumMember, TSModuleBlock, TSModuleDeclaration, ExportNamedDeclaration, TSLiteralType, ThrowStatement, ImportSpecifier, EmptyStatement, ImportDeclaration, TSVoidKeyword, ClassProperty, StringLiteral, Identifier, Program, SwitchStatement, SwitchCase, BreakStatement, DoWhileStatement, ContinueStatement, TryStatement, CatchClause, TSAsExpression, TSSatisfiesExpression, AssignmentPattern, TSParameterProperty, SpreadElement, RestElement, FunctionExpression, ObjectMethod, isIdentifier, isCallExpression, isMemberExpression, ArrayPattern, isRestElement, isAssignmentExpression, TSNonNullExpression, RegExpLiteral, isObjectProperty, AwaitExpression, isAssignmentPattern, isObjectPattern, isArrayPattern, isArrowFunctionExpression, ClassPrivateProperty, ClassPrivateMethod, YieldExpression } from '@babel/types'
import { HSBabelNode } from '../interfaces.js'
import { DiagnosticMessages } from '../DiagnosticMessages.js'
import { TranspileState } from './TranspileState.js'
import { addIndentationToStatements, childChunks, chunks, createSourceNode, escapeString, getTempVariableName, isNumericLiteralInRoLongIntegerCast } from './BabelUtils.js'
import { getChunksText, isValidStandaloneBrsCallStatement, splitSurroundingCommentChunks } from './brs-utils.js'

import { HsSourceNode } from './HsSourceNode.js'
import { onSpreadElementExit } from './SpreadUtils.js'
import { handleBinaryExpression } from './BinaryExpression-utils.js'
import { indentNode } from '../lib/SourceIndentationUtil.js'
import { expressionMayHaveSideEffects, handleUnaryExpression, onEnterUnaryExpression } from './UnaryExpression-utils.js'
// import { getStructDataSourceNodeOnExitCallExpression, processStructOnEnter } from './StructData.js'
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
import { handleCatchClause, handleCatchStatement, handleTryStatement } from './TryCatch-utilts.js'
import { handleIfStatement } from './IfStatement-utils.js'
import { evaluateConditionalFlagExpression, containsFlagIdentifier } from './ConditionalCompilation.js'
import { logLevelByName } from './TranspileState.js'
import { handleFunctionDeclaration, handleNestedFunctionDeclaration, handleReturnStatement } from './FunctionDeclaration-utils.js'
import { handleVariableDeclarator } from './VariableDeclaratorHandler.js'
import { checkAsyncFunctionExpression, checkForAwait, isAsyncAwaitEnabled, onAsyncClassMethodExit, onAsyncFunctionDeclarationExit, onAsyncFunctionEnter, onAwaitExpressionExit, onYieldExpressionExit } from './AsyncFunction-utils.js'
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
    const param = node.params[index] as any;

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

export const traverseEnterHandlers: Record<string, (node: any, state?: TranspileState) => void> = {
  Program(node: Program, state: TranspileState) {
    analyzeLocalIdentifierBindings(state.nodePath as unknown as NodePath<Program>, state);
    analyzeLiveClosureBindings(state.nodePath as unknown as NodePath<Program>, state);
  },

  SwitchStatement(node: SwitchStatement, state: TranspileState) {
    node.discriminant['tmpDiscriminantVarName'] = getTempVariableName();
  },

  IfStatement(node: IfStatement, state: TranspileState) {
    const mightBeFlagConditional = containsFlagIdentifier(node.test as any);
    const evalRes = mightBeFlagConditional
      ? evaluateConditionalFlagExpression(node.test as any, state.config)
      : { canEvaluate: false } as any;
    if (evalRes.canEvaluate && typeof evalRes.value === 'boolean' && evalRes.value === false) {
      node['_hsSuppressDiags'] = true;
      state.suppressDiagnosticsDepth++;
    }
  },

  FunctionExpression: (node: FunctionExpression, state: TranspileState) => {
    if (node.generator) {
      reportGeneratorNotSupported(node, state);
    }
    checkAsyncFunctionExpression(node, state);
    state.pushFunction(state.nodePath as any);
    // Check if it's not a top-level function and not an HSImport
    // const isTopLevelFunction = state.nodePath.scope.parent === null; // No parent means it's top-level
    // const isHSImport = node['isHSImport'];

    // Mark as a function object if not top-level and not an HSImport
    // if (!isTopLevelFunction && !isHSImport) {
    //   node['isFunctionObject'] = true;
    //   node['isArrowFunction'] = true;
    //   state.pushClosureFunction(state.nodePath as any);
    // }
    // node['paramIndexMap'] = {};
    // for (let index = 0; index < node.params.length; index++) {
    //   const param = node.params[index] as any;
    //   node['paramIndexMap'][param.name] = index;
    // }
  },

  ExpressionStatement: (node: ExpressionStatement, state: TranspileState) => {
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

  SpreadElement: (node: SpreadElement, state: TranspileState) => {
    node.argument['isBeingSpread'] = true;
  },

  CallExpression: (node: CallExpression & HSBabelNode, state: TranspileState) => {
    onInlineArrayCallEnter(node, state);
  },

  OptionalCallExpression: (node: any, state: TranspileState) => {
    onInlineArrayCallEnter(node, state);
  },

  ArrowFunctionExpression: (node: ArrowFunctionExpression, state: TranspileState) => {
    const inlineInfo = (node as any)['_hsInlineArrayCallback'];
    if (inlineInfo) {
      state.inlineArrayCallbackStack.push(inlineInfo);
      return;
    }
    onAsyncFunctionEnter(node, state);
    state.pushFunction(state.nodePath as any);

    // Check if it's not a top-level function and not an HSImport
    const isTopLevelFunction = state.nodePath.scope.parent === null; // No parent means it's top-level
    const isHSImport = node['isHSImport'];

    // Mark as a function object if not top-level and not an HSImport
    if (!isTopLevelFunction && !isHSImport) {
      node['isFunctionObject'] = true;
      node['isArrowFunction'] = true;
      state.pushClosureFunction(state.nodePath as any);
    }
    if (!node['isAsyncLowered']) {
      populateClosureParamIndexMap(node, state);
    }
  },

  RestElement: (node: RestElement, state: TranspileState) => {
    // Find the parent function node of this rest element
    const functionNode = state.nodePath.getFunctionParent()?.node;

    if (functionNode) {
      functionNode['isVariadic'] = true;

      // Optionally add any other flags or attributes you need for transpilation
      functionNode['variadicParam'] = node;
      //FIXME - babel type issues
      functionNode['variadicParamIndex'] = functionNode.params.indexOf(node as any);
    }
    node['isVariadic'] = true;
  },

  // CallExpression: (node: CallExpression, state: TranspileState) => {
  //   onCallExpressionEnter(node, state);
  //   //Note ViewStructs as aa's has been deprecated - the box is fast enough for the struct classes
  //   // processStructOnEnter(node, state);
  // },

  FunctionDeclaration: (node: FunctionDeclaration, state: TranspileState) => {
    if (node.generator && !(node.async && isAsyncAwaitEnabled(state))) {
      reportGeneratorNotSupported(node, state);
    }
    if (isNestedSynchronousFunctionDeclaration(state.nodePath, state)) {
      node['_hsNestedSynchronousFunction'] = true;
      state.pushFunction(state.nodePath as any);
      node['isFunctionObject'] = true;
      node['isArrowFunction'] = true;
      state.pushClosureFunction(state.nodePath as any);
      populateClosureParamIndexMap(node, state);
      return;
    }
    state.currentFunction = state.nodePath as any;
    onAsyncFunctionEnter(node as any, state);
  },

  ClassMethod(node: ClassMethod, state: TranspileState) {
    if (node.generator && !(node.async && isAsyncAwaitEnabled(state))) {
      reportGeneratorNotSupported(node, state);
    }
    state.currentFunction = state.nodePath as any;
    onAsyncFunctionEnter(node as any, state);

    // Babel does not register scope bindings for constructor parameter
    // properties (TSParameterProperty wraps the Identifier and is missing from
    // getBindingIdentifiers.keys). Without a binding, closures created inside
    // the constructor (e.g. in super() arguments) never see the param as a
    // capturable variable, so the bare identifier leaks into BrightScript and
    // is invalid at call time. Register the inner identifier as a 'param'
    // binding so the standard closure-capture machinery applies.
    const methodPath = state.nodePath as any;
    node.params.forEach((param: any, i: number) => {
      if (param.type === 'TSParameterProperty') {
        let inner = methodPath.get(`params.${i}.parameter`);
        if (inner.node.type === 'AssignmentPattern') {
          inner = inner.get('left');
        }
        if (inner.node.type === 'Identifier' && !methodPath.scope.hasOwnBinding(inner.node.name)) {
          methodPath.scope.registerBinding('param', inner);
        }
      }
    });
  },

  ClassProperty(node: ClassProperty, state: TranspileState) {
    state.currentClassProperty = state.nodePath as any;
  },

  ObjectMethod(node: ObjectMethod, state: TranspileState) {
    if (node.generator) {
      reportGeneratorNotSupported(node, state);
    }
  },

  LogicalExpression(node: LogicalExpression, state: TranspileState) {
    return handleLogicalExpressionEnter(node, state);
  },

  UnaryExpression(node: UnaryExpression, state: TranspileState) {
    onEnterUnaryExpression(node, state);
  }
};

export const traverseExitHandlers: Record<string, (node: any, state?: TranspileState) => HsSourceNode | undefined> = {
  File: (node: File, state: TranspileState) => {
    return undefined;
  },
  Program: (node: Program, state: TranspileState) => {
    return state.moduleManager.createModuleInitializerFunction(state.nodePath as unknown as NodePath<Program>, state)
  },
  ArrowFunctionExpression: (node: ArrowFunctionExpression, state: TranspileState) => {
    if ((node as any)['_hsInlineArrayCallback']) {
      state.inlineArrayCallbackStack.pop();
      return createSourceNode(node, chunks(node.body));
    }
    state.popFunction(state.nodePath as any);
    state.popClosureFunction();
    return state.functionManager.onArrowExpressionExit(node, state);
  },

  FunctionExpression: (node: FunctionExpression, state: TranspileState) => {
    state.popClosureFunction();
    return state.functionManager.onFunctionExpressionExit(node, state);
  },

  FunctionDeclaration: (node: FunctionDeclaration, state: TranspileState) => {
    if (node['_hsNestedSynchronousFunction']) {
      state.popFunction(state.nodePath as any);
      state.popClosureFunction();
      return handleNestedFunctionDeclaration(node, state);
    }
    const asyncLowered = onAsyncFunctionDeclarationExit(node as any, state);
    if (asyncLowered) {
      return asyncLowered;
    }
    return handleFunctionDeclaration(node, state);
  },

  AssignmentPattern: (node: AssignmentPattern, state: TranspileState) => {
    return createSourceNode(node, [
      chunks(node.left),
      ' = ',
      chunks(node.right)
    ]);
  },

  StringLiteral: (node: StringLiteral, state: TranspileState) => {
    return createSourceNode(node,
      `"${escapeString(node.value)}"`
    );
  },

  Identifier: (node: Identifier, state: TranspileState) => {
    return handleIdentifier(node, state);
  },

  VariableDeclarator: (node: VariableDeclarator, state: TranspileState) => {
    return handleVariableDeclarator(node, state);
  },
  VariableDeclaration: (node: VariableDeclaration, state: TranspileState) => {
    // BrightScript has no multi-declarator statement: each declarator must be
    // emitted on its own line, or `let a = 1, b = 2` would render as `a = 1b = 2`
    return createSourceNode(node,
      [...childChunks(node.declarations, state.newline), '\n']
    )
  },

  OptionalMemberExpression: (node, state) => {
    const brsCode: any = [handleMemberExpression(node, state)];
    return createSourceNode(node, state.functionManager.getMemberExpressionFunctionPointerSafeChunks(node, state, [brsCode]));
  },

  OptionalCallExpression: (node, state) => {
    // Handle optional method invocations (e.g., `thing?.functionCall()`)
    return handleCallExpression(node, state, true);
  },

  OptionalIndexing: (node, state) => {
    // Handle optional array indexing (e.g., `thing?.[0]`)
    return createSourceNode(node, [
      chunks(node.object), // Base array (e.g., `thing`)
      '?[',
      chunks(node.index), // Index access (e.g., `0`)
      ']'
    ]);
  },

  TemplateElement: (node: TemplateElement, state: TranspileState) => {
    return createSourceNode(node, `"${escapeString(node.value.raw)}"`);
  },
  TemplateLiteral: (node: TemplateLiteral, state: TranspileState) => {
    return handleTemplateLiteral(node, state);
  },

  NumericLiteral: (node: NumericLiteral, state: TranspileState) => {
    //if the literal is > maxint, then we need to append &
    //or if it is cast as roLongInteger
    const explicitlyCastAsRoLongInteger =
      !!node.extra?.isRoLongInteger ||
      isNumericLiteralInRoLongIntegerCast(state);

    if (node.value > MAX_ROKU_SAFE_INT || node.extra.isRoLongInteger) {
      if (!node.extra.isRoLongInteger) {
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
      return createSourceNode(node, `${node.value.toString()}&`);
    }

    return createSourceNode(node, node.value.toString());
  },

  CallExpression: (node: CallExpression & HSBabelNode, state: TranspileState) => {
    return handleCallExpression(node, state);
  },

  ExpressionStatement: (node: ExpressionStatement, state: TranspileState) => {
    if ((node as any)['_hsSuppressDiags']) {
      state.suppressDiagnosticsDepth--;
    }
    const { expression } = node;

    const currentExpressionStatement = state.expressionStack.pop();

    if (expression.type === 'UnaryExpression' && expression.operator === 'void') {
      addTranspileDiagnostic(DiagnosticMessages.statementVoidExpressionErased(), state, false);
      return createSourceNode(node, expressionMayHaveSideEffects(expression.argument) ? ['', ...chunks(expression.argument)] : '');
    }

    //NOTE - an illegal chain is optional chain followed by a member expression, which is not supported in brightscript
    // If illegal chain detected, avoid assigning into an unused temporary variable:
    // emit directly if the lowered expression is already a valid standalone BRS call statement,
    // otherwise consume the expression via hs_discard(...) so Roku does not emit an unused-var warning.
    if (!isAssignmentExpression(expression) && currentExpressionStatement?.['hasIllegalChain']) {
      const { leading, core, trailing } = splitSurroundingCommentChunks(chunks(expression));
      if (isValidStandaloneBrsCallStatement(getChunksText(core))) {
        return createSourceNode(node, ['', ...leading, ...core, ...trailing]);
      }
      return createSourceNode(node, [...leading, 'hs_discard(', ...core, ')', ...trailing]);
    }

    // Return regular expression if no temporary variable needed
    return createSourceNode(node, ['', ...chunks(expression)]);
  },

  BlockStatement: (node: BlockStatement, state: TranspileState) => {
    const preInitVars = getBlockLivePreInitVars(node, state);
    const hoistedFunctions = node.body.filter((stmt) => Boolean((stmt as any)['_hsHoistedNestedFunction']));
    const orderedBody = hoistedFunctions.length > 0
      ? [...hoistedFunctions, ...node.body.filter((stmt) => !(stmt as any)['_hsHoistedNestedFunction'])]
      : node.body;
    const bodyChunks = childChunks(addIndentationToStatements(orderedBody, isAsyncAwaitEnabled(state)), '\n');
    if (preInitVars.length === 0) {
      return createSourceNode(node, bodyChunks);
    }
    const preInitChunks = preInitVars.map((varName) => indentNode(node, `${varName} = { v: invalid }\n`));
    return createSourceNode(node, [...preInitChunks, ...bodyChunks]);
  },

  BinaryExpression: (node: BinaryExpression, state: TranspileState) => {
    return handleBinaryExpression(node, state);
  },

  ReturnStatement: (node: ReturnStatement, state: TranspileState) => {
    return handleReturnStatement(node, state);
  },

  ObjectProperty: (node: ObjectProperty, state: TranspileState) => {
    return handleObjectProperty(node, state);
  },

  AssignmentExpression: (node: AssignmentExpression, state: TranspileState) => {
    return handleAssignmentExpression(node, state);
  },

  ConditionalExpression: (node: ConditionalExpression, state: TranspileState) => {
    return handleConditionalExpression(node, state);
  },

  NullLiteral: (node: NullLiteral) => {
    return createSourceNode(node, 'invalid');
  },

  TSNonNullExpression: (node: TSNonNullExpression, state: TranspileState) => {
    return createSourceNode(node, chunks(node.expression));
  },

  ObjectPattern: (node: ObjectPattern, state: TranspileState) => {
    if ((node as any)._hsAsyncParamPattern) {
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

  ArrayPattern: (node: ArrayPattern, state: TranspileState) => {
    if ((node as any)._hsAsyncParamPattern) {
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

  ThisExpression: (node: ThisExpression, state: TranspileState) => {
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

    return createSourceNode(node, 'm');
  },

  BooleanLiteral: (node: BooleanLiteral) => {
    return createSourceNode(node, `${node.value}`);
  },

  UpdateExpression: (node: UpdateExpression, state: TranspileState) => {
    return handleUpdateExpression(node, state);
  },

  LogicalExpression: (node: LogicalExpression, state: TranspileState) => {
    return handleLogicalExpression(node, state);
  },

  ObjectExpression: (node: ObjectExpression, state: TranspileState) => {
    return handleObjectExpression(node, state);
  },

  ArrayExpression: (node: ArrayExpression, state: TranspileState) => {
    return handleArrayExpression(node, state);
  },

  SpreadElement: (node: SpreadElement, state: TranspileState) => {
    return onSpreadElementExit(node, state);
  },
  ForStatement: (node: ForStatement, state: TranspileState) => {
    return handleForStatement(node, state);
  },

  WhileStatement: (node: WhileStatement, state: TranspileState) => {
    return handleWhileStatement(node, state);
  },

  DoWhileStatement: (node: DoWhileStatement, state: TranspileState) => {
    return handleDoWhileStatement(node, state);
  },

  ForInStatement: (node: any, state: TranspileState) => {
    return handleForInStatement(node, state);
  },

  ForOfStatement: (node: ForOfStatement, state: TranspileState) => {
    checkForAwait(node, state);
    return handleForOfStatement(node, state);
  },
  BreakStatement: (node: BreakStatement, state: TranspileState) => {
    return handleBreakStatement(node, state);
  },

  ContinueStatement: (node: ContinueStatement, state: TranspileState) => {
    return handleContinueStatement(node, state);
  },

  MemberExpression: (node: MemberExpression, state: TranspileState) => {
    // return handleMemberExpression(node, state);
    const brsCode: any = [handleMemberExpression(node, state)];
    return createSourceNode(node, state.functionManager.getMemberExpressionFunctionPointerSafeChunks(node, state, [brsCode]));

  },

  IfStatement: (node: IfStatement, state: TranspileState) => {
    return handleIfStatement(node, state);
  },


  UnaryExpression: (node: UnaryExpression, state: TranspileState) => {
    return handleUnaryExpression(node, state);
  },

  ImportSpecifier: (node: ImportSpecifier, state: TranspileState) => {
    //TBD
    return createSourceNode(node, '');
  },

  EmptyStatement: (node: EmptyStatement, state: TranspileState) => {
    return createSourceNode(node, '');
  },

  SwitchCase: (node: SwitchCase, state: TranspileState) => {
    return handleSwitchCase(node, state);
  },

  SwitchStatement: (node: SwitchStatement, state: TranspileState) => {
    return handleSwitchStatement(node, state);
  },

  AwaitExpression: (node: AwaitExpression, state: TranspileState) => {
    return onAwaitExpressionExit(node as any, state);
  },

  ThrowStatement: (node: ThrowStatement, state: TranspileState) => {
    return createSourceNode(node, ['throw ', chunks(node.argument)]);
  },

  TryStatement: (node: TryStatement, state: TranspileState) => {
    return handleTryStatement(node, state);
  },

  CatchStatement: (node: CatchClause, state: TranspileState) => {
    return handleCatchStatement(node, state);
  },

  CatchClause: (node: CatchClause, state: TranspileState) => {
    return handleCatchClause(node, state);
  },

  ObjectMethod: (node: ObjectMethod, state: TranspileState) => {
    addTranspileDiagnostic(DiagnosticMessages.functionExpressionOnAnonymousObject(), state, false);
    return undefined;
  },


  //IMPORTS

  ExportNamedDeclaration: (node: ExportNamedDeclaration, state: TranspileState) => {
    return createSourceNode(node, chunks(node.declaration));
  },

  ImportDeclaration: (node: ImportDeclaration, state: TranspileState) => {
    return createSourceNode(node, ``);
  },

  NewExpression: (node: NewExpression, state: TranspileState) => {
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

  ClassMethod: (node: ClassMethod, state: TranspileState) => {
    // BRS enforces exact arity: pad methods that narrow an implemented or
    // overridden signature (must run before the async wrapper is staged)
    node['hsArityPad'] = computeMethodArityPadding(node, state);
    onAsyncClassMethodExit(node as any, state);
    return handleClassMethod(node, state);
  },

  ClassProperty: (node: ClassProperty, state: TranspileState) => {
    return handleClassProperty(node, state);
  },

  ClassPrivateProperty: (node: ClassPrivateProperty, state: TranspileState) => {
    addTranspileDiagnostic(DiagnosticMessages.privateClassMemberNotSupported(), state, false);
    return undefined;
  },

  ClassPrivateMethod: (node: ClassPrivateMethod, state: TranspileState) => {
    addTranspileDiagnostic(DiagnosticMessages.privateClassMemberNotSupported(), state, false);
    return undefined;
  },

  YieldExpression: (node: YieldExpression, state: TranspileState) => {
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

  ClassDeclaration: (node: ClassDeclaration, state: TranspileState) => {
    return handleClassDeclaration(node, state);
  },

  ClassBody: (node: ClassBody, state: TranspileState) => {
    return handleClassBody(node, state);
  },

  Super: (node: Super, state: TranspileState) => {
    return handleSuper(node, state);
  },
  RegExpLiteral: (node: RegExpLiteral, state: TranspileState) => {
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


  //Typescript types
  //Strip typescript types
  TSStringKeyword: (node: TSStringKeyword, state: TranspileState) => {
    return undefined;
  },

  TSParameterProperty: (node: TSParameterProperty, state: TranspileState) => {
    return createSourceNode(node, chunks(node.parameter));
  },

  TSArrayType: (node: TSArrayType, state: TranspileState) => {
    return undefined;
  },

  TSAnyKeyword: (node: TSAnyKeyword, state: TranspileState) => {
    return undefined;
  },

  TSTypeAnnotation: (node: TSTypeAnnotation, state: TranspileState) => {
    return undefined;
  },

  TSBooleanKeyword: (node: TSBooleanKeyword, state: TranspileState) => {
    return undefined;
  },

  TSNumberKeyword: (node: TSNumberKeyword, state: TranspileState) => {
    return undefined;
  },

  //FIXME - babel type issues
  // TSBigIntKeyword: (node: TSBigIntKeyword, state: TranspileState) => {
  //   return undefined;
  // },
  TSTypeReference: (node: TSTypeReference, state: TranspileState) => {
    // emit diagnostic when using unsupported Date type
    try {
      const typeName = (node.typeName as any)?.name || '';
      if (typeName === 'Date') {
        addTranspileDiagnostic(DiagnosticMessages.dateTypeNotSupported(), state, false);
      }
    } catch { /* ignore */ }
    return undefined;
  },

  TSEnumDeclaration: (node: TSEnumDeclaration, state: TranspileState) => {
    return undefined;
  },

  TSEnumMember: (node: TSEnumMember, state: TranspileState) => {
    return undefined;
  },

  TSModuleBlock: (node: TSModuleBlock, state: TranspileState) => {
    // console.warn('TSModuleBlock is not supported');
    addTranspileDiagnostic(DiagnosticMessages.tsModuleBlockNotSupported(), state, false);
    //TODO we probs want this
    return undefined;
  },

  TSModuleDeclaration: (node: TSModuleDeclaration, state: TranspileState) => {
    //TODO we probs want this
    // console.warn('TSModuleDeclaration is not supported');
    addTranspileDiagnostic(DiagnosticMessages.moduleDeclarationNotSupported(), state, false);

    return undefined;
    // return `namespace ${node.id.bs}
    //   ${node.body.bs}
    // end namespace`;
  },

  TSLiteralType: (node: TSLiteralType, state: TranspileState) => {
    return undefined;
  },

  TSVoidKeyword: (node: TSVoidKeyword, state: TranspileState) => {
    return createSourceNode(node, 'void');
  },

  TSAsExpression: (node: TSAsExpression, state: TranspileState) => {
    return createSourceNode(node, chunks(node.expression));
  },

  TSSatisfiesExpression: (node: TSSatisfiesExpression, state: TranspileState) => {
    addTranspileDiagnostic(DiagnosticMessages.satisfiesExpressionErased(), state, false);
    return createSourceNode(node, chunks(node.expression));
  },

};
