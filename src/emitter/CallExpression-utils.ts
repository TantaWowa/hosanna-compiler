import { Op } from '../ir/instructions.js';
import ts from 'typescript';

import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { EmissionNode } from '../interfaces';
import { ClosureInfoFlag } from '../typescript/TSProgram';
import { getCachedType, getCachedTypeSymbol, getCachedTypeOfSymbolAtLocation, isTsTypeNumberLikeType } from '../TypeUtils';
import { isIIFE, hasIllegalChain, markExpressionStatementAsNeedingBrsIdentifierFix, chunks, processVariadicArguments, createSourceNode, emitExpression, joinSourceNodes, getTempVariableName, HsIndent, HsOutdent, isFunctionTypeVariableType, isFunctionTypeVariable, isIdentifier, getInvokedFunctionNode, isTsNodeDeclarationKind, isGetterOrSetter, isUserDefinedFunction, createArgumentSourceNode, getIdentifierNameFromExpression } from './EmitUtils';
import { getChunksText, isValidStandaloneBrsCallStatement } from './brs-utils';
import { indentNode } from '../lib/SourceIndentationUtil';
import { TranspilerOpCodes, TranspileState } from './TranspileState';
import {
  isImmutable, isMemberExpression, isThisExpression,
  type Call, type Identifier, type MemberExpression, type NodePath, type OptionalMemberExpression,
} from '../ir/index.js';
import { CallExpressionExpressionHandler as CallExpressionHandler } from './CallExpressionExpressionHandler';
import { getLazyExpressionCaptures } from './NullishCoalescing-utils';
import { HsFile } from '../HsFile';
import { resolveCallArguments } from './node-rendering-utils';
import { checkArrowDefaultArguments } from './ArrowDefaultArguments.js';
import { shouldUnbundleRokuSgVariadicCall } from './roku-sg-variadic-unbundle.js';

const callExpressionHandler = new CallExpressionHandler();

export function onPreprocessCallExpressionEnter(node: Call, state: TranspileState) {
  if (isMemberExpression(node.callee) && isIdentifier(node.callee.property) && node.callee.property.name === 'getDebugFlag') {
    const calleeObject = node.callee.object;
    if (isIdentifier(calleeObject) && calleeObject.name === 'AppUtils') {
      addTranspileDiagnostic(DiagnosticMessages.deprecatedGetDebugFlagApi(), state, false, (node as any).tsNode);
    }
  }

  if ((node as any).callee?.property?.name === 'bind') {
    // store the arg from the binding on the node's object, so we can use it later
    const boundObject = node.arguments[0];
    (node as any).callee.object['bindTargetNode'] = boundObject;
    if (node.arguments.length > 1) {
      //not supported
      addTranspileDiagnostic(DiagnosticMessages.argumentBindingIsNotSuported(), state);
    }
  }
  setFunctionInfoOnCallExpression(node, state);
  //get variadic info
}

export function isCalleeTypeOfInterface(calleeObject: EmissionNode, interfaceName: string, state: TranspileState): boolean {
  const typeChecker = state.file.typeChecker;
  if (!calleeObject || !calleeObject.tsNode) {
    return false;
  }
  const objectType = getCachedType(typeChecker, (calleeObject as any).tsNode);

  const interfaceNode = state.tsInfo.interfaces[interfaceName];

  if (!interfaceNode) {
    throw new Error(`Interface ${interfaceName} not found`);
    return false;
  }

  const interfaceType = getCachedType(typeChecker, interfaceNode);

  // Check if the object type is assignable to the interface type
  return typeChecker.isTypeAssignableTo(objectType, interfaceType);
}


/** Known native Roku/BrightScript functions that must not be invoked through closure or variadic path */
const KNOWN_NATIVE_ROKU_FUNCTIONS = new Set(['CreateObject']);

const nativeArrayMethodsThatNeedSpecialSpreadHandlings: Record<string, boolean> = {
  push: true,
  unshift: true,
  // pop: true,
  // shift: true,
  // splice: true,
  // concat: true,
  // slice: true,
  // fill: true,
  // copyWithin: true,
  // reverse: true,
  // sort: true,
};

/**
 * Marks array.push / array.unshift for hs_array_* spread codegen. Must run even when
 * getInvokedFunctionNode returns null so HS-1115 is not spuriously emitted.
 */
function applyNativeArraySpreadHandlingIfNeeded(node: Call) {
  let callee: { type?: string; property?: { type?: string; name?: string }; expression?: unknown } | null =
    node.callee as { type?: string; property?: { type?: string; name?: string }; expression?: unknown };
  while (callee && callee.type === 'TSNonNullExpression' && callee.expression) {
    callee = callee.expression as typeof callee;
  }
  if (!callee) return;
  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return;
  const prop = callee.property;
  const name = prop?.type === 'Identifier' && typeof prop.name === 'string' ? prop.name : '';
  if (name && nativeArrayMethodsThatNeedSpecialSpreadHandlings[name]) {
    node['_nativeCallNameWhenSpread'] = `hs_array_${name}`;
  }
}

