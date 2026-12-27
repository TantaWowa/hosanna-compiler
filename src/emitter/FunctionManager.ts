import {
  VISITOR_KEYS, isArrowFunctionExpression, isArrowParameterDefault, isBlockStatement, isCallExpression, isClassMethod, isIdentifier,
  isMemberExpression, isOptionalCallExpression, isOptionalMemberExpression, isRestElement, isThisExpression,
  type ArrowFunctionExpression, type FunctionDeclaration, type FunctionExpression, type Identifier,
  type MemberExpression, type NodePath, type OptionalMemberExpression,
} from '../ir/index.js';
import { TranspileState } from './TranspileState.js';
import { createSourceNode, chunks, HsIndent, HsOutdent, joinSourceNodes, isTemporaryFunction, getInvokedFunctionNode, getSourceNodeAtEndOfBlockStatement, getRootOfMemberExpression, renderFunctionObjectParameterReference } from './EmitUtils.js';
import { HsSourceNode } from './HsSourceNode.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { isClassDeclaration, isFunctionLike, isMethodDeclaration, isMethodSignature, SyntaxKind, TypeFlags, type Node, type Type } from 'typescript';
import { runtimeParameters } from '../typescript/runtime-parameters.js';
import { getCachedType, isArrayType as isTsCheckerArrayType, isTsTypeStringLikeType } from '../TypeUtils.js';
import { isTypeRoLongInteger } from './EmitUtils.js';
import { EmissionNode, IClosureVarInfo } from '../interfaces.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { ClosureInfoFlag } from '../typescript/TSProgram.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { ASYNC_STATE, getAsyncHoistedCaptureValue, getAsyncHoistedCaptureValueForScope, renderAsyncArrowBody } from './AsyncFunction-utils.js';
import { shouldEnforceTruthiness, shouldNodeBeAppendedToReturnStatement } from './FunctionDeclaration-utils.js';
import { ClosureReuseMethodInfo } from './ClassManager.js';
import { getFunctionBoxedParams, getLiveClosureBinding } from './LiveClosureBindings.js';
import { getEmittedLocalName, getEmittedLocalNameForNode } from './LocalIdentifierBindings.js';
import { detectClosureParamUsage } from './brs-utils.js';

const SYNCHRONOUS_ARRAY_ITERATION_METHODS = new Set([
  'map',
  'flatMap',
  'forEach',
  'filter',
  'reduce',
  'reduceRight',
]);

const BOUNDED_SYNCHRONOUS_ARRAY_METHODS = new Set([
  'map',
  'flatMap',
  'forEach',
  'filter',
  'reduce',
  'reduceRight',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'sort',
]);

const PROMISE_REACTION_METHODS = new Set([
  'then',
  'catch',
  'finally',
]);

function getNonNullishSymbolName(type: Type): string | undefined {
  if (type.isUnion()) {
    const nonNullish = type.types.filter(
      (t) => (t.flags & (TypeFlags.Undefined | TypeFlags.Null | TypeFlags.Void)) === 0
    );
    if (nonNullish.length === 1) {
      return nonNullish[0].getSymbol()?.getName();
    }
    return undefined;
  }
  return type.getSymbol()?.getName();
}

function resolveBoundedClosureOwnership(
  node: FunctionExpression | ArrowFunctionExpression | FunctionDeclaration,
  state: TranspileState,
  customBodyChunks: any
): 'sync' | 'oneshot' | null {
  if (customBodyChunks) return null;
  if (!isArrowFunctionExpression(node) && node.id) {
    // Named function expressions can self-reference; never recycle.
    return null;
  }
  const parentPath = state.nodePath?.parentPath;
  if (!parentPath) return null;
  const parentNode = parentPath.node;
  if (!isCallExpression(parentNode)) {
    return null;
  }
  const callee = parentNode.callee;
  if (!isMemberExpression(callee) || callee.computed || !isIdentifier(callee.property)) {
    return null;
  }
  const methodName = callee.property.name;
  const argIndex = parentNode.arguments.indexOf(node as any);
  if (argIndex < 0) return null;

  const checker = state.file?.typeChecker;
  const receiverTsNode = (callee.object as EmissionNode)?.tsNode;
  if (!checker || !receiverTsNode) return null;

  if (methodName === 'from' && argIndex === 1 && isIdentifier(callee.object)) {
    if (callee.object.name === 'Array' || callee.object.name === 'Uint8Array') {
      return 'sync';
    }
    return null;
  }

  const receiverType = getCachedType(checker, receiverTsNode);
  if (!receiverType) return null;

  if (argIndex === 0 && BOUNDED_SYNCHRONOUS_ARRAY_METHODS.has(methodName) && isTsCheckerArrayType(receiverType, checker)) {
    return 'sync';
  }

  const symbolName = getNonNullishSymbolName(receiverType);
  if (argIndex === 0 && methodName === 'forEach' && (symbolName === 'Set' || symbolName === 'Map')) {
    return 'sync';
  }

  if (argIndex === 1 && (methodName === 'replace' || methodName === 'replaceAll') && isTsTypeStringLikeType(receiverType, checker)) {
    return 'sync';
  }

  if (
    PROMISE_REACTION_METHODS.has(methodName) &&
    (argIndex === 0 || (methodName === 'then' && argIndex === 1)) &&
    (symbolName === 'Promise' || symbolName === 'HsPromise')
  ) {
    return 'oneshot';
  }

  return null;
}

interface ClosureReusePlan {
  mode: 'slot' | 'arena';
  slotKey?: string;
  info: ClosureReuseMethodInfo;
}

function isSynchronousArrayIterationCallback(arrowPath: NodePath, state: TranspileState): boolean {
  const parentPath = arrowPath.parentPath;
  if (!parentPath) return false;
  const parentNode = parentPath.node;
  if (!isCallExpression(parentNode) && !isOptionalCallExpression(parentNode)) {
    return false;
  }
  if (parentNode.arguments[0] !== arrowPath.node) {
    return false;
  }
  const callee = parentNode.callee;
  if (!isMemberExpression(callee) && !isOptionalMemberExpression(callee)) {
    return false;
  }
  if (callee.computed || !isIdentifier(callee.property)) {
    return false;
  }
  if (!SYNCHRONOUS_ARRAY_ITERATION_METHODS.has(callee.property.name)) {
    return false;
  }
  const receiverTsNode = (callee.object as EmissionNode)?.tsNode;
  const checker = state.file?.typeChecker;
  if (!receiverTsNode || !checker) {
    return false;
  }
  const receiverType = getCachedType(checker, receiverTsNode);
  return isTsCheckerArrayType(receiverType, checker);
}

