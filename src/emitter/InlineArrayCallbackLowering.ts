import {
  VISITOR_KEYS, isArrowFunctionExpression, isArrowParameterDefault, isAssignmentExpression, isBlockStatement, isCallExpression,
  isIdentifier, isMemberExpression, isOptionalMemberExpression, isReturnStatement, isStatement,
  isVariableDeclaration,
  type ArrowFunctionExpression, type Binding, type CallExpression, type Expression, type Identifier,
  type MemberExpression, type Node, type NodePath, type OptionalCallExpression, type OptionalMemberExpression,
  type ReturnStatement,
} from '../ir/index.js';
import { EmissionNode } from '../interfaces.js';
import { getCachedType, isArrayType as isTsCheckerArrayType } from '../TypeUtils.js';
import {
  addTranspiledCodeBefore,
  chunks,
  createSourceNode,
  getTempVariableName,
  HsIndent,
  HsOutdent,
} from './EmitUtils.js';
import { HsSourceNode } from './HsSourceNode.js';
import { getLiveClosureBinding } from './LiveClosureBindings.js';
import { TranspileState } from './TranspileState.js';

export type InlineArrayMethod = 'map' | 'filter' | 'forEach';

export interface InlineArrayCallbackInfo {
  method: InlineArrayMethod;
  callback: ArrowFunctionExpression;
  hoistTarget: Node;
  arrVar: string;
  indexVar: string;
  resultVar: string | undefined;
  paramVars: Array<string | undefined>;
  renameByBinding: Map<Binding, string>;
  isExpressionStatement: boolean;
}

const INLINE_ARRAY_METHODS = new Set<string>(['map', 'filter', 'forEach']);

function isInsideAsyncFunction(path: NodePath): boolean {
  let current: NodePath | null = path.parentPath;
  while (current) {
    if (current.isFunction() && (current.node as { async?: boolean }).async) {
      return true;
    }
    current = current.parentPath;
  }
  return false;
}

function findInlineArrayHoistTarget(callPath: NodePath): Node | undefined {
  // Module-level initializers run once at startup and ModuleManager rewrites
  // `m.` prefixes on top-level declarations; only hoist inside functions/methods.
  if (!callPath.scope.getFunctionParent()) {
    return undefined;
  }

  let childPath: NodePath = callPath;
  let parentPath: NodePath | null = callPath.parentPath;

  while (parentPath) {
    if (isArrowParameterDefault(parentPath.node, parentPath.parent)) return parentPath.node;
    if (parentPath.isArrayExpression() && childPath.key !== 0 &&
      parentPath.node.elements.some(element => element?.type === 'SpreadElement')) {
      // Hoisting this loop would run the callback before earlier elements are copied.
      return undefined;
    }
    if (parentPath.isConditionalExpression()) {
      if (childPath !== parentPath.get('test')) {
        return undefined;
      }
    } else if (parentPath.isLogicalExpression()) {
      if (childPath !== parentPath.get('left')) {
        return undefined;
      }
    } else if (parentPath.isWhileStatement() || parentPath.isDoWhileStatement()) {
      if (childPath === parentPath.get('test')) {
        return undefined;
      }
    } else if (parentPath.isForStatement() || parentPath.isForInStatement() || parentPath.isForOfStatement()) {
      if (childPath !== parentPath.get('body')) {
        return undefined;
      }
    } else if (parentPath.isSwitchCase()) {
      if (childPath === parentPath.get('test')) {
        return undefined;
      }
    } else if (parentPath.isArrowFunctionExpression()) {
      if (!parentPath.get('body').isBlockStatement()) {
        return parentPath.node;
      }
      return undefined;
    } else if (parentPath.isClassProperty()) {
      return undefined;
    } else if (isStatement(parentPath.node)) {
      if (parentPath.isBlockStatement() || parentPath.isProgram()) {
        return undefined;
      }
      if (
        parentPath.isIfStatement() &&
        parentPath.parentPath?.isIfStatement() &&
        parentPath.parentPath.get('alternate') === parentPath
      ) {
        return undefined;
      }
      if (isVariableDeclaration(parentPath.node)) {
        if (parentPath.node.declarations.length > 1) {
          return undefined;
        }
        if (
          parentPath.parentPath?.isForStatement() &&
          parentPath.parentPath.get('init') === parentPath
        ) {
          return undefined;
        }
      }
      return parentPath.node;
    }

    childPath = parentPath;
    parentPath = parentPath.parentPath;
  }

  return undefined;
}