function setFunctionInfoOnCallExpression(node: Call, state: TranspileState) {
  node['_variadicIndex'] = -1;
  applyNativeArraySpreadHandlingIfNeeded(node);

  const tsCall = (node as EmissionNode).tsNode as ts.CallExpression;
  let signatureDeclaration = getInvokedFunctionNode(tsCall, state, true) as ts.SignatureDeclaration;
  // Array.splice's first overload has no rest parameter; select the actual call overload.
  if (ts.isCallExpression(tsCall) && ts.isPropertyAccessExpression(tsCall.expression) &&
    tsCall.expression.name.text === 'splice' &&
    state.file.typeChecker.isArrayType(getCachedType(state.file.typeChecker, tsCall.expression.expression))) {
    signatureDeclaration = state.file.typeChecker.getResolvedSignature(tsCall)?.declaration as ts.SignatureDeclaration ?? signatureDeclaration;
  }
  if (!signatureDeclaration) {
    //ignore
    return;
  }

  //1. is this a built in function;
  node['_isUserDefined'] = isUserDefinedFunction(signatureDeclaration);
  // Resolved function name (for native diagnostic - e.g. variable holding CreateObject)
  node['_invokedFunctionName'] = signatureDeclaration?.name?.getText();

  //2. is this calling a variadic function?
  for (let i = 0; i < signatureDeclaration.parameters?.length || 0; i++) {
    const param = signatureDeclaration.parameters[i];
    // Check if the parameter is a RestElement (variadic argument)
    if (param.dotDotDotToken) {
      node['_variadicIndex'] = i;
      node['_isVariadic'] = true;
      break;
    }
  }
}