function isOwnerThisTarget(customM: any): boolean {
  if (customM === undefined || customM === 'm') {
    return true;
  }
  if (Array.isArray(customM) && customM.length === 1 && customM[0]?.getText?.() === 'm') {
    return true;
  }
  if (typeof customM?.getText === 'function' && customM.getText() === 'm') {
    return true;
  }
  return false;
}

function resolveClosureReusePlan(
  state: TranspileState,
  closureVars: IClosureVarInfo[],
  customM: any
): ClosureReusePlan | null {
  if (!isOwnerThisTarget(customM)) {
    return null;
  }
  let inLoop = false;
  const synchronousArrayCallbacks: any[] = [];
  let currentPath: NodePath | null = state.nodePath?.parentPath ?? null;

  while (currentPath) {
    if (
      currentPath.isForStatement() ||
      currentPath.isForInStatement() ||
      currentPath.isForOfStatement() ||
      currentPath.isWhileStatement() ||
      currentPath.isDoWhileStatement()
    ) {
      inLoop = true;
    } else if (currentPath.isArrowFunctionExpression()) {
      if ((currentPath.node as any)['_hsInlineArrayCallback']) {
        inLoop = true;
      } else if (isSynchronousArrayIterationCallback(currentPath, state)) {
        inLoop = true;
        synchronousArrayCallbacks.push(currentPath.node);
      } else {
        // Nested inside a non-inlined, potentially escaping closure (e.g. an onClick handler):
        // never route into the render arena or per-instance render slot.
        return null;
      }
    } else if (
      currentPath.isFunctionExpression() ||
      currentPath.isFunctionDeclaration() ||
      currentPath.isObjectMethod()
    ) {
      return null;
    } else if (currentPath.isClassMethod()) {
      const info = (currentPath.node as any)['_hsClosureReuseInfo'] as ClosureReuseMethodInfo | undefined;
      if (!info) {
        return null;
      }
      for (const cb of synchronousArrayCallbacks) {
        cb['_hsNeedsArenaOwnerThis'] = true;
      }
      if (!inLoop && closureVars.length === 0) {
        info.usesSlots = true;
        return {
          mode: 'slot',
          slotKey: `${info.className}_${info.methodName}_${info.nextSlotIndex++}`,
          info,
        };
      }
      info.usesArena = true;
      return {
        mode: 'arena',
        info,
      };
    }

    currentPath = currentPath.parentPath;
  }

  return null;
}

export class FunctionManager {

  onFunctionExpressionExit(node: FunctionExpression, state: TranspileState): HsSourceNode {
    // console.info('FunctionExpression');
    const nodePath = state.nodePath;
    if (node['isClosure']) {
      state.popFunction(nodePath);
      // we are temporary if we a paremeter to a function
      const isTemporary = isTemporaryFunction(nodePath);
      return createClosureSourceNode(node, state, isTemporary);
    } else if (!node['isOwnModuleItem']) {
      // console.warn(`FIXME: Found a function expression that is not a closure at ${state.file.srcPath} ${node.loc.start.line}\ncode: ${state.nodePath.getStatementParent().isTSConstructSignatureDeclaration()}\n cannot recall what this means`);
      state.popFunction(nodePath);
      const isTemporary = isTemporaryFunction(nodePath);
      return createClosureSourceNode(node, state, isTemporary);
    }
    const sourceNode = createSourceNode(node, [
      'function ',
      node['isOwnModuleItem'] ? '' : chunks(node.id),
      '(',
      joinSourceNodes(node.params.map((node: any) => [node.bs, node.optional ? ' = invalid' : ''])),
      ')\n',
      HsIndent,
      chunks(node.body),
      state.newline,
      HsOutdent,
      indentNode(node, `end function\n\n`)]);
    state.popFunction(state.nodePath);
    return sourceNode;
  }
  onArrowExpressionExit(node: ArrowFunctionExpression, state: TranspileState): HsSourceNode {
    // console.info('FunctionExpression');
    const nodePath = state.nodePath;
    //All arrow functions are closures
    state.popFunction(nodePath);
    // we are temporary if we a paremeter to a function
    const isTemporary = isTemporaryFunction(nodePath);
    // const customM = (isClassProperty(nodePath.parent)) ? 'instance' : undefined;
    const customM = undefined;
    return createClosureSourceNode(node, state, isTemporary, undefined, true, undefined, customM);
  }

  addClosureVarToFunction(functionExpression: NodePath, node: Identifier, state: TranspileState) {
    const varName = node.name;

    if (isGlobalIdentifier(varName)) {
      return; // Don’t add global objects to closureVars
    }

    let closureVars = functionExpression.node['closureVars'];
    if (!closureVars) {
      closureVars = [];
      functionExpression.node['closureVars'] = closureVars;
      functionExpression.node['isClosure'] = true;
    }
    closureVars.push(node);

    let nodeCapturingExpressions = node['closureVars'];
    if (!nodeCapturingExpressions) {
      nodeCapturingExpressions = [];
      node['nodeCapturingExpressions'] = nodeCapturingExpressions;
      node['isClosure'] = true;
      node['isClosureCaptured'] = true;
    }
    nodeCapturingExpressions.push(functionExpression);

    this.markFunctionAsClosureVarProvider(functionExpression, node, state);
  }

  markFunctionAsClosureVarProvider(functionExpression: NodePath, node: Identifier, state: TranspileState) {
    const varName = node.name;

    if (isGlobalIdentifier(varName)) {
      return;
    }

    // Step 1: Ensure we are inside an enclosing function context (top-level function, method, or outer closure)
    if (!state.currentFunction && !functionExpression.getFunctionParent()) {
      return; // No enclosing function context, so we're done
    }

    //where does this variable come from?
    const owningScopePath = getNodePathOwnerForClosureVar(node, state);
    const owningNode = owningScopePath?.node;
    if (!owningNode) {
      console.error('Could not find owning node for closure var ' + varName);
      console.info('node ' + (node as any).tsNode?.parent?.parent?.getText());
      return;

    }
    let providedClosureVars = owningNode['providedClosureVars'];
    if (!providedClosureVars) {
      providedClosureVars = [];
      owningNode['providedClosureVars'] = providedClosureVars;
      owningNode['isClosureVarProvider'] = true;
    }

    // Only add the variable if it's not already marked
    const binding = state.nodePath.scope.getBinding(varName);
    const scopeKey = getEmittedLocalName(binding, state) || varName;
    if (!providedClosureVars.some((item) => (item.scopeKey ?? item.name) === scopeKey)) {
      const liveBinding = getLiveClosureBinding(binding, state);
      const paramIndexMap = owningNode['paramIndexMap'];
      let transpiledValue = liveBinding ? liveBinding.localName : scopeKey;
      if (!liveBinding && paramIndexMap && Object.prototype.hasOwnProperty.call(paramIndexMap, varName)) {
        const paramIndex = paramIndexMap[varName];
        transpiledValue = renderFunctionObjectParameterReference(paramIndex);
      }
      // async-lowered owner: hoisted locals no longer exist as BRS locals - the
      // closure snapshot must read them from the state AA (capture semantics
      // are unchanged: value snapshot at closure creation, writes stay banned)
      const asyncCaptureValue = getAsyncHoistedCaptureValue(node as any, state, owningNode);
      if (asyncCaptureValue) {
        transpiledValue = asyncCaptureValue;
      }

      // Live bindings store a cell AA `{ v: ... }` in the local variable, never a `&` LongInteger.
      const isRoLongInteger = liveBinding ? false : resolveIsRoLongIntegerFromDeclaration(varName, state);

      providedClosureVars.push({
        name: varName,
        scopeKey,
        value: transpiledValue,
        node: node,
        scopeOwner: owningScopePath,
        isRoLongInteger,
        // derivesFromNestedScope: derivesFromNestedScope // Set based on whether it's in a nested closure
      });
    }
  }
  getEnclosingFunctionThatOwnsClosureVars(functionExpression: NodePath): NodePath {
    let enclosingFunction = functionExpression.parentPath;

    while (enclosingFunction) {
      // Return the first function scope that has closure variables
      if (enclosingFunction.node['closureVars']) {
        return enclosingFunction;
      }
      enclosingFunction = enclosingFunction.parentPath;
    }

    return functionExpression; // Default to the current function if no parent scope found
  }