function containsOptionalChain(node: unknown): boolean {
  if (!node || typeof node !== 'object') {
    return false;
  }
  const astNode = node as { type?: string; [key: string]: unknown };
  const type = astNode.type;
  if (!type) {
    return false;
  }
  if (type === 'OptionalCallExpression' || type === 'OptionalMemberExpression') {
    return true;
  }
  const keys = VISITOR_KEYS[type];
  if (!keys) {
    return false;
  }
  for (let i = 0; i < keys.length; i++) {
    const child = astNode[keys[i]];
    if (!child) continue;
    if (Array.isArray(child)) {
      for (let j = 0; j < child.length; j++) {
        if (containsOptionalChain(child[j])) {
          return true;
        }
      }
    } else if (typeof child === 'object' && (child as { type?: string }).type) {
      if (containsOptionalChain(child)) {
        return true;
      }
    }
  }
  return false;
}

function isSimpleForEachConciseBody(body: Expression): boolean {
  if (containsOptionalChain(body)) {
    return false;
  }
  return isAssignmentExpression(body) || isCallExpression(body);
}

interface BodyValidationResult {
  valid: boolean;
  localVarIds: Identifier[];
}

function validateInlineCallbackBody(
  cb: ArrowFunctionExpression,
  method: InlineArrayMethod
): BodyValidationResult {
  const localVarIds: Identifier[] = [];

  if (isBlockStatement(cb.body)) {
    const stmts = cb.body.body;
    if (method === 'map' || method === 'filter') {
      if (stmts.length === 0) {
        return { valid: false, localVarIds };
      }
      const lastStmt = stmts[stmts.length - 1];
      if (!isReturnStatement(lastStmt) || !lastStmt.argument) {
        return { valid: false, localVarIds };
      }
    }
  } else if (method === 'forEach' && !isSimpleForEachConciseBody(cb.body)) {
    return { valid: false, localVarIds };
  }

  const trailingReturn: ReturnStatement | undefined =
    isBlockStatement(cb.body) &&
    (method === 'map' || method === 'filter') &&
    cb.body.body.length > 0 &&
    isReturnStatement(cb.body.body[cb.body.body.length - 1])
      ? (cb.body.body[cb.body.body.length - 1] as ReturnStatement)
      : undefined;

  let valid = true;

  const walk = (current: unknown): void => {
    if (!valid || !current || typeof current !== 'object') {
      return;
    }
    const astNode = current as Node;
    const type = astNode.type;
    if (!type) {
      return;
    }
    if (
      type.startsWith('TS') &&
      type !== 'TSAsExpression' &&
      type !== 'TSTypeAssertion' &&
      type !== 'TSNonNullExpression' &&
      type !== 'TSSatisfiesExpression'
    ) {
      return;
    }

    // Keep v1 lowering sound: skip nested functions/closures, async/generators,
    // try/catch blocks, and non-trailing returns.
    if (
      type === 'ArrowFunctionExpression' ||
      type === 'FunctionExpression' ||
      type === 'FunctionDeclaration' ||
      type === 'ObjectMethod' ||
      type === 'ClassMethod' ||
      type === 'ClassPrivateMethod' ||
      type === 'ClassDeclaration' ||
      type === 'ClassExpression' ||
      type === 'AwaitExpression' ||
      type === 'YieldExpression' ||
      type === 'TryStatement' ||
      type === 'ThrowStatement' ||
      type === 'ForInStatement' ||
      type === 'ForOfStatement' ||
      type === 'Super'
    ) {
      valid = false;
      return;
    }

    if (type === 'ReturnStatement') {
      if (astNode !== trailingReturn) {
        valid = false;
        return;
      }
    }

    if (type === 'VariableDeclarator') {
      const id = astNode.id as Node | undefined;
      if (!id || !isIdentifier(id)) {
        valid = false;
        return;
      }
      localVarIds.push(id);
    }

    const keys = VISITOR_KEYS[type];
    if (!keys) {
      return;
    }
    for (let i = 0; i < keys.length; i++) {
      const child = astNode[keys[i]];
      if (!child) continue;
      if (Array.isArray(child)) {
        for (let j = 0; j < child.length; j++) {
          walk(child[j]);
        }
      } else if (typeof child === 'object' && (child as { type?: string }).type) {
        walk(child);
      }
    }
  };

  walk(cb.body);

  return { valid, localVarIds };
}

