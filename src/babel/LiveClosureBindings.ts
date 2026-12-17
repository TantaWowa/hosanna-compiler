import { Binding, NodePath, Scope } from '@babel/traverse';
import {
  BlockStatement,
  Identifier,
  isBlockStatement,
  isIdentifier,
  Node,
  Program,
} from '@babel/types';
import { isAsyncAwaitEnabled, willLowerAsyncFunction } from './AsyncFunction-utils.js';
import { isIdentifierInTypePosition } from './BabelUtils.js';
import { getEmittedLocalName, isNestedSynchronousFunctionDeclaration } from './LocalIdentifierBindings.js';
import { TranspileState } from './TranspileState.js';
import { getUpdateStatementContextPath, unwrapUpdateArgument } from './UpdateExpression-utils.js';

export interface LiveBindingInfo {
  name: string;
  /** Safe BrightScript identifier emitted for this binding (mangled if reserved or case-colliding). */
  emittedName: string;
  /** Local BrightScript variable holding the `{ v: ... }` cell AA. */
  localName: string;
  ownerFunctionNode: Node;
  needsPreInit: boolean;
  preInitBlock?: BlockStatement;
  isParam: boolean;
  isRoLongInteger: boolean;
}

export interface LiveClosureBindingsAnalysis {
  bindings: WeakMap<Binding, LiveBindingInfo>;
  preInitByBlock: WeakMap<BlockStatement, string[]>;
  boxedParamsByFunction: WeakMap<Node, LiveBindingInfo[]>;
}

export function getBindingOwnerFunctionScope(binding: Binding): Scope | null {
  if (binding.scope.path.isFunction()) {
    return binding.scope;
  }
  const fnScope = binding.scope.getFunctionParent();
  if (!fnScope || fnScope.path.isProgram()) {
    return null;
  }
  return fnScope;
}

function getBindingOwnerFunctionPath(binding: Binding): NodePath | null {
  return getBindingOwnerFunctionScope(binding)?.path ?? null;
}

function getPathFunctionPath(path: NodePath): NodePath | null {
  if (path.isFunction()) {
    return path;
  }
  const fnScope = path.scope.getFunctionParent();
  if (!fnScope || fnScope.path.isProgram()) {
    return null;
  }
  return fnScope.path;
}

function findOutermostClosureInsideOwner(
  usePath: NodePath,
  ownerFnPath: NodePath
): { closurePath: NodePath; crossesAsync: boolean } | null {
  let outermost: NodePath | null = null;
  let crossesAsync = false;
  let current: NodePath | null = usePath;
  while (current && current !== ownerFnPath) {
    if (current.isFunction()) {
      outermost = current;
      if ((current.node as { async?: boolean }).async === true) {
        crossesAsync = true;
      }
    }
    current = current.parentPath;
  }
  if (!outermost) {
    return null;
  }
  return { closurePath: outermost, crossesAsync };
}

function getBindingDeclaratorPath(binding: Binding): NodePath | null {
  if (binding.kind === 'param') {
    return null;
  }
  if (binding.path.isFunctionDeclaration()) {
    return binding.path;
  }
  if (binding.path.isVariableDeclarator()) {
    return binding.path;
  }
  return binding.path.findParent((p) => p.isVariableDeclarator()) ?? null;
}

function getEffectiveClosureCreationStart(
  closurePath: NodePath,
  binding: Binding,
  state: TranspileState
): number {
  if (isNestedSynchronousFunctionDeclaration(closurePath, state)) {
    // Hoisted FunctionDeclarations in the same statement list initialize in source order;
    // against any other declaration (or another block), a hoisted declaration initializes at
    // the start of its enclosing block.
    if (binding.path.isFunctionDeclaration() && binding.path.parentPath === closurePath.parentPath) {
      return closurePath.node.start ?? Infinity;
    }
    return closurePath.parentPath?.node.start ?? (closurePath.node.start ?? Infinity);
  }
  return closurePath.node.start ?? Infinity;
}