export function handleCallExpression(node: Call, state: TranspileState, isOptional: boolean = false) {

  if (isIIFE((node as any).tsNode as ts.CallExpression)) {
    addTranspileDiagnostic(DiagnosticMessages.iifeNotSupported(), state, false);
  }

  // Warn on usage of `.findNode()` method
  if (
    (node.callee.type === 'MemberExpression' || node.callee.type === 'OptionalMemberExpression') &&
    isIdentifier(node.callee.object) &&
    isIdentifier(node.callee.property) &&
    node.callee.property.name === 'findNode'
  ) {
    addTranspileDiagnostic(DiagnosticMessages.findNodeMethodUsage(), state);
  }

  //FIXME - this thing is really really really annoying
  if (node.callee.type === 'TSNonNullExpression') {
    addTranspileDiagnostic(DiagnosticMessages.nonNullOperatorOnCallExpressionIsNotSupported(), state, false);
  }

  const callExpressionTsNode = node.tsNode as ts.CallExpression;
  checkArrowDefaultArguments(node, state);
  resolveCallArguments(node, state);

  markExpressionStatementAsNeedingBrsIdentifierFix(state);
  let memberCallee = node.callee;
  while (memberCallee.type === 'TSAsExpression' || memberCallee.type === 'TSTypeAssertion' || memberCallee.type === 'TSNonNullExpression' || memberCallee.type === 'TSSatisfiesExpression' || memberCallee.type === 'ParenthesizedExpression') {
    memberCallee = memberCallee.expression;
  }
  const indexedCall = (memberCallee.type === 'MemberExpression' || memberCallee.type === 'OptionalMemberExpression') &&
    memberCallee.computed && isIndexedCallable(memberCallee, callExpressionTsNode, state);
  if (
    memberCallee.type === 'MemberExpression' &&
    !memberCallee.computed &&
    isIdentifier(memberCallee.property) &&
    memberCallee.property.name === 'bind' &&
    node.arguments.length === 1 &&
    isThisExpression(node.arguments[0]) &&
    (memberCallee.object as any)?.isSelfBoundClosureSlot === true
  ) {
    return createSourceNode(node, chunks(memberCallee.object));
  }
  if (!indexedCall) {
    const expressionUtilResult = callExpressionHandler.handleCallExpression(node, state);
    if (expressionUtilResult) return expressionUtilResult;
  }

  let isVariadic = node['_isVariadic'];
  //note, some cases will prevent us being variadic..
  //mainly a native function call with one argument that is not spread.
  if (!node['_isUserDefined'] && !node['hasSpreadElementsThatNeedBundling']) {
    isVariadic = false;
  }
  if (isVariadic) {
    const rokuUnbundle = shouldUnbundleRokuSgVariadicCall(node);
    if (rokuUnbundle) {
      if (node.arguments.length > rokuUnbundle.rule.maxTotalArguments) {
        addTranspileDiagnostic(DiagnosticMessages.rokuCallFuncTooManyArguments(rokuUnbundle.rule.maxTotalArguments), state);
      }
      isVariadic = false;
    }
  }
  if (isMemberExpression(memberCallee) && memberCallee['hsAsyncSlot']) {
    // Forward the original arguments to closures. Plain methods need a
    // positional call with the original receiver, including arities > 8.
    const rawArgs = node.arguments.map(arg => createArgumentSourceNode(arg));
    const fixed = isVariadic ? node['_variadicIndex'] : rawArgs.length;
    const forwarded = Array.from({ length: fixed }, (_, i) => `values[${i}]`);
    if (isVariadic) forwarded.push(`hs_array_slice(values, ${fixed})`);
    return createSourceNode(node, [
      'hs_async_invokeMember(', chunks(memberCallee.object), ', ', chunks(memberCallee), ', [',
      ...joinSourceNodes(rawArgs, ', '), '], function(receiver, values)', state.newline,
      HsIndent, `return receiver.__hsAsyncMember(${forwarded.join(', ')})`, state.newline, HsOutdent, 'end function)'
    ]);
  }

  let args = [];
  if (isVariadic) {
    //check if
    args = processVariadicArguments(node, state);
  } else {
    args = node.arguments.map((arg) => createArgumentSourceNode(arg));
  }

  // Diagnostic: native Roku functions (e.g. CreateObject) must not be invoked through closure or variadic path
  // Skip when we have special spread handling (e.g. push/unshift -> hs_array_push/hs_array_unshift)
  const isClosureCall = callExpressionTsNode?.[ClosureInfoFlag.IsTranspiledAsFunctionCall] ||
    callExpressionTsNode?.expression?.[ClosureInfoFlag.IsTranspiledAsFunctionCall];
  if (!node['_nativeCallNameWhenSpread'] &&
      (isClosureCall || node['hasSpreadElementsThatNeedBundling'] || node.arguments.some(arg => arg.type === 'SpreadElement'))) {
    const calleeName = getIdentifierNameFromExpression(node.callee) || 'unknown';
    const invokedName = node['_invokedFunctionName'] as string | undefined;
    if (node['_isUserDefined'] === false || KNOWN_NATIVE_ROKU_FUNCTIONS.has(calleeName) ||
        (invokedName != null && KNOWN_NATIVE_ROKU_FUNCTIONS.has(invokedName))) {
      addTranspileDiagnostic(DiagnosticMessages.nativeFunctionClosureOrVariadicInvocation(invokedName ?? calleeName), state);
    }
  }

  /**
 * 🚦 Call Rendering: 5 Key Scenarios
 *
 * 1️⃣ **Closure Calls:**
 *    - If the function is a closure (tracked via `ClosureInfoFlag.IsTranspiledAsFunctionCall`),
 *      we invoke it using `.call(...)`.
 *    - Closures always receive their arguments bundled up in an array.
 *    - If the function is variadic, we wrap args with `hs_spread_array([], ...)`.
 *    - Example output:
 *      ```brightscript
 *      myClosure.call(invalid, [arg1, arg2])
 *      ```
 *
 * 2️⃣ **Native Variadic + Spread Case:**
 *    - If we have a variadic function **AND** it’s a native function (e.g., `push`)
 *      that requires special handling when a spread is present.
 *    - We use a **special native helper** (e.g., `hs_push`).
 *    - Example output:
 *      ```brightscript
 *      hs_push(arr, hs_spread_array(...))
 *      ```
 *
 * 3️⃣ **General Variadic Call with Extra Args:**
 *    - If the function is variadic **AND** we have **more arguments than regular params**,
 *      we generate a call where:
 *      - regular (non-variadic) params go first,
 *      - followed by `hs_spread_array(...)` to capture the rest.
 *    - Example output:
 *      ```brightscript
 *      myFunc(arg1, arg2, hs_spread_array(...))
 *      ```
 *
 * 4️⃣ **Variadic Call with Only Regular Args:**
 *    - If the function is variadic **BUT** all provided args are regular (no extra for the rest param),
 *      we render it as a normal function call without any spread wrapping.
 *    - Example output:
 *      ```brightscript
 *      myFunc(arg1, arg2)
 *      ```
 *    - ⚠️ NOTE: This case may need review to confirm whether an empty array should be passed
 *      for the variadic part if the runtime expects it.
 *
 * 5️⃣ **Default Function Call:**
 *    - Standard case for non-variadic, non-closure functions.
 *    - Simply renders a regular call with its arguments.
 *    - Example output:
 *      ```brightscript
 *      myFunc(arg1, arg2)
 *      ```
 */


  // 1. We are a closure so we need to invoke . call

  //note - in some cases, for optional fields that are NOT used with optional chaining, the closure call might be in the epxression, so we need to check the tsNode
  // and the expression node
  if (indexedCall || isClosureCall) {
    const hasClosureSpread = node.arguments.some((argument) => argument.type === 'SpreadElement');
    const closureArgs = node.arguments.map((argument) => argument.type === 'SpreadElement'
      ? [`"${TranspilerOpCodes.NextItemNeedsSpread}", `, chunks(argument.argument)]
      : createArgumentSourceNode(argument));
    const closureArgumentArray = [
      hasClosureSpread ? 'hs_spread_array([' : '[',
      ...joinSourceNodes(closureArgs, ', '),
      hasClosureSpread ? '])' : ']',
    ];
    // Function-typed PROPERTIES declared on an interface / type literal can be
    // backed at runtime by a transpiled closure (object-literal or arrow impl)
    // OR by a plain BrightScript method (class instance impl). A bare
    // `.call(invalid, [...])` crashes on the latter ("Member function not
    // found"), so those call sites go through hs_callable_invoke dual dispatch.
    if ((memberCallee.type === 'MemberExpression' || memberCallee.type === 'OptionalMemberExpression') &&
      (indexedCall || isInterfaceFunctionPropertyCallee(callExpressionTsNode, state))) {
      const optionalReceiver = memberCallee.type === 'OptionalMemberExpression';
      const useOptional = isOptional || optionalReceiver;
      if (!indexedCall) {
        const memberName = memberCallee.computed ? '[computed]' : (memberCallee.property as Identifier).name;
        addTranspileDiagnostic(DiagnosticMessages.interfaceFunctionPropertyDualDispatch(memberName), state, false, callExpressionTsNode);
      }
      const nameChunks = memberCallee.computed
        ? chunks(memberCallee.property)
        : [`"${(memberCallee.property as Identifier).name}"`];
      const variadicArg = isVariadic ? [`, ${node['_variadicIndex']}`] : [];
      const deferArguments = node.arguments.some(arg => !isIdentifier(arg) && !isImmutable(arg));
      if (indexedCall && (optionalReceiver || deferArguments)) {
        // BrightScript evaluates call arguments even with ?(. Guard the member before
        // evaluating arguments, and an optional receiver before evaluating its key.
        const receiver = getTempVariableName();
        const key = getTempVariableName();
        const fn = getTempVariableName();
        let memberPath = state.nodePath.get('callee') as NodePath;
        while (memberPath.node !== memberCallee) memberPath = memberPath.get('expression') as NodePath;
        const captures = getLazyExpressionCaptures([
          memberPath.get('property') as NodePath, ...(state.nodePath.get('arguments') as NodePath[])
        ], state);
        return createSourceNode(node, [
          `(function(${[receiver, ...captures].join(', ')})`, state.newline, HsIndent,
          ...(optionalReceiver ? [`if ${receiver} = invalid then return invalid`, state.newline] : []),
          `${key} = `, ...nameChunks, state.newline,
          `${fn} = ${receiver}[${key}]`, state.newline,
          ...(callExpressionTsNode.questionDotToken ? [`if ${fn} = invalid then return invalid`, state.newline] : []),
          `return ${receiverCallHelper(node, state)}(${fn}, `, ...closureArgumentArray, `, ${receiver}, ${key}`, ...variadicArg, ')', state.newline,
          HsOutdent, 'end function)(', ...chunks(memberCallee.object), `, ${captures.join(', ')})`
        ]);
      }
      return createSourceNode(node, [
        useOptional ? 'hs_callable_invoke_optional(' : 'hs_callable_invoke(',
        ...chunks(memberCallee.object),
        ', ',
        ...nameChunks,
        ', ',
        ...closureArgumentArray,
        ...variadicArg,
        ')'
      ]);
    }

    // Closures dispatch through top-level runtime helpers so closure shells omit
    // per-instance call/apply/bind/rebind method keys.
    // On physical Roku BrightScript, a free function call cannot start a chained
    // `.member()` statement (`hs_closure_call(...).foo()`), so flag illegal chains.
    const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];
    if (
      currentExpressionStatement &&
      (state.nodePath.parentPath?.isMemberExpression() || state.nodePath.parentPath?.isOptionalMemberExpression())
    ) {
      currentExpressionStatement['hasIllegalChain'] = true;
    }
    const closureArgsOrInvalid = (!hasClosureSpread && node.arguments.length === 0)
      ? ['invalid']
      : closureArgumentArray;
    if (isOptional) {
      const deferArguments = node.arguments.some(arg => !isIdentifier(arg) && !isImmutable(arg));
      if (deferArguments) {
        const fnTemp = getTempVariableName();
        const captures = getLazyExpressionCaptures(state.nodePath.get('arguments') as NodePath[], state);
        const captureParams = captures.length > 0 ? `, ${captures.join(', ')}` : '';
        return createSourceNode(node, [
          `(function(${fnTemp}${captureParams})`, state.newline, HsIndent,
          `if ${fnTemp} = invalid then return invalid`, state.newline,
          `return hs_closure_call(${fnTemp}, invalid, `, ...closureArgsOrInvalid, `)`, state.newline,
          HsOutdent, `end function)(`, ...chunks(node.callee), captureParams, `)`
        ]);
      }
      return createSourceNode(node, [
        `hs_closure_call_optional(`,
        ...chunks(node.callee),
        `, invalid, `,
        ...closureArgsOrInvalid,
        `)`
      ]);
    }
    return createSourceNode(node, [
      `hs_closure_call(`,
      ...chunks(node.callee),
      `, invalid, `,
      ...closureArgsOrInvalid,
      `)`
    ]);
  }

  if (
    (memberCallee.type === 'MemberExpression' || memberCallee.type === 'OptionalMemberExpression') &&
    isDynamicMemberCallable(memberCallee, callExpressionTsNode, state)
  ) {
    return emitDynamicMemberCall(node, memberCallee, callExpressionTsNode, state, isOptional);
  }

  // Handle Variadic Arguments for Regular Calls
  if (isVariadic) {
    const args = processVariadicArguments(node, state);
    const variadicParamIndex = node['_variadicIndex'];
    //These cases are all when the target function is variadic

    if (node['hasSpreadElementsThatNeedBundling'] && node['_nativeCallNameWhenSpread']) {
      //2. SPECIAL CASE: We have a variadic function and we need to spread the arguments
      // But it is a native function, so we need to call an alternate function

      return createSourceNode(node, [
        `${node['_nativeCallNameWhenSpread']}(`,
        ...chunks((node.callee as MemberExpression).object),
        ', ',
        ...joinSourceNodes(args, ', '),
        // 'hs_spread_array([', ...joinSourceNodes(args, ', '),
        // '])',
        ')'
      ]);
    }
    if (args.length > variadicParamIndex) {
      //3. We have a variadic function and we have more arguments than regular arguments,
      //so we have to spread them all into one array (transpiler will handle this in the function renderer)
      const callArgsChunks = [
        variadicParamIndex > 0 ? joinSourceNodes(args.slice(0, variadicParamIndex), ', ') : '',
        variadicParamIndex > 0 && args.length > variadicParamIndex ? ', ' : '',
        joinSourceNodes(args.slice(variadicParamIndex), ', '),
      ];
      const hoisted = tryHoistChainedStatementCall(node, callArgsChunks, state, isOptional);
      if (hoisted) {
        return hoisted;
      }
      return createSourceNode(node, [
        ...chunks(node.callee),
        '(',
        ...callArgsChunks,
        ')'
      ]);
    } else {
      //4. We have a variadic function and we have less arguments than regular arguments,
      //CHECKME
      //CHECKME
      //CHECKME
      //CHECKME
      //CHECKME
      //I thnk this might be wrong!!
      const callArgsChunks = [joinSourceNodes(args, ', ')];
      const hoisted = tryHoistChainedStatementCall(node, callArgsChunks, state, isOptional);
      if (hoisted) {
        return hoisted;
      }
      return createSourceNode(node, [
        ...chunks(node.callee),
        '(',
        ...callArgsChunks,
        ')'
      ]);
    }
  }

  if (state.expressionStack[state.expressionStack.length - 1]?.['hasIllegalChain']) {
    const hoisted = tryHoistChainedStatementCall(node, [joinSourceNodes(args)], state, isOptional);
    if (hoisted) return hoisted;
  }
  return emitExpression(node, {
    op: isOptional ? Op.OptionalCall : Op.Call,
    callee: chunks(node.callee),
    args,
  });
}