  getMemberExpressionFunctionPointerSafeChunks(node: (MemberExpression | OptionalMemberExpression) & EmissionNode, state: TranspileState, brsCallCode: any): any {
    if (node.tsNode?.[ClosureInfoFlag.IsTranspiledAsFunctionCall] || node.tsNode?.[ClosureInfoFlag.IsTranspiledAsClosure]) {

      const declaration = getInvokedFunctionNode(node.tsNode, state) ?? optionalMethodSignature(node.tsNode, state);
      const instanceMethod = declaration && isMethodDeclaration(declaration) && declaration.body && isClassDeclaration(declaration.parent)
        && !declaration.modifiers?.some(modifier => modifier.kind === SyntaxKind.StaticKeyword);
      const parameters = instanceMethod || (declaration && isMethodSignature(declaration) && !declaration.getSourceFile().isDeclarationFile)
        ? runtimeParameters(declaration.parameters) : undefined;
      if (parameters && parameters.length <= maxReceiverArguments && !parameters.some(parameter => parameter.dotDotDotToken)
        && isMemberExpression(node) && !node.computed && isIdentifier(node.property) && node.object.type !== 'Super') {
        const parent = state.nodePath.parentPath.node;
        if (parent.type === 'BinaryExpression' && (parent.operator === '===' || parent.operator === '!==')) {
          const other = parent.left === node ? parent.right : parent.left;
          if (other.type === 'Identifier' && other.name === 'undefined' && !other.binding) return brsCallCode;
        }
        state.file.requiresReceiverAbi = true;
        const minimum = parameters.reduce((arity, parameter, i) =>
          parameter.questionToken || parameter.initializer ? arity : i + 1, 0);
        const methodMode = methodCallbackMode(minimum, parameters.length);
        if (isThisExpression(node.object) && instanceMethod) {
          return createClosureSourceNode(node as any, state, false, undefined, false, brsCallCode, 'm', methodMode);
        }
        const property = createSourceNode(node.property, node.property.name);
        if (node['bindTargetNode'] && node['bindTargetNode'].type !== 'SpreadElement') {
          node['receiverBind'] = { name: node.property.name, mode: methodMode };
          return createSourceNode(node, [chunks(node.object), '["', property, '"]']);
        }
        return createSourceNode(node, [
          'hs_receiver_extract(', chunks(node.object), ', "', property, methodMode ? `", ${methodMode})` : '")',
        ]);
      }
      const args = getFunctionPointerArguments(declaration);
      const bodyChunks = [
        indentNode(node, `return `),
        brsCallCode,
        `(`,
        args,
        `)`
      ];
      const receiver = getRootOfMemberExpression(node).object as EmissionNode;
      const thisArg = receiver.hsImportItem?.name === '*' ? undefined : chunks(receiver);

      return createClosureSourceNode(node as any, state, false, undefined, false, bodyChunks, thisArg);
    }
    return brsCallCode;
  }

  getIdentifierFunctionPointerSafeChunks(node: Identifier & EmissionNode, state: TranspileState, brsCallCode: any): any {
    if (node.tsNode?.[ClosureInfoFlag.IsTranspiledAsFunctionCall] || node.tsNode?.[ClosureInfoFlag.IsTranspiledAsClosure]) {

      const declaration = getInvokedFunctionNode(node.tsNode, state);
      const args = getFunctionPointerArguments(declaration);
      const bodyChunks = [
        indentNode(node, `return `),
        brsCallCode,
        `(`,
        args,
        `)`
      ];
      // Only capture module `m` when at module-init scope where self-accessors
      // (`__hs_m_<self>().fn`) are rewritten to `m.fn`.
      const thisArg = isInsideModuleInit(state) ? 'm' : undefined;

      return createClosureSourceNode(node as any, state, false, undefined, false, bodyChunks, thisArg);
    }
    return brsCallCode;
  }

  // Add cleanup method to prevent memory leaks
  cleanup() {
    // TODO: These properties don't exist on FunctionManager
    // Need to investigate where they should be declared
    // For now, skip cleanup to prevent errors
  }

}

function optionalMethodSignature(node: Node, state: TranspileState) {
  const checker = state.file.typeChecker;
  const type = getCachedType(checker, node);
  if (!type?.isUnion()) return;
  const declaration = checker.getNonNullableType(type).getCallSignatures()[0]?.declaration;
  if (declaration && isMethodSignature(declaration) && declaration.questionToken && !declaration.getSourceFile().isDeclarationFile) {
    return declaration;
  }
}

const maxReceiverArguments = 8;

function methodCallbackMode(minimum: number, maximum: number) {
  return maximum ? (maxReceiverArguments + 1) * (minimum + 1) + maximum : 0;
}

function getFunctionPointerArguments(declaration: Node | null): string {
  if (!declaration || !isFunctionLike(declaration)) return '';
  return runtimeParameters(declaration.parameters).map((parameter, index) => parameter.dotDotDotToken
    ? `hs_array_slice(arguments, ${index})`
    : `arguments[${index}]`).join(', ');
}

/**
 * Recursively collect all closure variable names used by this closure and any nested closures
 */