function isSameDeclaratorCapture(binding: Binding, closurePath: NodePath): boolean {
  const declaratorPath = getBindingDeclaratorPath(binding);
  if (!declaratorPath || !declaratorPath.isVariableDeclarator()) {
    return false;
  }
  const initNode = declaratorPath.node.init;
  if (!initNode) {
    return false;
  }
  let p: NodePath | null = closurePath;
  while (p) {
    if (p.node === initNode) {
      return true;
    }
    p = p.parentPath;
  }
  return false;
}

function isForXLoopBinding(binding: Binding): boolean {
  const declPath = getBindingDeclaratorPath(binding);
  if (!declPath || !declPath.isVariableDeclarator()) {
    return false;
  }
  const varDeclPath = declPath.parentPath;
  if (!varDeclPath || !varDeclPath.isVariableDeclaration()) {
    return false;
  }
  const loopPath = varDeclPath.parentPath;
  if (!loopPath) {
    return false;
  }
  return (
    (loopPath.isForOfStatement() && loopPath.node.left === varDeclPath.node) ||
    (loopPath.isForInStatement() && loopPath.node.left === varDeclPath.node)
  );
}

function isForLoopInitOnlyMutatedInUpdate(binding: Binding): boolean {
  const declPath = getBindingDeclaratorPath(binding);
  if (!declPath || !declPath.isVariableDeclarator()) {
    return false;
  }
  const varDeclPath = declPath.parentPath;
  if (!varDeclPath || !varDeclPath.isVariableDeclaration() || varDeclPath.node.kind !== 'let') {
    return false;
  }
  const forPath = varDeclPath.parentPath;
  if (!forPath || !forPath.isForStatement() || forPath.node.init !== varDeclPath.node) {
    return false;
  }
  const updateNode = forPath.node.update;
  if (!updateNode) {
    return false;
  }
  return (
    binding.constantViolations.length > 0 &&
    binding.constantViolations.every((violation) => {
      let p: NodePath | null = violation;
      while (p) {
        if (p.node === updateNode) {
          return true;
        }
        if (p === forPath) {
          return false;
        }
        p = p.parentPath;
      }
      return false;
    })
  );
}

function isInsideLoopWithinOwner(path: NodePath, ownerFnPath: NodePath): boolean {
  let current: NodePath | null = path.parentPath;
  while (current && current !== ownerFnPath) {
    if (
      current.isForStatement() ||
      current.isWhileStatement() ||
      current.isDoWhileStatement() ||
      current.isForInStatement() ||
      current.isForOfStatement()
    ) {
      return true;
    }
    current = current.parentPath;
  }
  return false;
}

function resolvePreInitBlock(binding: Binding): BlockStatement | undefined {
  const scopeBlock = binding.scope.block;
  if (isBlockStatement(scopeBlock)) {
    return scopeBlock;
  }
  if (scopeBlock && 'body' in scopeBlock && isBlockStatement((scopeBlock as { body?: Node }).body)) {
    return (scopeBlock as { body: BlockStatement }).body;
  }
  return undefined;
}

function isBindingRoLongInteger(binding: Binding): boolean {
  const id = binding.identifier as Identifier & { extra?: { isRoLongInteger?: boolean } };
  return Boolean(id?.extra?.isRoLongInteger);
}

function hasLocalValuePositionUpdate(binding: Binding, ownerFnPath: NodePath): boolean {
  for (const violationPath of binding.constantViolations) {
    if (!violationPath.isUpdateExpression()) {
      continue;
    }
    const arg = unwrapUpdateArgument(violationPath.node);
    if (!isIdentifier(arg) || arg.name !== binding.identifier.name) {
      continue;
    }
    if (getUpdateStatementContextPath(violationPath)) {
      continue;
    }
    if (getPathFunctionPath(violationPath) === ownerFnPath) {
      return true;
    }
  }
  return false;
}