const MODULE_ACCESSOR_MEMBER_RE = /^(__hs_m_[A-Za-z0-9_]+\(\))(\.[A-Za-z0-9_]+|\["[^"]+"\])$/;

/**
 * In statement position, BrightScript rejects chained calls whose receiver begins
 * with a function call (such as `__hs_m_foo_1().state.rows.push(n)`). Hoisting
 * the receiver into a local temporary (`hs_tmp = receiver` followed by
 * `hs_tmp.push(n)`) produces valid BrightScript where `hs_tmp` is read, avoiding
 * an unused-variable warning from discarding the method return value into a temp.
 */
function tryHoistChainedStatementCall(
  node: Call & EmissionNode,
  callArgsChunks: any[],
  state: TranspileState,
  isOptional: boolean
) {
  if (isOptional || node.type !== 'CallExpression' || !state.nodePath.parentPath?.isExpressionStatement()) {
    return undefined;
  }
  const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];
  if (!currentExpressionStatement?.['hasIllegalChain']) {
    return undefined;
  }

  const callee: any = node.callee;
  if (callee?.transpiledCodeBefore?.length) {
    return undefined;
  }

  if (callee?.type === 'MemberExpression' && !hasIllegalChain(callee) && !callee.object?.transpiledCodeBefore?.length) {
    const calleeText = getChunksText(chunks(callee));
    const objText = getChunksText(chunks(callee.object));
    if (
      objText.length > 0 &&
      !objText.trimStart().startsWith("'") &&
      !calleeText.trimStart().startsWith("'") &&
      calleeText.startsWith(objText) &&
      !isValidStandaloneBrsCallStatement(`${calleeText}()`)
    ) {
      const memberSuffix = calleeText.slice(objText.length);
      if (memberSuffix.startsWith('.') || memberSuffix.startsWith('[')) {
        currentExpressionStatement['hasIllegalChain'] = false;
        const receiverTemp = getTempVariableName();
        const suffixChunks = callee.computed && memberSuffix === `[${getChunksText(chunks(callee.property))}]`
          ? ['[', chunks(callee.property), ']']
          : [memberSuffix];
        return createSourceNode(node, [
          `${receiverTemp} = `,
          chunks(callee.object),
          state.newline,
          indentNode(node, [
            receiverTemp,
            ...suffixChunks,
            '(',
            ...callArgsChunks,
            ')',
          ]),
        ]);
      }
    }
  } else if (callee?.type === 'Identifier') {
    const calleeText = getChunksText(chunks(callee));
    const match = calleeText.match(MODULE_ACCESSOR_MEMBER_RE);
    if (match) {
      currentExpressionStatement['hasIllegalChain'] = false;
      const receiverTemp = getTempVariableName();
      return createSourceNode(node, [
        `${receiverTemp} = ${match[1]}`,
        state.newline,
        indentNode(node, [
          `${receiverTemp}${match[2]}(`,
          ...callArgsChunks,
          ')',
        ]),
      ]);
    }
  }

  return undefined;
}