function collectAllUsedVarNames(node: FunctionExpression | ArrowFunctionExpression | FunctionDeclaration, state: TranspileState): Set<string> {
  // Use TS pre-parse authoritative data when available (includes nested closure vars)
  const tsNode = (node as any).tsNode;
  const tsRequiredVars = tsNode?.[ClosureInfoFlag.ClosureRequiredScopeVars];
  if (tsRequiredVars && tsRequiredVars instanceof Set) {
    const usedVarNames = new Set(tsRequiredVars as Set<string>);
    // Merge with IR closureVars in case TS missed any
    const thisClosureVarsFallback = node['closureVars'] || [];
    thisClosureVarsFallback.forEach((id: any) => {
      if (id?.name) usedVarNames.add(id.name);
    });
    return usedVarNames;
  }

  const usedVarNames = new Set<string>();

  // Add direct closure vars for this closure
  const thisClosureVars = node['closureVars'] || [];
  thisClosureVars.forEach((id: any) => {
    if (id && id.name) {
      usedVarNames.add(id.name);
    }
  });

  // Walk expression trees for nested closures (arrow expression body case)
  function walkExpressionForNestedClosures(node: any): void {
    if (!node) return;
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression' || node.type === 'FunctionDeclaration') {
      const nestedVars = node['closureVars'] || [];
      nestedVars.forEach((id: any) => {
        if (id?.name) usedVarNames.add(id.name);
      });
      walkExpressionForNestedClosures(node.body);
      return;
    }
    if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') {
      if (node.callee) walkExpressionForNestedClosures(node.callee);
      if (node.arguments) {
        for (const arg of node.arguments) {
          walkExpressionForNestedClosures(arg);
        }
      }
      return;
    }
    if (node.type === 'NewExpression') {
      if (node.callee) walkExpressionForNestedClosures(node.callee);
      if (node.arguments) {
        for (const arg of node.arguments) {
          walkExpressionForNestedClosures(arg);
        }
      }
      return;
    }
    if (node.type === 'MemberExpression') {
      walkExpressionForNestedClosures(node.object);
      return;
    }
    if (node.type === 'ConditionalExpression') {
      walkExpressionForNestedClosures(node.consequent);
      walkExpressionForNestedClosures(node.alternate);
      return;
    }
    if (node.type === 'LogicalExpression') {
      walkExpressionForNestedClosures(node.left);
      walkExpressionForNestedClosures(node.right);
      return;
    }
    // Generic: walk children
    if (node.type === 'ArrayExpression' && node.elements) {
      for (const el of node.elements) {
        if (el) walkExpressionForNestedClosures(el);
      }
    }
  }

  // Walk the body to find nested closures and collect their closure vars
  function walkForNestedClosures(body: any): void {
    if (!body) return;

    // Arrow with expression body: () => expr (e.g. () => promise.then(() => ...))
    if (body.type !== 'BlockStatement') {
      walkExpressionForNestedClosures(body);
      return;
    }

    if (body.body) {
      for (const stmt of body.body) {
        if (stmt.type === 'FunctionDeclaration') {
          const nestedVars = stmt['closureVars'] || [];
          nestedVars.forEach((id: any) => {
            if (id && id.name) {
              usedVarNames.add(id.name);
            }
          });
          walkForNestedClosures(stmt.body);
        }
        // Check for variable declarations with function/arrow function initializers
        else if (stmt.type === 'VariableDeclaration') {
          for (const decl of stmt.declarations) {
            if (decl.init && (decl.init.type === 'FunctionExpression' || decl.init.type === 'ArrowFunctionExpression')) {
              const nestedVars = decl.init['closureVars'] || [];
              nestedVars.forEach((id: any) => {
                if (id && id.name) {
                  usedVarNames.add(id.name);
                }
              });
              walkForNestedClosures(decl.init.body);
            }
          }
        }
        // Check for return statements that might contain closures
        else if (stmt.type === 'ReturnStatement' && stmt.argument) {
          const arg = stmt.argument;
          if (arg.type === 'FunctionExpression' || arg.type === 'ArrowFunctionExpression') {
            const nestedVars = arg['closureVars'] || [];
            nestedVars.forEach((id: any) => {
              if (id && id.name) {
                usedVarNames.add(id.name);
              }
            });
            walkForNestedClosures(arg.body);
          }
        }
        // Check for expression statements that might contain closures
        else if (stmt.type === 'ExpressionStatement' && stmt.expression) {
          const expr = stmt.expression;
          if (expr.type === 'CallExpression' && expr.callee) {
            if (expr.callee.type === 'FunctionExpression' || expr.callee.type === 'ArrowFunctionExpression') {
              const nestedVars = expr.callee['closureVars'] || [];
              nestedVars.forEach((id: any) => {
                if (id && id.name) {
                  usedVarNames.add(id.name);
                }
              });
            }
          }
          // Check arguments for closures
          if (expr.type === 'CallExpression' && expr.arguments) {
            for (const arg of expr.arguments) {
              if (arg.type === 'FunctionExpression' || arg.type === 'ArrowFunctionExpression') {
                const nestedVars = arg['closureVars'] || [];
                nestedVars.forEach((id: any) => {
                  if (id && id.name) {
                    usedVarNames.add(id.name);
                  }
                });
                walkForNestedClosures(arg.body);
              }
            }
          }
        }

        // Recursively check nested structures
        if (stmt.body) walkForNestedClosures(stmt.body);
        if (stmt.consequent) walkForNestedClosures(stmt.consequent);
        if (stmt.alternate) walkForNestedClosures(stmt.alternate);
      }
    }
  }

  walkForNestedClosures(node.body);
  return usedVarNames;
}

function getArrowDefaultInitializers(node: ArrowFunctionExpression, state: TranspileState): HsSourceNode[] {
  const initializers: HsSourceNode[] = [];
  for (const [index, param] of node.params.entries()) {
    if (!isArrowParameterDefault(param, node)) continue;
    const target = chunks(param.left);
    const argument = renderFunctionObjectParameterReference(index);
    initializers.push(
      indentNode(param.left, [`if ${argument} = invalid\n`, HsIndent]),
      indentNode(param, [target, ' = ', chunks(param.right), '\n', HsOutdent]),
      indentNode(param.left, ['else\n', HsIndent]),
      indentNode(param.left, [target, ` = ${argument}\n`, HsOutdent]),
      indentNode(param.left, 'end if\n'),
    );
    const boxed = getLiveClosureBinding(param.left.binding, state);
    if (boxed) {
      initializers.push(indentNode(param.left, [`${boxed.localName} = { v: `, target, ' }\n']));
    }
  }
  return initializers;
}

