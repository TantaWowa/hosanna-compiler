import { Identifier, isNewExpression } from '@babel/types';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { HSBabelNode } from '../interfaces';
import { ClosureInfoFlag } from '../typescript/TSProgram';
import { createSourceNode, isBrsProblematicIdentifierInCallChain, isPartOfMemberExpression, isRootOfMemberExpression, isPartOfObjectLiteral, getIdentifierBrsCode, isRootOfComputedExpression, isObjectOfMemberOrOptionalMemberExpression, isIdentifierInTypePosition, renderFunctionObjectParameterReference } from './BabelUtils';
import { getFlagValueForName } from './ConditionalCompilation';
import { TranspileState } from './TranspileState';
import { MAX_ROKU_SAFE_INT } from '../utils';
import { getCachedType, getObjectExpressionPropertyType, isAsyncFunctionPointerType } from '../TypeUtils';
import { checkAsyncArrowCapture, isAsyncAwaitEnabled, maybeRewriteAsyncHoistedIdentifier } from './AsyncFunction-utils';
import { getEffectiveFunctionScope, lookupInlineArrayCallbackRename } from './InlineArrayCallbackLowering';
import { getBindingOwnerFunctionScope, getLiveClosureBinding, isLiveBindingAccessPosition } from './LiveClosureBindings';
import { getEmittedLocalName } from './LocalIdentifierBindings';
import * as ts from 'typescript';

const classTypeMap = {
  Array: 'hs_Array',
  Set: 'hs_Set',
  Map: 'hs_Map',
  WeakMap: 'hs_Map',
  RegExp: 'hs_Regex',
  Error: 'hs_Error'
};