export function isCallExpressionOnAFunctionType(node: Call, state: TranspileState) {
  const callee = (node as any).callee;

  const path = state.nodePath;
  const object = (callee as any).object as EmissionNode;

  if (isThisExpression(object)) {
    // Directly handle `this` context
    const objectType = getCachedType(state.file.typeChecker, object.tsNode);

    if (objectType) {
      // This object.thing is a function type
      const propertySymbol = objectType.getProperty(callee.property.name);

      if (propertySymbol) {
        if (propertySymbol) {
          const propertyType = getCachedTypeOfSymbolAtLocation(state.file.typeChecker, propertySymbol, callee.property.tsNode);

          if (propertyType && isFunctionTypeVariable(callee.property.tsNode, state.file.typeChecker, state)) {
            // console.info(`Property ${callee.property.name} is a function type.`);
            // The object is a function, treat it as a closure
            return true;
          }
        }
      }
    }
  } else {
    // Check if the callee is a direct identifier (e.g., myFunc())
    const binding = isIdentifier(object)
      ? path.scope.getBinding((object as unknown as Identifier).name)
      : undefined;

    if (binding) {
      const tsFunction = getInvokedFunctionNode(callee.tsNode, state);

      if (
        // (tsFunction as any)?.parent?.isTranspiledAsClosure ||
        // (tsFunction as any)?.irNode?.isTranspiledAsClosure ||
        (tsFunction as any)?.parent?.requiresClosureCall ||
        (tsFunction as any)?.irNode?.requiresClosureCall ||
        (tsFunction && isClosureTypeFunction(tsFunction, state.file, state))
      ) {
        return true;
      }

      // Check if this is a function property on an object (e.g., obj.method())
      const objectType = getCachedType(state.file.typeChecker, (callee.object as any).tsNode);

      if (objectType) {
        // Lookup property inside the object
        const propertySymbol = objectType.getProperty(callee.property.name);

        if (propertySymbol) {
          // Get the type of the property
          const propertyType = getCachedTypeOfSymbolAtLocation(state.file.typeChecker, propertySymbol, callee.property.tsNode);

          if (propertyType && isFunctionTypeVariable(callee.property.tsNode, state.file.typeChecker, state)) {
            return true;
          }
        }
      }
    }

    if (isMemberExpression(callee) && callee.computed) {

      const computedObjectType = getCachedType(state.file.typeChecker, (callee.object as any).tsNode);

      if (computedObjectType) {
        let indexSignature: ts.Type | undefined;
        const propertyType = getCachedType(state.file.typeChecker, (callee.property as any).tsNode);

        if (isTsTypeNumberLikeType(propertyType, state.file.typeChecker)) {
          // Handle array indexing (e.g., `eventHandlers[0]`)
          indexSignature = computedObjectType.getNumberIndexType();
        } else {
          // Handle dictionary-style lookup (e.g., `eventHandlers["onBlur"]`)
          indexSignature = computedObjectType.getStringIndexType();
        }

        if (indexSignature && isFunctionTypeVariableType((callee.property as any).tsNode, indexSignature, state.file.typeChecker, state)) {
          return true;
        }
      }
    }
  }
  return false;
}