export function createClosureSourceNode(node: FunctionExpression | ArrowFunctionExpression | FunctionDeclaration, state: TranspileState, isTemporary: boolean = false, defaultArgs: any = undefined, isArrowFunc: boolean = false, customBodyChunks: any = undefined, customM: any = undefined, methodMode?: number): HsSourceNode {
  // Slow-path helpers in concise arrow expressions must be emitted inside the
  // generated closure. Temporarily remove the generic prefix metadata so
  // createSourceNode/indentNode do not also render it outside the closure.
  const bodyPrelude = node['transpiledCodeBefore'];
  if (bodyPrelude?.length) {
    delete node['transpiledCodeBefore'];
  }

  // Find the correct enclosing function that provides scope
  const enclosingFunctionPath = findCorrectEnclosingFunction(state);
  const enclosingFunctionNode = enclosingFunctionPath?.node;
  const isNestedClosure = Boolean(
    enclosingFunctionNode &&
    !isClassMethod(enclosingFunctionNode) &&
    enclosingFunctionNode['isArrowFunction']
  );

  // Gather closure variables from the enclosing function and (for nested closures)
  // ancestor functions so nested read-only closures can snapshot only the outer values
  // they actually read without retaining parent scope objects.
  const allClosureVars: IClosureVarInfo[] = collectEnclosingProvidedClosureVars(enclosingFunctionPath, isNestedClosure);

  // Collect vars used by this closure AND nested closures
  // This prevents unused variables (e.g., catch params, loop vars) from being added to scope
  // but includes variables needed by nested closures
  const usedVarNames = customBodyChunks
    ? extractReferencedScopeVarNames(customBodyChunks)
    : collectAllUsedVarNames(node, state);
  const closureVars = allClosureVars.filter((cv) =>
    customBodyChunks ? usedVarNames.has(cv.scopeKey ?? cv.name) : usedVarNames.has(cv.name)
  );

  // Build the scope with correct handling of local vs. delegated variables
  const scopeInitialization = closureVars.map((closureVar) => {
    const scopeKey = closureVar.scopeKey ?? closureVar.name;
    const isDeclaredInCurrentScope = enclosingFunctionNode === closureVar.scopeOwner.node;
    if (isDeclaredInCurrentScope) {
      let baseValue = closureVar.value;
      if (enclosingFunctionNode?.['isAsyncLowered']) {
        const captureScope = state.nodePath.isFunction() ? state.nodePath.scope.parent : state.nodePath.scope;
        const scopedAsyncValue = getAsyncHoistedCaptureValueForScope(closureVar.name, captureScope, enclosingFunctionNode);
        if (scopedAsyncValue) {
          baseValue = scopedAsyncValue;
        } else if (baseValue.startsWith(`${ASYNC_STATE}.`)) {
          baseValue = scopeKey;
        }
      }
      // For roLongInteger variables, the BRS identifier uses & suffix (e.g. runId&)
      const valueRef = closureVar.isRoLongInteger && !baseValue.startsWith('arguments[')
        ? `${baseValue}&`
        : baseValue;
      return indentNode(node, `${scopeKey}: ${valueRef}`);
    } else {
      return indentNode(node, `${scopeKey}: __hsScope.vars["${scopeKey}"]`);
    }
  });

  // Omit empty default-arg array allocation (hs_function_create defaults initialArgs to invalid)
  defaultArgs = 'invalid';
  const isArrowFunction = isArrowFunctionExpression(node);
  const needsReturnStatement = isArrowFunction && !isBlockStatement(node.body) && shouldNodeBeAppendedToReturnStatement((node as any).body.tsNode);

  //if node.body is an AssginmentExpression we need to wrap it in a return statement
  let bodyChunks;

  if (isArrowFunction && node['_hsAsyncPushed']) {
    bodyChunks = renderAsyncArrowBody(node, state, closureVars.length > 0);
  } else if (customBodyChunks) {
    bodyChunks = customBodyChunks;
  } else if (node.body.type === 'AssignmentExpression' && (node.body as any)?.left?.object?.['isScopeGetter']) {
    //store the value in a temp variable and return it
    bodyChunks = [
      chunks(node.body),
      state.newline,
      indentNode(node, `return `),
      (node.body as any)?.left?.object?.['scopeGetter_chunks']
    ];
  } else {
    if (needsReturnStatement) {
      if (shouldEnforceTruthiness(node, state)) {
        bodyChunks = [indentNode(node, [`return hs_truthy(`, chunks(node.body), `)`])];
      } else {
        bodyChunks = [indentNode(node, [`return `, chunks(node.body)])];
      }
    } else {
      bodyChunks = [chunks(node.body), state.newline, indentNode(getSourceNodeAtEndOfBlockStatement(node.body), `return invalid`)];
    }

  }

  if (bodyPrelude?.length) {
    bodyChunks = [bodyPrelude, bodyChunks];
  }

  if (!customBodyChunks) {
    const boxedParams = getFunctionBoxedParams(node, state);
    const boxedParamNames = new Set(boxedParams.map((p) => p.name));
    const restIndex = node.params.findIndex((parameter) => isRestElement(parameter));
    const rest = node.params[restIndex];
    if (isRestElement(rest) && isIdentifier(rest.argument)) {
      const restArgName = rest.argument.name;
      const emittedRestName = getEmittedLocalNameForNode(rest.argument, state);
      if (boxedParamNames.has(restArgName)) {
        const restInfo = boxedParams.find((p) => p.name === restArgName)!;
        bodyChunks = [indentNode(rest, `${restInfo.localName} = { v: hs_array_slice(arguments, ${restIndex}) }\n`), bodyChunks];
      } else {
        bodyChunks = [indentNode(rest, `${emittedRestName} = hs_array_slice(arguments, ${restIndex})\n`), bodyChunks];
      }
    }
    if (isArrowFunction && !node.async) {
      const initializers = getArrowDefaultInitializers(node, state);
      if (initializers.length) bodyChunks = [...initializers, bodyChunks];
    } else if (node.type === 'FunctionDeclaration') {
      const defaultChecks: any[] = [];
      for (let i = 0; i < node.params.length; i++) {
        const param = node.params[i] as any;
        if (param?.type === 'AssignmentPattern' && isIdentifier(param.left) && !boxedParamNames.has(param.left.name) && param.right?.bs) {
          defaultChecks.push(indentNode(param, [
            `if arguments[${i}] = invalid then arguments[${i}] = `,
            chunks(param.right),
            '\n',
          ]));
        }
      }
      if (defaultChecks.length > 0) {
        bodyChunks = [...defaultChecks, bodyChunks];
      }
    }
    if (boxedParams.length > 0) {
      const paramIndexMap = node['paramIndexMap'];
      const paramInitChunks: any[] = [];
      for (const paramInfo of boxedParams) {
        if (isRestElement(rest) && isIdentifier(rest.argument) && rest.argument.name === paramInfo.name) {
          continue;
        }
        const paramIndex = paramIndexMap && Object.prototype.hasOwnProperty.call(paramIndexMap, paramInfo.name)
          ? paramIndexMap[paramInfo.name]
          : undefined;
        const matchingParam = node.params.find(
          (p: any) => p.type === 'AssignmentPattern' && isIdentifier(p.left) && p.left.name === paramInfo.name
        ) as any;
        if (matchingParam && isArrowParameterDefault(matchingParam, node)) continue;
        if (matchingParam && paramIndex !== undefined) {
          const argRef = renderFunctionObjectParameterReference(paramIndex);
          paramInitChunks.push(indentNode(node, [
            `${paramInfo.localName} = { v: hs_coalesce(${argRef}, `,
            chunks(matchingParam.right),
            `) }\n`,
          ]));
        } else if (paramIndex !== undefined) {
          const argRef = renderFunctionObjectParameterReference(paramIndex);
          paramInitChunks.push(indentNode(node, `${paramInfo.localName} = { v: ${argRef} }\n`));
        } else {
          paramInitChunks.push(indentNode(node, `${paramInfo.localName} = { v: ${paramInfo.emittedName} }\n`));
        }
      }
      if (paramInitChunks.length > 0) {
        bodyChunks = [...paramInitChunks, bodyChunks];
      }
    }
  }

  node['isTranspiledAsClosure'] = true;
  node['isFreshClosureAllocation'] = true;
  node['requiresClosureCall'] = true;
  //we do not actually like this case at all!
  // customBodyChunks marks a SYNTHESIZED wrapper (e.g. a named-function
  // reference used as a value, wrapped for arity-safe closure dispatch) — the
  // anonymous-object diagnostic only applies to user-authored function
  // expressions in object literals.
  if (!isArrowFunction && !customBodyChunks) {
    if (state.nodePath.parentPath.isObjectProperty() || state.nodePath.parentPath.node.type === 'ObjectMethod') {
      addTranspileDiagnostic(DiagnosticMessages.functionExpressionOnAnonymousObject(), state, false);
    }
    // Note: `this` usage check is now done in ThisExpression handler in EmitVisitor.ts
    // This is more efficient as it checks at the point of use rather than traversing the entire function body
  }
  const needsThisContext = customM !== undefined
    ? true
    : (!customBodyChunks && closureNeedsThisContext(node, state, bodyChunks));
  if (!needsThisContext) isArrowFunc = true;
  const m = customM !== undefined ? customM : (needsThisContext ? 'm' : 'invalid');
  let customMChunks: any = '';
  if (customM && customM !== 'm' && customM?.[0]?.getText?.() !== 'm') {
    customMChunks = indentNode(node, [customM, ` = m\n`]);
  }

  const closureParamUsage = detectClosureParamUsage([customMChunks, bodyChunks]);
  const closureParamList = needsThisContext
    ? ['m', closureParamUsage.paramsText].filter(Boolean).join(', ')
    : closureParamUsage.paramsText;
  if (needsThisContext) state.file.requiresReceiverAbi = true;
  const paramMode = methodMode ?? (closureParamUsage.paramMode | (needsThisContext ? 4 : 0));
  const closureParamModeArg = paramMode !== 3 ? `, ${paramMode}` : '';

  const fnExprChunks = methodMode !== undefined ? [customBodyChunks] : [
    HsIndent,
    `function(`,
    closureParamList,
    `)\n`,
    HsIndent,
    customMChunks,
    bodyChunks,
    state.newline,
    HsOutdent,
    indentNode(node, `end function`),
    HsOutdent,
  ];

  const reusePlan = resolveClosureReusePlan(state, closureVars, customM);
  const member = node as unknown as MemberExpression & EmissionNode;
  const isSelfBoundThisMethod = Boolean(customBodyChunks && isMemberExpression(member) &&
    isThisExpression(member.object) && isThisExpression(member['bindTargetNode']));
  const boundLocation = isSelfBoundThisMethod ? member['bindTargetNode'].loc.start : undefined;
  const boundReceiver = boundLocation ? new HsSourceNode(boundLocation.line, boundLocation.column, state.file.srcPath, ['m']) : m;
  if (reusePlan) {
    node['isFreshClosureAllocation'] = false;
    const effectiveIsArrowFunc = isSelfBoundThisMethod ? true : isArrowFunc;
    if (isSelfBoundThisMethod) {
      node['isSelfBoundClosure'] = true;
    }

    let reusedSourceNode: HsSourceNode;
    if (reusePlan.mode === 'slot') {
      const memberName = methodMode === methodCallbackMode(1, 1) && isSelfBoundThisMethod && isIdentifier(member.property)
        ? `, "${member.property.name}"` : '';
      reusedSourceNode = createSourceNode(node, [
        `hs_closure_slot_get(m, "${reusePlan.slotKey}", `,
        ...fnExprChunks,
        `, `,
        boundReceiver,
        `, ${effectiveIsArrowFunc}${closureParamModeArg}${memberName})`,
      ]);
    } else {
      const capturedPairs = closureVars.map((closureVar) => {
        const isDeclaredInCurrentScope = enclosingFunctionNode === closureVar.scopeOwner.node;
        const valueExpr = isDeclaredInCurrentScope
          ? (closureVar.isRoLongInteger && !closureVar.value.startsWith('arguments[')
            ? `${closureVar.value}&`
            : closureVar.value)
          : `__hsScope.vars["${closureVar.name}"]`;
        return { name: closureVar.name, valueExpr };
      });
      const pairCount = capturedPairs.length;
      if (pairCount === 0) {
        reusedSourceNode = createSourceNode(node, [
          `hs_closure_arena_alloc0(m, `,
          ...fnExprChunks,
          `, `,
          m,
          `, ${effectiveIsArrowFunc}${closureParamModeArg})`,
        ]);
      } else if (pairCount <= 4) {
        const argTail = capturedPairs.flatMap((pair) => [`, "${pair.name}", ${pair.valueExpr}`]);
        reusedSourceNode = createSourceNode(node, [
          `hs_closure_arena_alloc${pairCount}(m, `,
          ...fnExprChunks,
          `, `,
          m,
          `, ${effectiveIsArrowFunc}`,
          ...argTail,
          `${closureParamModeArg})`,
        ]);
      } else {
        const pairList = capturedPairs.flatMap((pair, idx) =>
          idx === 0
            ? [`"${pair.name}", ${pair.valueExpr}`]
            : [`, "${pair.name}", ${pair.valueExpr}`]
        );
        reusedSourceNode = createSourceNode(node, [
          `hs_closure_arena_allocN(m, `,
          ...fnExprChunks,
          `, `,
          m,
          `, ${effectiveIsArrowFunc}, [`,
          ...pairList,
          `]${closureParamModeArg})`,
        ]);
      }
    }

    if (bodyPrelude?.length) {
      node['transpiledCodeBefore'] = bodyPrelude;
    }
    return reusedSourceNode;
  }

  if (isSelfBoundThisMethod && isIdentifier(member.property) &&
    (methodMode === methodCallbackMode(0, 1) || methodMode === methodCallbackMode(1, 1))) {
    node['isSelfBoundClosure'] = true;
    return createSourceNode(node, [
      'hs_closure_pool_acquire(', customBodyChunks, ', ', boundReceiver,
      `, invalid, "${member.property.name}", true, ${methodMode})`,
    ]);
  }

  const boundedOwnership = resolveBoundedClosureOwnership(node, state, customBodyChunks);
  if (boundedOwnership) {
    const helperPrefix = boundedOwnership === 'sync' ? 'hs_closure_sync_alloc' : 'hs_closure_oneshot_alloc';
    const capturedPairs = closureVars.map((closureVar) => {
      const isDeclaredInCurrentScope = enclosingFunctionNode === closureVar.scopeOwner.node;
      const valueExpr = isDeclaredInCurrentScope
        ? (closureVar.isRoLongInteger && !closureVar.value.startsWith('arguments[')
          ? `${closureVar.value}&`
          : closureVar.value)
        : `__hsScope.vars["${closureVar.name}"]`;
      return { name: closureVar.name, valueExpr };
    });
    const pairCount = capturedPairs.length;
    let boundedSourceNode: HsSourceNode;
    if (pairCount === 0) {
      boundedSourceNode = createSourceNode(node, [
        `${helperPrefix}0(`,
        ...fnExprChunks,
        `, `,
        m,
        `, ${isArrowFunc}${closureParamModeArg})`,
      ]);
    } else if (pairCount <= 4) {
      const argTail = capturedPairs.flatMap((pair) => [`, "${pair.name}", ${pair.valueExpr}`]);
      boundedSourceNode = createSourceNode(node, [
        `${helperPrefix}${pairCount}(`,
        ...fnExprChunks,
        `, `,
        m,
        `, ${isArrowFunc}`,
        ...argTail,
        `${closureParamModeArg})`,
      ]);
    } else {
      const pairList = capturedPairs.flatMap((pair, idx) =>
        idx === 0
          ? [`"${pair.name}", ${pair.valueExpr}`]
          : [`, "${pair.name}", ${pair.valueExpr}`]
      );
      boundedSourceNode = createSourceNode(node, [
        `${helperPrefix}N(`,
        ...fnExprChunks,
        `, `,
        m,
        `, ${isArrowFunc}, [`,
        ...pairList,
        `]${closureParamModeArg})`,
      ]);
    }
    if (bodyPrelude?.length) {
      node['transpiledCodeBefore'] = bodyPrelude;
    }
    return boundedSourceNode;
  }

  const scopeChunks = scopeInitialization.length > 0
    ? [
        `, hs_function_scope_create({\n`,
        HsIndent,
        ...scopeInitialization.flatMap((entry, idx) =>
          idx < scopeInitialization.length - 1 ? [entry, `,\n`] : [entry, `\n`]
        ),
        HsOutdent,
        indentNode(node, `})`),
      ]
    : [`, invalid`];

  const sourceNode = createSourceNode(node, [
    `hs_function_create(`,
    ...fnExprChunks,
    `, `,
    m,  // thisArg
    `, ${defaultArgs}`,  // Initial arguments
    `, ${isTemporary}`,  // isTemporary flag
    ...scopeChunks,
    `, ${isArrowFunc}${closureParamModeArg}`,
    `)`,
    HsOutdent,
  ]);
  if (bodyPrelude?.length) {
    node['transpiledCodeBefore'] = bodyPrelude;
  }
  return sourceNode;
}