function hasOuterLocalWrite(cbPath: NodePath<ArrowFunctionExpression>): boolean {
  const cbScope = cbPath.scope;
  let writesOuter = false;

  cbPath.traverse({
    AssignmentExpression(assignPath) {
      if (writesOuter) return;
      const left = assignPath.node.left;
      if (isIdentifier(left)) {
        const binding = assignPath.scope.getBinding(left.name);
        if (binding && binding.scope.getFunctionParent() !== cbScope) {
          writesOuter = true;
        }
      }
    },
    UpdateExpression(updatePath) {
      if (writesOuter) return;
      const arg = updatePath.node.argument;
      if (isIdentifier(arg)) {
        const binding = updatePath.scope.getBinding(arg.name);
        if (binding && binding.scope.getFunctionParent() !== cbScope) {
          writesOuter = true;
        }
      }
    },
  });

  return writesOuter;
}

export function onInlineArrayCallEnter(
  node: (CallExpression | OptionalCallExpression) & EmissionNode,
  state: TranspileState
): void {
  if (state.suppressDiagnosticsDepth > 0) {
    return;
  }

  const callee = node.callee;
  if (!isMemberExpression(callee) && !isOptionalMemberExpression(callee)) {
    return;
  }
  if ((callee as MemberExpression | OptionalMemberExpression).computed) {
    return;
  }
  const property = (callee as MemberExpression | OptionalMemberExpression).property;
  if (!isIdentifier(property) || !INLINE_ARRAY_METHODS.has(property.name)) {
    return;
  }

  if (node.arguments.length !== 1) {
    return;
  }
  const arg0 = node.arguments[0];
  if (!isArrowFunctionExpression(arg0)) {
    return;
  }
  const cb = arg0 as ArrowFunctionExpression & EmissionNode;
  if (cb.async || cb.generator || cb.params.length > 3) {
    return;
  }
  for (let i = 0; i < cb.params.length; i++) {
    if (!isIdentifier(cb.params[i])) {
      return;
    }
  }

  const receiverNode = (callee as MemberExpression | OptionalMemberExpression).object as EmissionNode;
  if (!receiverNode?.tsNode) {
    return;
  }
  const checker = state.file.typeChecker;
  const receiverType = getCachedType(checker, receiverNode.tsNode);
  if (!isTsCheckerArrayType(receiverType, checker)) {
    return;
  }

  const callPath = state.nodePath;
  if (!callPath || isInsideAsyncFunction(callPath)) {
    return;
  }

  const hoistTarget = findInlineArrayHoistTarget(callPath);
  if (!hoistTarget) {
    return;
  }

  const method = property.name as InlineArrayMethod;
  const validation = validateInlineCallbackBody(cb, method);
  if (!validation.valid) {
    return;
  }

  const cbPath = callPath.get('arguments')[0] as NodePath<ArrowFunctionExpression>;
  if (!cbPath || !cbPath.scope) {
    return;
  }
  if (hasOuterLocalWrite(cbPath)) {
    return;
  }

  const renameByBinding = new Map<Binding, string>();
  const paramVars: Array<string | undefined> = [];

  for (let i = 0; i < cb.params.length; i++) {
    const paramId = cb.params[i] as Identifier;
    const binding = cbPath.scope.getBinding(paramId.name);
    if (!binding || getLiveClosureBinding(binding, state)) {
      return;
    }
    const tempName = getTempVariableName();
    renameByBinding.set(binding, tempName);
    paramVars.push(tempName);
  }

  // Also rename every local let/const declared inside the callback block so
  // BrightScript function-level scoping cannot collide with outer locals.
  for (let i = 0; i < validation.localVarIds.length; i++) {
    const localId = validation.localVarIds[i];
    const binding = cbPath.scope.getBinding(localId.name);
    if (binding && getLiveClosureBinding(binding, state)) {
      return;
    }
    if (binding && !renameByBinding.has(binding)) {
      renameByBinding.set(binding, getTempVariableName());
    }
  }

  // Also catch block-scoped local bindings inside nested if/for blocks within cb.
  if (validation.localVarIds.length > 0) {
    let allResolved = true;
    cbPath.traverse({
      VariableDeclarator(declPath) {
        const id = declPath.node.id;
        if (!isIdentifier(id)) {
          allResolved = false;
          return;
        }
        const binding = declPath.scope.getBinding(id.name);
        if (!binding || getLiveClosureBinding(binding, state)) {
          allResolved = false;
          return;
        }
        if (!renameByBinding.has(binding)) {
          renameByBinding.set(binding, getTempVariableName());
        }
      },
    });
    if (!allResolved) {
      return;
    }
  }

  const arrVar = getTempVariableName();
  const indexVar = getTempVariableName();
  const resultVar = method === 'forEach' ? undefined : getTempVariableName();
  const isExpressionStatement = Boolean(callPath.parentPath?.isExpressionStatement());

  const info: InlineArrayCallbackInfo = {
    method,
    callback: cb,
    hoistTarget,
    arrVar,
    indexVar,
    resultVar,
    paramVars,
    renameByBinding,
    isExpressionStatement,
  };

  (node as any)['_hsInlineArrayCall'] = info;
  (cb as any)['_hsInlineArrayCallback'] = info;
}