export function isConsoleMethod(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const propertyAccess = node.expression;
    if (ts.isIdentifier(propertyAccess.expression) && propertyAccess.expression.text === 'console') {
      return true;
    }
  }
  return false;
}


function isClosureTypeFunction(node: ts.Node, file: HsFile, state: TranspileState) {
  if (isTsNodeDeclarationKind(node, file, (node: ts.Node) =>
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    (ts.isFunctionDeclaration(node) && Boolean(node.parent) && !ts.isSourceFile(node.parent))
  )) {
    return true;
  }
  const type = getCachedType(file.typeChecker, node);

  const expressionNode = (node as any)?.expression;

  // Check if the type has call signatures
  if (type.getCallSignatures().length > 0) {
    // Check if the type is a method
    const symbol = type.symbol;
    if (symbol) {
      const declarations = symbol.getDeclarations();
      if (declarations) {
        for (const declaration of declarations) {
          if (ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration)) {
            // It's a method, return false
            return false;
          } else if (declaration.kind === ts.SyntaxKind.FunctionType) {
            // // It's a function declaration, return true
            // return true;
            //it's a regular function
            return false;
          } else if (ts.isFunctionDeclaration(declaration)) {
            return Boolean(declaration.parent && !ts.isSourceFile(declaration.parent));
          } else if (declaration.kind === ts.SyntaxKind.FunctionExpression) {
            // It's a function expression, return true
            return true;
          } else if (declaration.kind === ts.SyntaxKind.ArrowFunction) {
            // It's an arrow function, return true
            return true;
          }
        }
      }
    }

    if (symbol && symbol.escapedName === '__type') {
      // Check for any so unsupported calls produce a diagnostic.
      (node as any).isTranspiledAsClosure = true;
      if (type.flags & ts.TypeFlags.Any) {
        addTranspileDiagnostic(DiagnosticMessages.callOnAnonymousFunctionValueNotPermitted(), state);
        return false;
      }
      return true;
    }
  }

  // Check if the type is the built-in Function type
  if (type.symbol && type.symbol.escapedName === 'Function') {
    return true;
  }

  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(expressionNode) &&
    expressionNode.name.text === 'bind'
  ) {
    return true; // ✅ Functions created via `.bind()` are closures
  }

  if ((node as any).expression) {
    const expressionType = getCachedType(file.typeChecker, (node as any).expression);
    if (isGetterOrSetter(expressionType)) {
      return false
    }
    if (expressionType.getCallSignatures().length > 0) {
      return true;
    }
    if (type.flags & ts.TypeFlags.Any) {
      //check if it's a known method
      if (expressionType.symbol)
        if (!(expressionType as any)?.members?.has(((node as any).name?.text))) {

          if ((type as any).intrinsicName === 'error') {
            node['isAnyTypeIfNotGetterSetter'] = true;
            //FIXME something is wrong with this type
            return false;
          }
          addTranspileDiagnostic(DiagnosticMessages.callOnAnonymousFunctionValueNotPermitted(), state);
          return false;
        }
    }
  }

  if (
    ts.isCallExpression(node) &&
    (ts.isArrowFunction(expressionNode) || ts.isFunctionExpression(expressionNode))
  ) {
    addTranspileDiagnostic(DiagnosticMessages.callOnAnonymousFunctionValueNotPermitted(), state);
    return false;
  }

  return false;

}

export function receiverCallHelper(node: Call, state: TranspileState): string {
  const program = state.nodePath.findParent(path => path.isProgram());
  let name = program.getData<string>('receiverCallName');
  if (name) return name;

  name = `__hs_invoke_${state.moduleManager.getModuleName(state.file.srcPath)}`;
  const bindings = new Set<string>();
  for (const scope of state.file.bindingScopes) {
    for (const key of Object.keys(scope.bindings)) bindings.add(key.toLowerCase());
  }
  while (bindings.has(name.toLowerCase())) name += '_';
  program.setData('receiverCallName', name);
  program.setData('receiverCall', createSourceNode(node.callee, `
function ${name}(fn, args, target = invalid, name = invalid, variadicIndex = -1)
  if name = invalid
    if not hs_isFunction(fn) or type(args[0]) <> "roAssociativeArray" then return hs_closure_call_any(fn, args)
    target = args[0]
    args = hs_array_slice(args, 1)
    if args.count() > 8 then args = [args]
  else
    if type(fn) = "roAssociativeArray" then return hs_closure_call(fn, invalid, args)
    if hs_isFunction(target[name]) and target[name] = fn then return hs_callable_invoke(target, name, args, variadicIndex)
  end if
  key = "__hsCall"
  deleteKey = invalid
  for each field in target
    member = target[field]
    if hs_isFunction(member) and member = fn then return hs_callable_invoke(target, field, args, variadicIndex)
    if lcase(field) = "delete" then deleteKey = field
    if len(field) >= len(key) and instr(1, lcase(field), "__hscall") = 1 then key = field + "_"
  end for
  if deleteKey <> invalid
    key = deleteKey
    previous = target[key]
  end if
  target[key] = fn
  try
    result = hs_callable_invoke(target, key, args, variadicIndex)
  catch caught
    if deleteKey <> invalid then target[key] = previous else target.Delete(key)
    throw caught
  end try
  if deleteKey <> invalid then target[key] = previous else target.Delete(key)
  return result
end function
`));
  return name;
}

