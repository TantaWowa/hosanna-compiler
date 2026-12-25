import { Op } from '../ir/instructions.js';
import { isNewExpression, type Identifier, type NodePath } from '../ir/index.js';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { EmissionNode } from '../interfaces';
import { ClosureInfoFlag } from '../typescript/TSProgram';
import {
  emitToken,
  createSourceNode,
  isBrsProblematicIdentifierInCallChain,
  isPartOfMemberExpression,
  isRootOfMemberExpression,
  isPartOfObjectLiteral,
  getIdentifierBrsCode,
  isRootOfComputedExpression,
  isObjectOfMemberOrOptionalMemberExpression,
  isIdentifierInTypePosition,
  renderFunctionObjectParameterReference,
} from './EmitUtils';
import { getFlagValueForName } from './ConditionalCompilation';
import { TranspileState } from './TranspileState';
import { MAX_ROKU_SAFE_INT } from '../utils';
import { getCachedType, getObjectExpressionPropertyType, isAsyncFunctionPointerType } from '../TypeUtils';
import { checkAsyncArrowCapture, isAsyncAwaitEnabled, maybeRewriteAsyncHoistedIdentifier } from './AsyncFunction-utils';
import { getEffectiveFunctionScope, lookupInlineArrayCallbackRename } from './InlineArrayCallbackLowering';
import {
  getBindingOwnerFunctionScope,
  getLiveClosureBinding,
  isLiveBindingAccessPosition,
} from './LiveClosureBindings';
import { getEmittedLocalName } from './LocalIdentifierBindings';
import type { HsSourceNode } from './HsSourceNode';

type IdentifierNode = Identifier & EmissionNode;

const classTypeMap = {
  Array: 'hs_Array',
  Set: 'hs_Set',
  Map: 'hs_Map',
  WeakMap: 'hs_Map',
  RegExp: 'hs_Regex',
  Error: 'hs_Error',
};