export function lookupInlineArrayCallbackRename(
  node: Identifier,
  path: NodePath,
  state: TranspileState
): string | undefined {
  const stack = state.inlineArrayCallbackStack;
  if (!stack || stack.length === 0) {
    return undefined;
  }

  const parent = path.parent;
  if (parent) {
    if (
      (parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') &&
      !parent.computed &&
      parent.property === node
    ) {
      return undefined;
    }
    if (parent.type === 'ObjectProperty' && !parent.computed && parent.key === node) {
      return undefined;
    }
    if (
      (parent.type === 'ObjectMethod' || parent.type === 'ClassProperty' || parent.type === 'ClassMethod') &&
      !(parent as { computed?: boolean }).computed &&
      (parent as { key?: Node }).key === node
    ) {
      return undefined;
    }
    if (
      (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') &&
      (parent as { label?: Node }).label === node
    ) {
      return undefined;
    }
  }

  const binding = node.binding;
  if (!binding) {
    return undefined;
  }

  for (let i = stack.length - 1; i >= 0; i--) {
    const renamed = stack[i].renameByBinding.get(binding);
    if (renamed !== undefined) {
      return renamed;
    }
  }

  return undefined;
}

export function resolveInlineArrayCallbackName(
  varName: string,
  path: NodePath,
  state: TranspileState
): string {
  const stack = state.inlineArrayCallbackStack;
  if (!stack || stack.length === 0) {
    return varName;
  }
  const binding = path.scope.getBinding(varName);
  if (!binding) {
    return varName;
  }
  for (let i = stack.length - 1; i >= 0; i--) {
    const renamed = stack[i].renameByBinding.get(binding);
    if (renamed !== undefined) {
      return renamed;
    }
  }
  return varName;
}

export function getEffectiveFunctionScope(path: NodePath, state: TranspileState) {
  let scope = path.scope.getFunctionParent();
  if (!state.inlineArrayCallbackStack || state.inlineArrayCallbackStack.length === 0) {
    return scope;
  }
  while (scope && (scope.block as any)?.['_hsInlineArrayCallback']) {
    scope = scope.parent?.getFunctionParent() ?? null;
  }
  return scope;
}

export function renderInlineArrayCall(
  node: (CallExpression | OptionalCallExpression) & EmissionNode,
  state: TranspileState
): HsSourceNode | undefined {
  const info = (node as any)['_hsInlineArrayCall'] as InlineArrayCallbackInfo | undefined;
  if (!info) {
    return undefined;
  }

  const { method, callback, hoistTarget, arrVar, indexVar, resultVar, paramVars, isExpressionStatement } = info;
  const receiver = (node.callee as MemberExpression | OptionalMemberExpression).object;
  const nl = state.newline;

  const loopBodyChunks: any[] = [];

  if (paramVars[0]) {
    loopBodyChunks.push(`${paramVars[0]} = ${arrVar}[${indexVar}]`, nl);
  }
  if (paramVars[1]) {
    loopBodyChunks.push(`${paramVars[1]} = ${indexVar}`, nl);
  }
  if (paramVars[2]) {
    loopBodyChunks.push(`${paramVars[2]} = ${arrVar}`, nl);
  }

  const cbPrelude = (callback as any).transpiledCodeBefore as any[] | undefined;
  if (cbPrelude && cbPrelude.length > 0) {
    loopBodyChunks.push(...cbPrelude);
    delete (callback as any).transpiledCodeBefore;
  }

  if (isBlockStatement(callback.body)) {
    const stmts = callback.body.body;
    if (method === 'forEach') {
      for (let i = 0; i < stmts.length; i++) {
        loopBodyChunks.push(chunks(stmts[i]), nl);
      }
    } else {
      for (let i = 0; i < stmts.length - 1; i++) {
        loopBodyChunks.push(chunks(stmts[i]), nl);
      }
      const lastReturn = stmts[stmts.length - 1] as ReturnStatement;
      const returnPrelude = (lastReturn as any).transpiledCodeBefore as any[] | undefined;
      if (returnPrelude && returnPrelude.length > 0) {
        loopBodyChunks.push(...returnPrelude);
        delete (lastReturn as any).transpiledCodeBefore;
      }
      if (method === 'map') {
        loopBodyChunks.push(`${resultVar}.push(`, chunks(lastReturn.argument!), ')', nl);
      } else {
        loopBodyChunks.push(
          'if hs_truthy(',
          chunks(lastReturn.argument!),
          `) then ${resultVar}.push(${arrVar}[${indexVar}])`,
          nl
        );
      }
    }
  } else {
    if (method === 'map') {
      loopBodyChunks.push(`${resultVar}.push(`, chunks(callback.body), ')', nl);
    } else if (method === 'filter') {
      loopBodyChunks.push(
        'if hs_truthy(',
        chunks(callback.body),
        `) then ${resultVar}.push(${arrVar}[${indexVar}])`,
        nl
      );
    } else {
      loopBodyChunks.push(chunks(callback.body), nl);
    }
  }

  const loopChunks: any[] = [
    `${arrVar} = `,
    chunks(receiver),
    nl,
    `if ${arrVar} <> invalid`,
    nl,
    HsIndent,
    ...(resultVar ? [`${resultVar} = []`, nl] : []),
    `for ${indexVar} = 0 to ${arrVar}.count() - 1`,
    nl,
    HsIndent,
    ...loopBodyChunks,
    HsOutdent,
    'end for',
    nl,
    HsOutdent,
    ...(resultVar ? ['else', nl, HsIndent, `${resultVar} = invalid`, nl, HsOutdent] : []),
    'end if',
    nl,
  ];

  if (isExpressionStatement) {
    // Clear illegal-chain marker so ExpressionStatement does not prepend `tmp = `
    // before the emitted statement block.
    const exprStmt = state.expressionStack[state.expressionStack.length - 1];
    if (exprStmt) {
      (exprStmt as any)['hasIllegalChain'] = false;
    }
    return createSourceNode(node, loopChunks);
  }

  addTranspiledCodeBefore(hoistTarget, loopChunks);
  return createSourceNode(node, resultVar ?? 'invalid');
}