function collectEnclosingProvidedClosureVars(
  enclosingFunctionPath: NodePath | null,
  isNestedClosure: boolean
): IClosureVarInfo[] {
  if (!enclosingFunctionPath) {
    return [];
  }
  if (!isNestedClosure) {
    return enclosingFunctionPath.node['providedClosureVars'] || [];
  }
  const varsByName = new Map<string, IClosureVarInfo>();
  let currentPath: NodePath | null = enclosingFunctionPath;
  while (currentPath) {
    if (
      currentPath.isFunctionExpression() ||
      currentPath.isArrowFunctionExpression() ||
      currentPath.isFunctionDeclaration() ||
      currentPath.isClassMethod()
    ) {
      const provided: IClosureVarInfo[] = currentPath.node['providedClosureVars'] || [];
      for (const cv of provided) {
        if (!varsByName.has(cv.name)) {
          varsByName.set(cv.name, cv);
        }
      }
      if (!currentPath.node['isArrowFunction'] || currentPath.isClassMethod()) {
        break;
      }
    }
    currentPath = currentPath.getFunctionParent();
  }
  return Array.from(varsByName.values());
}

function isInsideModuleInit(state: TranspileState): boolean {
  let currentPath: NodePath | null = state.nodePath.parentPath;
  while (currentPath) {
    const type = currentPath.node?.type;
    if (
      type === 'ClassDeclaration' ||
      type === 'ClassExpression' ||
      type === 'ClassMethod' ||
      type === 'ClassProperty' ||
      type === 'ClassPrivateMethod' ||
      type === 'ClassPrivateProperty' ||
      type === 'FunctionDeclaration'
    ) {
      return false;
    }
    currentPath = currentPath.parentPath;
  }
  return true;
}