export function handleIdentifier(node: IdentifierNode, state: TranspileState) {
  const path = state.nodePath as NodePath<Identifier>;

  const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];
  if (node.name === 'bind' && node.tsNode?.[ClosureInfoFlag.IsSpecialBindCall]) {
    const isArrow = Boolean(node.tsNode?.[ClosureInfoFlag.IsArrowFunction]);
    const bindReceiver =
      path.parent.type === 'MemberExpression' || path.parent.type === 'OptionalMemberExpression'
        ? path.parent.object
        : undefined;
    const rebind = !isArrow && bindReceiver?.['isFreshClosureAllocation'];
    return createSourceNode(node, [rebind ? 'rebind' : 'bind']);
  }

  if (currentExpressionStatement && isBrsProblematicIdentifierInCallChain(path)) {
    currentExpressionStatement['hasIllegalChain'] = true;
  }

  const name = node.name;
  const parent = path.parent;
  switch (name) {
    case 'undefined':
      return emitToken(node, Op.Invalid);
    case 'Infinity':
      addTranspileDiagnostic(DiagnosticMessages.infinityNotSupported(), state);
      return createSourceNode(node, [String(MAX_ROKU_SAFE_INT)]);
    case 'NaN':
      addTranspileDiagnostic(DiagnosticMessages.nanKeywordNotSupported(), state);
      return;
    case 'hs_resolveAsyncFunctionPointer':
      if (isAsyncAwaitEnabled(state) && !isIdentifierInTypePosition(path) && path.isReferencedIdentifier()) {
        return createSourceNode(node, ['hs_async_resolveFunctionPointer']);
      }
      break;
    case 'Date':
    case 'Promise':
      if (isIdentifierInTypePosition(path)) return;
      if (isNewExpression(parent)) {
        const message =
          name === 'Date'
            ? DiagnosticMessages.dateConvertedToHsDate('new Date()')
            : DiagnosticMessages.promiseConvertedToHsPromise('new Promise()');
        addTranspileDiagnostic(message, state);
        return createSourceNode(node, ['hs_getClassByName("Hs' + name + '")']);
      }
      if (!isObjectOfMemberOrOptionalMemberExpression(path)) {
        addTranspileDiagnostic(
          name === 'Date' ? DiagnosticMessages.dateNotSupported() : DiagnosticMessages.promiseNotSupported(),
          state
        );
      }
      return;
    case 'Buffer':
      addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state);
      return;
    case 'crypto':
    case 'Crypto':
      addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(), state);
      return;
    case 'RegExp':
    case 'Error':
    case 'Number':
    case 'Boolean':
    case 'String':
      if (name === 'Number' && node.binding) break;
      if (parent.type !== 'BinaryExpression' || parent.operator !== 'instanceof') {
        return createSourceNode(node, [name === 'RegExp' ? 'hs_Regex' : 'hs_' + name]);
      }
      break;
    default:
      if (name.startsWith('__')) {
        const flag = getFlagValueForName(name, state.config);
        if (flag.isFlag && isFlagReferencePosition(node, path)) {
          if (typeof flag.value !== 'boolean')
            addTranspileDiagnostic(DiagnosticMessages.buildFlagHasNoValue(name), state);
          return createSourceNode(node, [flag.value === true ? 'true' : 'false']);
        }
      }
  }

  if (node.role === 'member' && !node.isHSImport && !node.hsImportItem) {
    return createSourceNode(node, state.functionManager.getIdentifierFunctionPointerSafeChunks(node, state, node.name));
  }
  if (
    node.role === 'key' &&
    (path.parent.type === 'ObjectProperty' ||
      path.parent.type === 'ClassMethod' ||
      path.parent.type === 'ClassProperty')
  ) {
    return createSourceNode(node, node.name);
  }
  if (
    node.role === 'type' ||
    path.parent.type === 'ImportSpecifier' ||
    path.parent.type === 'ImportDefaultSpecifier' ||
    path.parent.type === 'ImportNamespaceSpecifier'
  )
    return;

  const override = resolveScopedIdentifier(node, state);
  if (override) return override;

  if (
    node.hsImportItem ||
    (parent.type === 'ObjectProperty' && parent.value === node) ||
    (parent.type === 'VariableDeclarator' && parent.init === node)
  ) {
    if (isAsyncPointerReference(node, state)) {
      const item = node.hsImportItem;
      if (!item) {
        addTranspileDiagnostic(DiagnosticMessages.asyncFunctionPointerMustBeExported(), state);
        return;
      }
      const alias = item.alias || item.name;
      node['isAsyncFunctionPointerAssignment'] = true;
      node['resolvedAsyncPointerName'] = item.moduleName + '.' + alias;
      return createSourceNode(node, ['__hs_m_' + item.moduleName + '().__hs_getFunctionPointer("' + alias + '")']);
    }
  }

  const code = getIdentifierBrsCode(node, state);
  const result = state.functionManager.getIdentifierFunctionPointerSafeChunks(node, state, code);
  if (code && typeof code !== 'string' && result === code) return code;
  return createSourceNode(node, result);
}

function isAsyncPointerReference(node: IdentifierNode, state: TranspileState): boolean {
  const source = node.tsNode;
  if (!source || state.file.tsSourceFile?.isDeclarationFile) return false;
  const parent = state.nodePath.parent;
  if (parent.type.startsWith('TS') && parent.type !== 'TSAsExpression' && parent.type !== 'TSSatisfiesExpression')
    return false;
  if (node.extra?.isAsyncFunctionPointerCast && node.hsImportItem) return true;
  const checker = state.file.typeChecker;
  if (parent.type === 'ObjectProperty' && parent.value === node) {
    const key = parent.key.type === 'Identifier' ? parent.key.name : parent.key['value'];
    const object = parent.tsNode?.parent;
    if (key && object && isAsyncFunctionPointerType(getObjectExpressionPropertyType(object, key, state), checker))
      return true;
  } else if (parent.type === 'VariableDeclarator' && parent.init === node) {
    const declared = parent.id.tsNode;
    if (declared && isAsyncFunctionPointerType(getCachedType(checker, declared), checker)) return true;
  }
  return (
    !!node.hsImportItem &&
    !(parent.type === 'MemberExpression' && parent.property === node) &&
    isAsyncFunctionPointerType(getCachedType(checker, source), checker)
  );
}