export function handleIdentifier(node: Identifier, state: TranspileState) {
  const varName = node.name;
  const path = state.nodePath;

  const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];
  if ((node as any).tsNode?.[ClosureInfoFlag.IsSpecialBindCall] && node.name === 'bind') {
    const isArrow = Boolean((node as any).tsNode?.[ClosureInfoFlag.IsArrowFunction]);
    const bindReceiver = (path.parentPath?.isMemberExpression() || path.parentPath?.isOptionalMemberExpression())
      ? path.parentPath.node.object
      : undefined;
    // Only mutate in-place via rebind on a brand-new, unaliased closure allocation
    // (such as `this.method.bind(this)`). Stored closures (such as `@onNotification`
    // handlers bound in `toggleNotificationSubscription`) must use non-mutating `bind`.
    if (!isArrow && (bindReceiver as any)?.isFreshClosureAllocation) {
      return createSourceNode(node, ['rebind']);
    }

    return createSourceNode(node, ['bind']);
  }

  if (currentExpressionStatement) {
    // Check if this identifier represents an illegal chain element
    if (isBrsProblematicIdentifierInCallChain(state.nodePath as any)) {
      currentExpressionStatement['hasIllegalChain'] = true;
    }
  }

  if (node.name === 'undefined') {
    return createSourceNode(node, ['invalid']);
  }


  if (node.name === 'Infinity') {
    addTranspileDiagnostic(DiagnosticMessages.infinityNotSupported(), state);
    return createSourceNode(node, [`${MAX_ROKU_SAFE_INT}`]);
  }

  if (node.name === 'NaN') {
    addTranspileDiagnostic(DiagnosticMessages.nanKeywordNotSupported(), state);
    return undefined;
  }

  const name = node.name;

  // The async-aware pointer resolver invokes module functions through their
  // module AA so lowered wrappers receive the correct `m`. Keep the legacy
  // resolver untouched for flag-off builds.
  if (name === 'hs_resolveAsyncFunctionPointer'
    && isAsyncAwaitEnabled(state)
    && !isIdentifierInTypePosition(path as any)
    && path.isReferencedIdentifier()) {
    return createSourceNode(node, ['hs_async_resolveFunctionPointer']);
  }

  // Build flags (__FLAG__): if-tests composed purely of flags are statically
  // eliminated by conditional compilation, but a flag identifier in any other
  // position (ternary test, call argument, mixed or unresolvable if-test)
  // would leak into BrightScript as an undefined variable. Substitute the
  // literal value when known; error when no value is available.
  const flagInfo = getFlagValueForName(name, state.config);
  if (flagInfo.isFlag && isFlagReferencePosition(node, path)) {
    if (typeof flagInfo.value === 'boolean') {
      return createSourceNode(node, [flagInfo.value ? 'true' : 'false']);
    }
    addTranspileDiagnostic(DiagnosticMessages.buildFlagHasNoValue(name), state);
    return createSourceNode(node, ['false']);
  }

  if (name === 'Date') {
    if (isIdentifierInTypePosition(path as any)) {
      return undefined; // Type position (e.g. x: Date): no runtime code, skip
    }
    if (isNewExpression(path.parent)) {
      // Convert new Date() to use HsDate via reflection
      addTranspileDiagnostic(DiagnosticMessages.dateConvertedToHsDate('new Date()'), state);
      return createSourceNode(node, ['hs_getClassByName("HsDate")']);
    }
    // If Date is the object of a MemberExpression or OptionalMemberExpression (e.g. Date.now(), (Date).now(), Date?.now()),
    // let the member expression handler deal with it - don't emit error here
    if (isObjectOfMemberOrOptionalMemberExpression(path as any)) {
      return undefined;
    }
    // For other contexts (like typeof Date), emit the original error
    addTranspileDiagnostic(DiagnosticMessages.dateNotSupported(), state);
    return undefined;
  }
  if (name === 'Promise') {
    if (isIdentifierInTypePosition(path as any)) {
      return undefined; // Type position (e.g. Promise<void>, Promise<void>[]): no runtime code, skip
    }
    if (isNewExpression(path.parent)) {
      addTranspileDiagnostic(DiagnosticMessages.promiseConvertedToHsPromise('new Promise()'), state);
      return createSourceNode(node, ['hs_getClassByName("HsPromise")']);
    }
    // If Promise is the object of a MemberExpression or OptionalMemberExpression (e.g. Promise.resolve(), (Promise).resolve(), Promise?.resolve()),
    // let CallExpression handler deal with it
    if (isObjectOfMemberOrOptionalMemberExpression(path as any)) {
      return undefined;
    }
    addTranspileDiagnostic(DiagnosticMessages.promiseNotSupported(), state);
    return undefined;
  }
  if (name === 'Buffer') {
    addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state);
    return undefined;
  }
  if (name === 'crypto' || name === 'Crypto') {
    addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(), state);
    return undefined;
  }
  // do NOT do this, if we are part of an instanceof check
  if (!(path.parent.type === 'BinaryExpression' && path.parent.operator === 'instanceof')) {
    if (name === 'RegExp') {
      return createSourceNode(node, ['hs_Regex']);
    } else if (name === 'Error') {
      return createSourceNode(node, ['hs_Error']);
    } else if (name === 'Number') {
      return createSourceNode(node, ['hs_Number']);
    } else if (name === 'Boolean') {
      return createSourceNode(node, ['hs_Boolean']);
    } else if (name === 'String') {
      return createSourceNode(node, ['hs_String']);
    }
  }
  const inlineRenamed = lookupInlineArrayCallbackRename(node, path, state);
  if (inlineRenamed !== undefined) {
    return createSourceNode(node, inlineRenamed);
  }

  // async-lowered functions: hoisted locals/params live on the state AA
  const asyncRewrite = maybeRewriteAsyncHoistedIdentifier(node as any, state);
  if (asyncRewrite) {
    return asyncRewrite;
  }

  // Access the correct scope context
  let scope = path.context?.scope;

  // Traverse up the scope chain to find the enclosing real function scope
  while (scope && (!scope.block?.type.includes('Function') || (scope.block as any)?.['_hsInlineArrayCallback'])) {
    scope = scope.parent;
  }

  const currentFunctionNode = scope?.block;

  const parentNode = path.parent as any;

  // Check if the function was marked as a function object
  const isFunctionObject = currentFunctionNode?.['isFunctionObject'];
  // ✅ Detect usage inside object literals
  const isInsideObjectLiteralValue = parentNode.type === "ObjectProperty" &&
    parentNode.value === node;
  const isNonComputedObjectPropertyKey = parentNode.type === 'ObjectProperty' &&
    parentNode.key === node &&
    parentNode.value !== node &&
    !parentNode.computed;
  if (isNonComputedObjectPropertyKey) {
    return createSourceNode(node, node.name);
  }
  // const isInsideObjectLiteralValue = ts.isPropertyAssignment(parentNode) && (parentNode as any).name !== node; // Ensure we're in the value, not the key

  const binding = path.scope.getBinding(varName);
  const functionScope = getEffectiveFunctionScope(path, state); // scope of current function
  const liveBinding = !node['isHSImport'] ? getLiveClosureBinding(binding, state) : undefined;
  if (liveBinding) {
    if (isLiveBindingAccessPosition(node, path as any)) {
      const bindingFnScope = getBindingOwnerFunctionScope(binding!);
      if (state.functionExpression && bindingFnScope && functionScope && bindingFnScope !== functionScope) {
        checkAsyncArrowCapture(binding!, state);
        state.functionManager.addClosureVarToFunction(state.functionExpression, node, state);
        const scopeKey = getEmittedLocalName(binding, state) || varName;
        const cellTarget = `__hsScope.vars["${scopeKey}"]`;
        node['isScopeGetter'] = true;
        node['_originalIdentifierName'] = node.name;
        node['isLiveClosureBinding'] = true;
        node['isLiveClosureBindingRoLong'] = liveBinding.isRoLongInteger;
        node['liveCellTarget'] = cellTarget;
        node['scopeGetter_chunks'] = createSourceNode(node, `${cellTarget}.v`);
        return createSourceNode(node, `${cellTarget}.v`);
      }
      node['_originalIdentifierName'] = node.name;
      node['isLiveClosureBinding'] = true;
      node['isLiveClosureBindingRoLong'] = liveBinding.isRoLongInteger;
      node['liveCellTarget'] = liveBinding.localName;
      return createSourceNode(node, `${liveBinding.localName}.v`);
    }
    if (parentNode.type === 'VariableDeclarator' && parentNode.id === node) {
      return createSourceNode(node, liveBinding.localName);
    }
  }

  // Check for function object or closure variable
  if (isFunctionObject) {
    // if (isFunctionObject || node['isVariadic']) {
    // Check if the identifier is a parameter
    const paramIndexMap = currentFunctionNode['paramIndexMap'];
    if (paramIndexMap && Object.prototype.hasOwnProperty.call(paramIndexMap, varName)) {
      //need to be sure we are not part of member expression and none-root
      //BUT - need to do this without crashing!
      if ((!isPartOfMemberExpression((node as any).tsNode) || isRootOfMemberExpression((node as any).tsNode) || isRootOfComputedExpression((node as any).tsNode)) &&
        (isInsideObjectLiteralValue || !isPartOfObjectLiteral((node as any).tsNode))) {
        const paramIndex = paramIndexMap[varName];
        // Replace parameter with `arguments[index]`
        node['_originalIdentifierName'] = node.name;
        // if (isEqualsTrue) {
        // return createSourceNode(node, [`(true = arguments[${paramIndex}])`]);
        // } else {
        return createSourceNode(node, renderFunctionObjectParameterReference(paramIndex));
        // }
      }
    }
  }

  if (
    state.functionExpression &&
    !node['isHSImport'] &&
    !(path.parent.type === 'FunctionDeclaration' && path.parent.id === node) &&
    !isIdentifierInTypePosition(path as any) && // skip type annotations (e.g. import type { Foo })
    binding &&
    binding.scope !== functionScope && // variable declared outside this function
    binding.scope !== path.scope &&    // and not declared in current scope (bl
    (!isPartOfMemberExpression((node as any).tsNode)
      || isRootOfMemberExpression((node as any).tsNode)
      || isRootOfComputedExpression((node as any).tsNode)
      || (
        path.parent.type === 'MemberExpression' &&
        path.parent.computed &&
        path.parent.property === node
      )
    ) &&
    (isInsideObjectLiteralValue || !isPartOfObjectLiteral((node as any).tsNode)) // ✅ Allow inside object values
  ) {
    const functionBinding = functionScope.getBinding(varName);
    if (functionBinding && functionBinding.kind !== 'module') {

      // ClosureCapturesVariableBeforeAssignment: closure captures var assigned from expression containing it.
      // Skip parameters - they're assigned at call time, not from an expression containing the closure.
      if (functionBinding.kind !== 'param') {
        const declaratorPath =
          (functionBinding.path.node as any).type === 'VariableDeclarator'
            ? functionBinding.path
            : functionBinding.path.findParent((p: any) => p.isVariableDeclarator?.());
        const declarator = declaratorPath?.node;
        // Must be the declarator that declares our variable (not an ancestor decl like const tiles = map(...))
        const declaresOurVar = declarator?.type === 'VariableDeclarator' &&
          declarator.id?.type === 'Identifier' &&
          (declarator.id as any).name === varName;
        if (declaresOurVar && declarator.init) {
          const initNode = declarator.init;
          let p: typeof state.functionExpression | null = state.functionExpression;
          while (p) {
            if (p.node === initNode) {
              const reported = (state.functionExpression!.node as any)['_closureCapturesBeforeAssignmentReported'] ??= new Set<string>();
              if (!reported.has(varName)) {
                reported.add(varName);
                addTranspileDiagnostic(DiagnosticMessages.closureCapturesVariableBeforeAssignment(), state);
              }
              break;
            }
            p = p.parentPath;
          }
        }
      }

      checkAsyncArrowCapture(binding, state);

      // Lazily mark the function as a closure and track the variable
      state.functionManager.addClosureVarToFunction(state.functionExpression, node, state);

      // Direct AA lookup on slim scope.vars avoids per-instance scope method keys,
      // eliminates function-call overhead, and stays valid as a BrightScript statement/lvalue root.
      const scopeKey = getEmittedLocalName(binding, state) || varName;
      node['isScopeGetter'] = true;
      node['_originalIdentifierName'] = node.name;
      node['scopeGetter_chunks'] = createSourceNode(node, `__hsScope.vars["${scopeKey}"]`);
      return createSourceNode(node, `__hsScope.vars["${scopeKey}"]`);
    } else {
      // console.info('skipping closure variable', varName, 'type', binding?.kind, 'code', (node as any)?.tsNode?.parent?.parent?.getText());

    }
  }

  if (isNewExpression(path.parent)) {
    const replacement = classTypeMap[node.name];
    if (replacement) {
      if (node.name === 'WeakMap') {
        addTranspileDiagnostic(DiagnosticMessages.weakMapConvertedToHsMap('new WeakMap()'), state);
      }
      return createSourceNode(node, [replacement]);
    }
  }

  // Fallback to regular handling
  const babelNode = node as HSBabelNode & Identifier;

  // AsyncFunctionPointer: if the contextual/declared type resolves to this alias, render a string pointer
  try {
    const tsNode = (node as any).tsNode as ts.Node | undefined;
    if (tsNode) {
      // Guard: never run AsyncFunctionPointer logic for declaration files (.d.ts)
      const sourceFile = tsNode.getSourceFile?.();
      const parentType = (path.parent as any)?.type;
      // Cast/satisfies wrappers are NOT type positions, so we should process their expression identifiers.
      const isTsTypePosition = typeof parentType === 'string'
        && parentType.startsWith('TS')
        && parentType !== 'TSAsExpression'
        && parentType !== 'TSSatisfiesExpression';
      if (!sourceFile?.isDeclarationFile && !isTsTypePosition) {
        const parent = path.parent as any;

        // Check if this identifier was explicitly cast to AsyncFunctionPointer (e.g., `func as AsyncFunctionPointer`)
        if ((node as any).extra?.isAsyncFunctionPointerCast && (node as any).hsImportItem) {
          const mod = (node as any).hsImportItem.moduleName;
          const aliasOrName = (node as any).hsImportItem.alias || (node as any).hsImportItem.name;
          (node as any).isAsyncFunctionPointerAssignment = true;
          (node as any).resolvedAsyncPointerName = `${mod}.${aliasOrName}`;
          return createSourceNode(node, [`__hs_m_${mod}().__hs_getFunctionPointer("${aliasOrName}")`]);
        }

        // First check contextual type when used in an object literal value
        if (parent?.type === 'ObjectProperty' && parent.value === node) {
          const keyName = (parent.key as any)?.name || (parent.key as any)?.value; // Identifier or StringLiteral
          const objectExpressionTsNode = (parent as any)?.tsNode?.parent as ts.Node | undefined;
          if (keyName && objectExpressionTsNode) {
            const propType = getObjectExpressionPropertyType(objectExpressionTsNode, keyName, state);
            if (isAsyncFunctionPointerType(propType, state.file.typeChecker)) {
              // Validate that it's an exported function
              if (!(node as any).hsImportItem) {
                addTranspileDiagnostic(DiagnosticMessages.asyncFunctionPointerMustBeExported(), state);
                return undefined;
              }
              const mod = (node as any).hsImportItem.moduleName;
              const aliasOrName = (node as any).hsImportItem.alias || (node as any).hsImportItem.name;
              // annotate for downstream emitters (object/assignment) to treat as non-import pointer literal
              (node as any).isAsyncFunctionPointerAssignment = true;
              (node as any).resolvedAsyncPointerName = `${mod}.${aliasOrName}`;
              // Ensure module is instantiated: __hs_m_<mod>().__hs_getFunctionPointer("name")
              return createSourceNode(node, [`__hs_m_${mod}().__hs_getFunctionPointer("${aliasOrName}")`]);
            }
          }
        }
        // Next, check contextual type for variable declarator initializer: const fp: AsyncFunctionPointer = sum1;
        if (parent?.type === 'VariableDeclarator' && parent.init === node) {
          const declIdTsNode = (parent.id as any)?.tsNode as ts.Node | undefined;
          const declaredType = declIdTsNode && getCachedType(state.file.typeChecker, declIdTsNode);
          if (isAsyncFunctionPointerType(declaredType, state.file.typeChecker)) {
            if (!(node as any).hsImportItem) {
              // Inline/anonymous would not be an Identifier; non-import identifiers here are locals; do not diagnose
              // Only exported function identifiers (imports/own exports) are valid sources
              addTranspileDiagnostic(DiagnosticMessages.asyncFunctionPointerMustBeExported(), state);
              return undefined;
            }
            const mod = (node as any).hsImportItem.moduleName;
            const aliasOrName = (node as any).hsImportItem.alias || (node as any).hsImportItem.name;
            (node as any).isAsyncFunctionPointerAssignment = true;
            (node as any).resolvedAsyncPointerName = `${mod}.${aliasOrName}`;
            return createSourceNode(node, [`__hs_m_${mod}().__hs_getFunctionPointer("${aliasOrName}")`]);
          }
        }
        // Fallback to the identifier's own type
        // Guard: do not apply to member expression property identifiers (e.g., p.func)
        const isMemberProperty = (path.parent?.type === 'MemberExpression') && ((path.parent as any).property === node);
        if (!isMemberProperty) {
          const type = getCachedType(state.file.typeChecker, tsNode);
          if (isAsyncFunctionPointerType(type, state.file.typeChecker) && (node as any).hsImportItem) {
            const mod = (node as any).hsImportItem.moduleName;
            const aliasOrName = (node as any).hsImportItem.alias || (node as any).hsImportItem.name;
            (node as any).isAsyncFunctionPointerAssignment = true;
            (node as any).resolvedAsyncPointerName = `${mod}.${aliasOrName}`;
            return createSourceNode(node, [`__hs_m_${mod}().__hs_getFunctionPointer("${aliasOrName}")`]);
          }
        }
      }
    }
  } catch { /* ignore type analysis errors */ }

  const brsCode: any = getIdentifierBrsCode(babelNode, state);
  // if (isEqualsTrue) {
  // brsCode = ['(true = ', brsCode, ')'];
  // }
  // return createSourceNode(node, brsCode);
  return createSourceNode(node, state.functionManager.getIdentifierFunctionPointerSafeChunks(babelNode, state, brsCode));
}

// True when a __FLAG__ identifier is a value reference (substitutable), as
// opposed to a non-computed member/object key, a binding, or a type position.
function isFlagReferencePosition(node: Identifier, path: any): boolean {
  if (isIdentifierInTypePosition(path)) {
    return false;
  }
  const parent = path.parent as any;
  if (!parent) {
    return true;
  }
  switch (parent.type) {
    case 'MemberExpression':
    case 'OptionalMemberExpression':
      return parent.object === node || parent.computed === true;
    case 'ObjectProperty':
    case 'ObjectMethod':
    case 'ClassProperty':
    case 'ClassMethod':
      return parent.key !== node || parent.computed === true;
    case 'VariableDeclarator':
      return parent.id !== node;
    case 'AssignmentExpression':
      return parent.left !== node;
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      return parent.id !== node && !(parent.params || []).includes(node);
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ExportSpecifier':
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
      return false;
    default:
      return true;
  }
}