// Numeric array indexes select closure values. Only string-keyed callable
// members can also be backed by a BrightScript instance method.
function isIndexedCallable(member: MemberExpression | OptionalMemberExpression, call: ts.CallExpression, state: TranspileState): boolean {
  const index = (member.property as EmissionNode).tsNode;
  const access = (member as EmissionNode).tsNode;
  if (!index || !access) return false;
  const callee = call?.expression ?? access;
  if (ts.isStringLiteral(index) && (callee === access || isInterfaceFunctionPropertyCallee(call, state))) return false;
  const checker = state.file.typeChecker;
  const key = getCachedType(checker, index);
  if (key.flags & ts.TypeFlags.Any || !checker.isTypeAssignableTo(key, checker.getStringType())) return false;
  const signatures = checker.getNonNullableType(getCachedType(checker, callee)).getCallSignatures();
  return signatures.some(sig => sig.declaration && !sig.declaration.getSourceFile().hasNoDefaultLib);
}

function isAnyOrUnknownType(type: ts.Type | undefined): boolean {
  if (!type) return false;
  if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
    return true;
  }
  if (type.isUnion()) {
    return type.types.some((part) => (part.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0);
  }
  return false;
}

function isDynamicMemberCallable(
  member: MemberExpression | OptionalMemberExpression,
  tsCall: ts.CallExpression | undefined,
  state: TranspileState
): boolean {
  if (member.object.type === 'Super') {
    return false;
  }
  if (!member.computed && !isIdentifier(member.property)) {
    return false;
  }
  if (
    (member as any)['is_getter'] ||
    (member as any)['is_decorator_state'] ||
    (member as any)['is_decorator_layoutState'] ||
    (member as any)['is_observable_field'] ||
    (member as any)['is_decorator_observable']
  ) {
    return false;
  }
  const checker = (state.file as HsFile | undefined)?.typeChecker;
  if (!checker) {
    return false;
  }
  const objectTsNode = (member.object as EmissionNode).tsNode;
  const memberTsNode = (member as EmissionNode).tsNode;
  const calleeTsNode = tsCall?.expression;

  const objectType = objectTsNode ? getCachedType(checker, objectTsNode) : undefined;
  if (isAnyOrUnknownType(objectType)) {
    return true;
  }
  if (tsCall && calleeTsNode === memberTsNode && ts.isCallExpression(tsCall) && checker.getResolvedSignature(tsCall)?.declaration) return false;
  const memberType = memberTsNode ? getCachedType(checker, memberTsNode) : undefined;
  if (isAnyOrUnknownType(memberType)) {
    return true;
  }
  const calleeType = calleeTsNode && calleeTsNode !== memberTsNode ? getCachedType(checker, calleeTsNode) : undefined;
  return isAnyOrUnknownType(calleeType);
}