function resolveScopedIdentifier(node: IdentifierNode, state: TranspileState): HsSourceNode | undefined {
  const varName = node.name;
  const path = state.nodePath;
  if (state.inlineArrayCallbackStack.length) {
    const renamed = lookupInlineArrayCallbackRename(node, path, state);
    if (renamed !== undefined) return createSourceNode(node, renamed);
  }
  if (state.currentAsyncFunction) {
    const rewrite = maybeRewriteAsyncHoistedIdentifier(node, state);
    if (rewrite) return rewrite;
  }

  const functionScope = getEffectiveFunctionScope(path, state);
  const currentFunctionNode = functionScope?.block;
  const parentNode = path.parent;
  const isFunctionObject = currentFunctionNode?.['isFunctionObject'];
  const isInsideObjectLiteralValue = parentNode.type === 'ObjectProperty' && parentNode.value === node;
  const binding = node.binding;
  const liveBinding = !node.isHSImport ? getLiveClosureBinding(binding, state) : undefined;
  if (!liveBinding && !state.functionExpression && !isFunctionObject && !isNewExpression(parentNode)) return;
  if (liveBinding) {
    if (isLiveBindingAccessPosition(node, path)) {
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

  if (isFunctionObject) {
    const indices = currentFunctionNode['paramIndexMap'];
    if (
      indices &&
      Object.prototype.hasOwnProperty.call(indices, varName) &&
      (!isPartOfMemberExpression(node.tsNode) ||
        isRootOfMemberExpression(node.tsNode) ||
        isRootOfComputedExpression(node.tsNode)) &&
      (isInsideObjectLiteralValue || !isPartOfObjectLiteral(node.tsNode))
    ) {
      node['_originalIdentifierName'] = varName;
      return createSourceNode(node, renderFunctionObjectParameterReference(indices[varName]));
    }
  }

  if (
    state.functionExpression &&
    !node.isHSImport &&
    !(path.parent.type === 'FunctionDeclaration' && path.parent.id === node) &&
    !isIdentifierInTypePosition(path) &&
    binding &&
    binding.scope !== functionScope &&
    binding.scope !== path.scope &&
    !(currentFunctionNode?.type === 'ArrowFunctionExpression' && binding.scope.block === currentFunctionNode.body) &&
    (!isPartOfMemberExpression(node.tsNode) ||
      isRootOfMemberExpression(node.tsNode) ||
      isRootOfComputedExpression(node.tsNode) ||
      (path.parent.type === 'MemberExpression' && path.parent.computed && path.parent.property === node)) &&
    (isInsideObjectLiteralValue || !isPartOfObjectLiteral(node.tsNode))
  ) {
    const functionBinding = functionScope.getBinding(varName);
    if (functionBinding && functionBinding.kind !== 'module') {
      if (functionBinding.kind !== 'param') {
        const origin = functionBinding.path;
        const declarator =
          origin.node.type === 'VariableDeclarator'
            ? origin.node
            : origin.findParent(p => p.isVariableDeclarator())?.node;
        if (
          declarator?.type === 'VariableDeclarator' &&
          declarator.id.type === 'Identifier' &&
          declarator.id.name === varName &&
          declarator.init
        ) {
          const initNode = declarator.init;
          let p: typeof state.functionExpression | null = state.functionExpression;
          while (p) {
            if (p.node === initNode) {
              const reported = (state.functionExpression.node['_closureCapturesBeforeAssignmentReported'] ??=
                new Set<string>());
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

      state.functionManager.addClosureVarToFunction(state.functionExpression, node, state);

      const scopeKey = getEmittedLocalName(binding, state) || varName;
      node['isScopeGetter'] = true;
      node['_originalIdentifierName'] = node.name;
      node['scopeGetter_chunks'] = createSourceNode(node, `__hsScope.vars["${scopeKey}"]`);
      return createSourceNode(node, `__hsScope.vars["${scopeKey}"]`);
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
}

function isFlagReferencePosition(node: Identifier, path: NodePath): boolean {
  if (isIdentifierInTypePosition(path)) {
    return false;
  }
  const parent = path.parent;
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
      return (!('id' in parent) || parent.id !== node) && !parent.params.includes(node);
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