export function analyzeLiveClosureBindings(
  programPath: NodePath<Program>,
  state: TranspileState
): LiveClosureBindingsAnalysis {
  const analysis: LiveClosureBindingsAnalysis = {
    bindings: new WeakMap(),
    preInitByBlock: new WeakMap(),
    boxedParamsByFunction: new WeakMap(),
  };
  const asyncEnabled = isAsyncAwaitEnabled(state);
  const visitedScopes = new Set<Scope>();

  const inspectScope = (scope: Scope) => {
    if (!scope || visitedScopes.has(scope)) {
      return;
    }
    visitedScopes.add(scope);

    for (const binding of Object.values(scope.bindings)) {
      if (binding.kind === 'module') {
        continue;
      }
      if (binding.kind === 'hoisted' && !isNestedSynchronousFunctionDeclaration(binding.path, state)) {
        continue;
      }
      // CatchClause params do not have a VariableDeclarator and cannot be mutated before capture
      // without being explicitly handled; skip CatchClause unless normal local/param.
      if (binding.scope.path.isCatchClause()) {
        continue;
      }

      const ownerFnPath = getBindingOwnerFunctionPath(binding);
      if (!ownerFnPath) {
        continue;
      }

      if (isForXLoopBinding(binding)) {
        continue;
      }

      const isAsyncOwner = asyncEnabled && (ownerFnPath.node as { async?: boolean }).async === true;
      // Preserve opt-in async-lowered body contracts (HS-1023 / HS-1155).
      // Async-lowered functions already hoist locals onto __hsAsyncState, so only
      // fast-path (no-await) async functions need a local cell for value-position updates.
      const hasLocalValueUpdate = (!isAsyncOwner || !willLowerAsyncFunction(ownerFnPath.node))
        && hasLocalValuePositionUpdate(binding, ownerFnPath);
      if (isAsyncOwner && !hasLocalValueUpdate) {
        continue;
      }

      const validCapturingClosures: NodePath[] = [];
      let hasWriteInClosure = false;

      if (!isAsyncOwner) {
        const recordUsage = (usePath: NodePath, isWrite: boolean) => {
          if (usePath.isIdentifier() && isIdentifierInTypePosition(usePath as any)) {
            return;
          }
          const useFnPath = getPathFunctionPath(usePath);
          if (!useFnPath || useFnPath === ownerFnPath) {
            return;
          }
          const info = findOutermostClosureInsideOwner(usePath, ownerFnPath);
          if (!info) {
            return;
          }
          if (asyncEnabled && info.crossesAsync) {
            return;
          }
          if (isSameDeclaratorCapture(binding, info.closurePath)) {
            return;
          }
          validCapturingClosures.push(info.closurePath);
          if (isWrite) {
            hasWriteInClosure = true;
          }
        };

        for (const refPath of binding.referencePaths) {
          recordUsage(refPath, false);
        }
        for (const violationPath of binding.constantViolations) {
          recordUsage(violationPath, true);
        }
      }

      if (validCapturingClosures.length === 0 && !hasLocalValueUpdate) {
        continue;
      }

      // Preserve per-iteration capture semantics and zero-alloc render arenas for `for (let i = 0; i < N; i++)`.
      if (!hasLocalValueUpdate && isForLoopInitOnlyMutatedInUpdate(binding)) {
        continue;
      }

      let isForwardReferenced = false;
      if (validCapturingClosures.length > 0) {
        const minClosureStart = validCapturingClosures.reduce(
          (min, p) => Math.min(min, getEffectiveClosureCreationStart(p, binding, state)),
          Infinity
        );

        let hasLiveOwnerWrite = false;
        for (const violationPath of binding.constantViolations) {
          const violationFnPath = getPathFunctionPath(violationPath);
          if (violationFnPath !== ownerFnPath) {
            continue;
          }
          const violationEnd = violationPath.node.end ?? Infinity;
          if (violationEnd >= minClosureStart || isInsideLoopWithinOwner(violationPath, ownerFnPath)) {
            hasLiveOwnerWrite = true;
            break;
          }
        }

        const declPath = getBindingDeclaratorPath(binding);
        const declEnd = declPath?.node.end ?? 0;
        isForwardReferenced = Boolean(
          declPath &&
          validCapturingClosures.some(
            (closurePath) => getEffectiveClosureCreationStart(closurePath, binding, state) < declEnd
          )
        );

        if (!hasWriteInClosure && !hasLiveOwnerWrite && !isForwardReferenced && !hasLocalValueUpdate) {
          continue;
        }
      }

      const preInitBlock = isForwardReferenced ? resolvePreInitBlock(binding) : undefined;
      const needsPreInit = Boolean(isForwardReferenced && preInitBlock);
      const isParam = binding.kind === 'param';
      const isRoLongInteger = isBindingRoLongInteger(binding);
      const emittedName = getEmittedLocalName(binding, state);
      const localName = isParam && isRoLongInteger
        ? `__hsCell_${emittedName}`
        : emittedName;

      const liveInfo: LiveBindingInfo = {
        name: binding.identifier.name,
        emittedName,
        localName,
        ownerFunctionNode: ownerFnPath.node,
        needsPreInit,
        preInitBlock,
        isParam,
        isRoLongInteger,
      };

      analysis.bindings.set(binding, liveInfo);

      if (needsPreInit && preInitBlock) {
        let list = analysis.preInitByBlock.get(preInitBlock);
        if (!list) {
          list = [];
          analysis.preInitByBlock.set(preInitBlock, list);
        }
        if (!list.includes(localName)) {
          list.push(localName);
        }
      }

      if (isParam) {
        let params = analysis.boxedParamsByFunction.get(ownerFnPath.node);
        if (!params) {
          params = [];
          analysis.boxedParamsByFunction.set(ownerFnPath.node, params);
        }
        params.push(liveInfo);
      }
    }
  };

  inspectScope(programPath.scope);
  programPath.traverse({
    Scopable(path) {
      inspectScope(path.scope);
    },
  });

  state.liveClosureBindings = analysis;
  return analysis;
}