function emitDynamicMemberCall(
  node: Call,
  memberCallee: MemberExpression | OptionalMemberExpression,
  callExpressionTsNode: ts.CallExpression | undefined,
  state: TranspileState,
  isOptional: boolean
) {
  const parentPath = state.nodePath.parentPath;
  const isStatementPosition = Boolean(
    parentPath?.isExpressionStatement() ||
    (parentPath?.isUnaryExpression() && parentPath.node.operator === 'void' && parentPath.parentPath?.isExpressionStatement())
  );
  const returnPrefix = isStatementPosition ? '' : 'return ';

  const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];
  if (
    currentExpressionStatement &&
    (parentPath?.isMemberExpression() || parentPath?.isOptionalMemberExpression())
  ) {
    currentExpressionStatement['hasIllegalChain'] = true;
  }

  const hasSpread = node.arguments.some((argument) => argument.type === 'SpreadElement');
  const closureArgs = node.arguments.map((argument) => argument.type === 'SpreadElement'
    ? [`"${TranspilerOpCodes.NextItemNeedsSpread}", `, chunks(argument.argument)]
    : createArgumentSourceNode(argument));
  const argsArrayChunks = (!hasSpread && node.arguments.length === 0)
    ? ['invalid']
    : [
        hasSpread ? 'hs_spread_array([' : '[',
        ...joinSourceNodes(closureArgs, ', '),
        hasSpread ? '])' : ']',
      ];

  const optionalReceiver = memberCallee.type === 'OptionalMemberExpression';
  const optionalCall = Boolean((node as any).optional || callExpressionTsNode?.questionDotToken);
  const useOptional = isOptional || optionalReceiver || optionalCall;

  const deferArguments = node.arguments.some((arg) => !isIdentifier(arg) && !isImmutable(arg));
  const deferKey = memberCallee.computed && optionalReceiver && !isIdentifier(memberCallee.property) && !isImmutable(memberCallee.property);

  if (useOptional && (deferArguments || deferKey)) {
    if (currentExpressionStatement) {
      currentExpressionStatement['hasIllegalChain'] = true;
    }
    const receiver = getTempVariableName();
    const fnTemp = getTempVariableName();
    let memberPath = state.nodePath.get('callee') as NodePath;
    while (memberPath.node !== memberCallee) {
      memberPath = memberPath.get('expression') as NodePath;
    }
    const lazyPaths: NodePath[] = memberCallee.computed
      ? [memberPath.get('property') as NodePath, ...(state.nodePath.get('arguments') as NodePath[])]
      : (state.nodePath.get('arguments') as NodePath[]);
    const captures = getLazyExpressionCaptures(lazyPaths, state);
    const captureParams = captures.length > 0 ? `, ${captures.join(', ')}` : '';
    const directArgChunks = node.arguments.map((arg) => createArgumentSourceNode(arg));

    if (memberCallee.computed) {
      const key = getTempVariableName();
      const directFallback = hasSpread
        ? ['return hs_dynamic_invoke_indexed(', receiver, ', ', key, ', ', ...argsArrayChunks, ', invalid, ', useOptional ? 'true' : 'false', ', ', optionalCall ? 'true' : 'false', ')']
        : [`${returnPrefix}${receiver}[${key}](`, ...joinSourceNodes(directArgChunks, ', '), ')'];
      return createSourceNode(node, [
        `(function(${receiver}${captureParams})`, state.newline, HsIndent,
        `if ${receiver} = invalid then return invalid`, state.newline,
        `${key} = `, ...chunks(memberCallee.property), state.newline,
        `if (type(${receiver}) = "roAssociativeArray" and hs_isString(${key})) or (type(${receiver}) = "roArray" and hs_isInteger(${key}))`, state.newline, HsIndent,
        `${fnTemp} = ${receiver}[${key}]`, state.newline,
        `if type(${fnTemp}) = "roAssociativeArray" and ${fnTemp}.__hsClosure = true`, state.newline, HsIndent,
        `return hs_closure_call(${fnTemp}, invalid, `, ...argsArrayChunks, ')', state.newline, HsOutdent,
        'end if', state.newline,
        ...(optionalCall ? [`if ${fnTemp} = invalid then return invalid`, state.newline] : []),
        HsOutdent, 'end if', state.newline,
        ...directFallback, state.newline,
        HsOutdent, 'end function)(', ...chunks(memberCallee.object), captureParams, ')'
      ]);
    }

    const propName = (memberCallee.property as Identifier).name;
    const memberAccess = propName.startsWith('$') ? `["${propName}"]` : `.${propName}`;
    const directFallback = hasSpread
      ? ['return hs_callable_invoke(', receiver, `, "${propName}", `, ...argsArrayChunks, ')']
      : [`${returnPrefix}${receiver}${memberAccess}(`, ...joinSourceNodes(directArgChunks, ', '), ')'];
    return createSourceNode(node, [
      `(function(${receiver}${captureParams})`, state.newline, HsIndent,
      `if ${receiver} = invalid then return invalid`, state.newline,
      `if type(${receiver}) = "roAssociativeArray"`, state.newline, HsIndent,
      `${fnTemp} = ${receiver}["${propName}"]`, state.newline,
      `if type(${fnTemp}) = "roAssociativeArray" and ${fnTemp}.__hsClosure = true`, state.newline, HsIndent,
      `return hs_closure_call(${fnTemp}, invalid, `, ...argsArrayChunks, ')', state.newline, HsOutdent,
      'end if', state.newline,
      ...(optionalCall ? [`if ${fnTemp} = invalid then return invalid`, state.newline] : []),
      HsOutdent, 'end if', state.newline,
      ...directFallback, state.newline,
      HsOutdent, 'end function)(', ...chunks(memberCallee.object), captureParams, ')'
    ]);
  }

  const hasZeroArgs = !hasSpread && node.arguments.length === 0;
  const forwarded = Array.from({ length: node.arguments.length }, (_, i) => `__hs_a[${i}]`).join(', ');
  if (memberCallee.computed) {
    const fallbackChunks = hasSpread
      ? ['invalid']
      : [
          hasZeroArgs ? 'function(__hs_r, __hs_k)' : 'function(__hs_r, __hs_k, __hs_a)', state.newline, HsIndent,
          `${returnPrefix}__hs_r[__hs_k](${forwarded})`, state.newline,
          HsOutdent, 'end function',
        ];
    return createSourceNode(node, [
      'hs_dynamic_invoke_indexed(',
      ...chunks(memberCallee.object),
      ', ',
      ...chunks(memberCallee.property),
      ', ',
      ...argsArrayChunks,
      ', ',
      ...fallbackChunks,
      ...(useOptional ? [`, true, ${optionalCall ? 'true' : 'false'}`] : []),
      ')',
    ]);
  }

  const propName = (memberCallee.property as Identifier).name;
  const memberAccess = propName.startsWith('$') ? `["${propName}"]` : `.${propName}`;
  const fallbackChunks = hasSpread
    ? ['invalid']
    : [
        hasZeroArgs ? 'function(__hs_r)' : 'function(__hs_r, __hs_a)', state.newline, HsIndent,
        `${returnPrefix}__hs_r${memberAccess}(${forwarded})`, state.newline,
        HsOutdent, 'end function',
      ];
  return createSourceNode(node, [
    useOptional ? 'hs_dynamic_invoke_optional(' : 'hs_dynamic_invoke(',
    ...chunks(memberCallee.object),
    `, "${propName}", `,
    ...argsArrayChunks,
    ', ',
    ...fallbackChunks,
    ...(useOptional && optionalCall ? [', true'] : []),
    ')',
  ]);
}

/**
 * True when a flagged closure-call's callee is a function-typed PROPERTY
 * declared on an interface or type literal (PropertySignature). Such members
 * can be satisfied structurally by a class METHOD, whose runtime value is a
 * plain BrightScript function rather than a closure object — so the call must
 * use hs_callable_invoke dual dispatch. Class-declared fields
 * (PropertyDeclaration) always hold closure objects and keep the direct
 * `.call` emission.
 */
function isInterfaceFunctionPropertyCallee(tsNode: ts.Node | undefined, state: TranspileState): boolean {
  try {
    const typeChecker = (state.file as HsFile | undefined)?.typeChecker;
    if (!tsNode || !typeChecker) {
      return false;
    }
    let expr: ts.Expression | undefined = ts.isCallExpression(tsNode) ? tsNode.expression : (tsNode as ts.Expression);
    while (expr && (ts.isNonNullExpression(expr) || ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr) || ts.isSatisfiesExpression(expr))) {
      expr = expr.expression;
    }
    if (!expr) {
      return false;
    }
    const symbol = ts.isPropertyAccessExpression(expr)
      ? getCachedTypeSymbol(typeChecker, expr.name)
      : ts.isElementAccessExpression(expr) && ts.isStringLiteral(expr.argumentExpression)
        ? typeChecker.getPropertyOfType(getCachedType(typeChecker, expr.expression), expr.argumentExpression.text)
        : undefined;
    const declarations = symbol?.declarations ?? [];
    return declarations.length > 0 && declarations.some(d => ts.isPropertySignature(d));
  } catch {
    return false;
  }
}