function visitChunkStrings(chunksTree: any, visitor: (text: string) => boolean): boolean {
  if (chunksTree == null) {
    return false;
  }
  if (typeof chunksTree === 'string') {
    return visitor(chunksTree);
  }
  if (Array.isArray(chunksTree)) {
    for (const item of chunksTree) {
      if (visitChunkStrings(item, visitor)) {
        return true;
      }
    }
    return false;
  }
  if (chunksTree instanceof HsSourceNode || (chunksTree && Array.isArray(chunksTree.chunks))) {
    return visitChunkStrings(chunksTree.chunks, visitor);
  }
  return false;
}

function extractReferencedScopeVarNames(chunksTree: any): Set<string> {
  const names = new Set<string>();
  const pattern = /__hsScope\.vars\["([^"]+)"\]|__hsScope\.getValue\("([^"]+)"\)|hs_scope_get\(__hsScope,\s*"([^"]+)"\)/g;
  visitChunkStrings(chunksTree, (text) => {
    if (text.includes('__hsScope.vars["') || text.includes('hs_scope_get(') || text.includes('__hsScope.getValue("')) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const name = match[1] || match[2] || match[3];
        if (name) {
          names.add(name);
        }
      }
    }
    return false;
  });
  return names;
}

function isNonReferencedIdentifierPosition(node: any, parent: any): boolean {
  if (!parent) return false;
  if ((parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') && !parent.computed && parent.property === node) {
    return true;
  }
  if ((parent.type === 'ObjectProperty' || parent.type === 'ObjectMethod' || parent.type === 'ClassMethod' || parent.type === 'ClassProperty') && !parent.computed && parent.key === node) {
    return true;
  }
  if (parent.type === 'VariableDeclarator' && parent.id === node) {
    return true;
  }
  if (parent.type === 'AssignmentPattern' && parent.left === node) {
    return true;
  }
  if (parent.type === 'RestElement' && parent.argument === node) {
    return true;
  }
  if ((parent.type === 'FunctionExpression' || parent.type === 'ArrowFunctionExpression' || parent.type === 'FunctionDeclaration') && (parent.id === node || parent.params?.includes(node))) {
    return true;
  }
  return false;
}

function closureNeedsThisContext(
  node: FunctionExpression | ArrowFunctionExpression | FunctionDeclaration,
  state: TranspileState,
  bodyChunks: any
): boolean {
  if ((node as any)['_hsNeedsArenaOwnerThis'] === true) {
    return true;
  }
  const walk = (current: any, parent: any): boolean => {
    if (!current || typeof current !== 'object') {
      return false;
    }
    const type = current.type;
    if (!type) {
      return false;
    }
    // Skip TypeScript-only AST nodes
    if (type.startsWith('TS') && type !== 'TSAsExpression' && type !== 'TSTypeAssertion' && type !== 'TSNonNullExpression' && type !== 'TSSatisfiesExpression' && type !== 'TSParameterProperty') {
      return false;
    }
    if (type === 'ThisExpression' || type === 'Super') {
      return true;
    }
    if (type === 'CallExpression' && current.callee?.type === 'Identifier' && current.callee.name.startsWith('hs_native_')) {
      return true;
    }
    if (type === 'Identifier' && current.name === 'm' && !isNonReferencedIdentifierPosition(current, parent)) {
      return true;
    }
    // Nested non-arrow functions and classes have their own `this` binding
    if (
      current !== node &&
      (
        type === 'FunctionExpression' ||
        type === 'FunctionDeclaration' ||
        type === 'ClassMethod' ||
        type === 'ObjectMethod' ||
        type === 'ClassExpression' ||
        type === 'ClassDeclaration' ||
        type === 'ClassPrivateMethod'
      )
    ) {
      return false;
    }

    const keys = VISITOR_KEYS[type];
    if (!keys) {
      return false;
    }
    for (const key of keys) {
      const child = current[key];
      if (!child) continue;
      if (Array.isArray(child)) {
        for (const item of child) {
          if (walk(item, current)) {
            return true;
          }
        }
      } else if (typeof child === 'object' && child.type) {
        if (walk(child, current)) {
          return true;
        }
      }
    }
    return false;
  };

  if (walk(node, null)) {
    return true;
  }

  // Module-level initializers rewrite own-module accessors (`__hs_m_<mod>().x`) to
  // local `m.x` reads inside __hsModuleInit, so those closures need the module `m`.
  if (isInsideModuleInit(state)) {
    const moduleName = state.file?.moduleName;
    const selfAccessor = moduleName && moduleName !== 'globalModule' ? `__hs_m_${moduleName}().` : '';
    return visitChunkStrings(bodyChunks, (text) =>
      (selfAccessor !== '' && text.includes(selfAccessor)) || /\bm\./.test(text)
    );
  }

  return false;
}

function findCorrectEnclosingFunction(state: TranspileState): NodePath | null {
  let currentPath = state.nodePath.getFunctionParent();

  // Traverse up the parentPath chain to find any kind of function scope
  while (currentPath) {

    // Check if the current path is a function (of any kind)
    if (currentPath.isFunctionExpression() || currentPath.isArrowFunctionExpression() || currentPath.isFunctionDeclaration() || currentPath.isClassMethod()) {
      return currentPath;
    }

    // Move up to the parent node
    currentPath = currentPath.getFunctionParent();
  }

  // If no enclosing function is found, return null
  return null;
}

// Helper function to check if an identifier is global
function isGlobalIdentifier(name: string): boolean {
  const globalObjects = ['Array', 'String', 'Boolean'];
  return globalObjects.includes(name);
}

/** Fast check using extra.isRoLongInteger or TypeScript type for inferred return types */
function resolveIsRoLongIntegerFromDeclaration(varName: string, state: TranspileState): boolean {
  // Use scope from the capturing identifier's path: getBinding walks UP the scope chain only,
  // so we must start from a scope that can see the declaration. For vars in nested blocks
  // (e.g. try block in class method), owningScopePath.scope cannot see child scopes.
  const binding = state.nodePath.scope.getBinding(varName);
  if (!binding?.path?.node) return false;
  const decl = binding.path.node;
  if (decl.type === 'VariableDeclarator') {
    const id = decl.id as any;
    const init = decl.init as any;
    if (
      id?.extra?.isRoLongInteger ||
      id?.typeAnnotation?.typeAnnotation?.typeName?.name === 'roLongInteger' ||
      (init?.type === 'TSAsExpression' &&
        init?.typeAnnotation?.type === 'TSTypeReference' &&
        init?.typeAnnotation?.typeName?.name === 'roLongInteger')
    ) {
      return true;
    }
    // Fallback: infer from init type (e.g. const runId = now() where now returns roLongInteger)
    if (init && (init as any).tsNode && state?.file?.typeChecker) {
      try {
        const initType = getCachedType(state.file.typeChecker, (init as any).tsNode);
        if (initType && isTypeRoLongInteger(initType, state)) return true;
      } catch {
        /* ignore */
      }
    }
    return false;
  }
  if (binding.kind === 'param') {
    const param = decl as any;
    const target = param?.type === 'AssignmentPattern' ? param.left : param;
    return !!(target?.extra?.isRoLongInteger);
  }
  return false;
}
function getNodePathOwnerForClosureVar(node: Identifier, state: TranspileState) {
  const owningScopePath = state.nodePath;
  let parent = owningScopePath.parentPath;
  while (parent) {
    if (parent.scope.hasOwnBinding(node.name)) {
      const binding = parent.scope.getOwnBinding(node.name);
      if (binding?.kind === 'param') {
        if (!parent.isFunction()) {
          //walk up to nearest function
          return parent.getFunctionParent();
        }
        return parent;
        //TODO potentially skip some other bindings in here
      } else {
        return parent.isFunction() ? parent : parent.getFunctionParent();
      }
    }
    parent = parent.parentPath;
  }
  return owningScopePath;
}