export function getLiveClosureBinding(
  binding: Binding | undefined,
  state: TranspileState
): LiveBindingInfo | undefined {
  if (!binding || !state.liveClosureBindings) {
    return undefined;
  }
  return state.liveClosureBindings.bindings.get(binding);
}

export function getBlockLivePreInitVars(
  block: BlockStatement,
  state: TranspileState
): string[] {
  return state.liveClosureBindings?.preInitByBlock.get(block) ?? [];
}

export function getFunctionBoxedParams(
  fnNode: Node,
  state: TranspileState
): LiveBindingInfo[] {
  return state.liveClosureBindings?.boxedParamsByFunction.get(fnNode) ?? [];
}

/**
 * Returns true when an Identifier node reads or writes its lexical binding
 * (as opposed to declaring a binding, naming a property/key, or appearing in a type).
 */
export function isLiveBindingAccessPosition(node: Identifier, path: NodePath): boolean {
  if (isIdentifierInTypePosition(path as any)) {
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
      if (path.parentPath?.parentPath?.isObjectPattern()) {
        return parent.computed === true && parent.key === node;
      }
      if (parent.shorthand && parent.value === node) {
        return true;
      }
      return parent.value === node || (parent.computed === true && parent.key === node);
    case 'ObjectMethod':
    case 'ClassMethod':
    case 'ClassProperty':
      return parent.computed === true && parent.key === node;
    case 'VariableDeclarator':
      return parent.id !== node;
    case 'ObjectPattern':
    case 'ArrayPattern':
    case 'RestElement':
    case 'TSParameterProperty':
      return false;
    case 'AssignmentPattern':
      return parent.left !== node;
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
      return parent.id !== node && !(parent.params || []).includes(node);
    case 'CatchClause':
      return parent.param !== node;
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ExportSpecifier':
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'ClassDeclaration':
    case 'ClassExpression':
      return false;
    default:
      return true;
  }
}
