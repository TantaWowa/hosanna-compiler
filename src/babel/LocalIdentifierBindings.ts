import { Binding, NodePath, Scope } from '@babel/traverse';
import { Identifier, Node, Program } from '@babel/types';
import { isAsyncAwaitEnabled } from './AsyncFunction-utils.js';
import { isIdentifierInTypePosition } from './BabelUtils.js';
import { isBrightScriptReservedWord } from './brs-utils.js';
import { TranspileState } from './TranspileState.js';

export interface LocalIdentifierBindingsAnalysis {
  byBinding: WeakMap<Binding, string>;
  byIdentifierNode: WeakMap<Node, string>;
}

const LOCAL_RENAME_PREFIX = 'hs_local_';

export function isNestedSynchronousFunctionDeclaration(
  path: NodePath | undefined,
  state?: TranspileState
): boolean {
  if (!path || !path.isFunctionDeclaration()) {
    return false;
  }
  const node = path.node;
  if (!node.id || node.async || node.generator) {
    return false;
  }
  const fnParent = path.getFunctionParent();
  if (!fnParent) {
    return false;
  }
  if (state && isAsyncAwaitEnabled(state) && (fnParent.node as { async?: boolean }).async === true) {
    return false;
  }
  return true;
}

function registerConstructorParamPropertyBindings(programPath: NodePath<Program>): void {
  programPath.traverse({
    ClassMethod(methodPath) {
      methodPath.node.params.forEach((param: any, i: number) => {
        if (param.type === 'TSParameterProperty') {
          let inner: any = methodPath.get(`params.${i}.parameter`);
          if (inner.node.type === 'AssignmentPattern') {
            inner = inner.get('left');
          }
          if (inner.node.type === 'Identifier' && !methodPath.scope.hasOwnBinding(inner.node.name)) {
            methodPath.scope.registerBinding('param', inner);
          }
        }
      });
    },
  });
}

function getOwnerFunctionPath(binding: Binding): NodePath | null {
  if (binding.scope.path.isProgram()) {
    return null;
  }
  if (binding.scope.path.isFunction()) {
    return binding.scope.path;
  }
  const fnScope = binding.scope.getFunctionParent();
  if (!fnScope || fnScope.path.isProgram()) {
    return null;
  }
  return fnScope.path;
}

function allocateSafeLocalName(
  originalName: string,
  usedLowerNames: Set<string>,
  reservedLowerNames: Set<string>
): string {
  const base = `${LOCAL_RENAME_PREFIX}${originalName}`;
  const baseLower = base.toLowerCase();
  if (!usedLowerNames.has(baseLower) && !reservedLowerNames.has(baseLower)) {
    usedLowerNames.add(baseLower);
    return base;
  }
  let suffix = 2;
  while (true) {
    const candidate = `${base}_${suffix}`;
    const candidateLower = candidate.toLowerCase();
    if (!usedLowerNames.has(candidateLower) && !reservedLowerNames.has(candidateLower)) {
      usedLowerNames.add(candidateLower);
      return candidate;
    }
    suffix++;
  }
}

export function analyzeLocalIdentifierBindings(
  programPath: NodePath<Program>,
  state: TranspileState
): LocalIdentifierBindingsAnalysis {
  registerConstructorParamPropertyBindings(programPath);

  const analysis: LocalIdentifierBindingsAnalysis = {
    byBinding: new WeakMap(),
    byIdentifierNode: new WeakMap(),
  };

  const asyncEnabled = isAsyncAwaitEnabled(state);
  const visitedScopes = new Set<Scope>();
  const bindingsByOwner = new Map<NodePath, Binding[]>();
  const ownerOrder: NodePath[] = [];

  const collectScope = (scope: Scope) => {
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
      const ownerFnPath = getOwnerFunctionPath(binding);
      if (!ownerFnPath) {
        continue;
      }
      // Preserve opt-in async-lowered body contracts (HS-1027 / HS-1155).
      if (asyncEnabled && (ownerFnPath.node as { async?: boolean }).async === true) {
        continue;
      }
      let list = bindingsByOwner.get(ownerFnPath);
      if (!list) {
        list = [];
        bindingsByOwner.set(ownerFnPath, list);
        ownerOrder.push(ownerFnPath);
      }
      list.push(binding);
    }
  };

  collectScope(programPath.scope);
  programPath.traverse({
    Scopable(path) {
      collectScope(path.scope);
    },
    CallExpression(path) {
      // Inline BrightScript can add locals that Babel cannot see. Include
      // enclosing functions in case a callback is emitted in its caller.
      if (path.node.callee.type !== 'Identifier' || path.node.callee.name !== 'hs_native_roku') return;
      for (let owner = path.getFunctionParent(); owner; owner = owner.getFunctionParent()) {
        owner.setData('unsafeTruthyCall', true);
      }
    },
  });

  // Track claimed lowercase -> original spelling and allocated rename names per
  // function so outer functions propagate into nested functions (preventing
  // case-only collisions inside shared __hsScope.vars AAs).
  const claimedLowerByOwner = new Map<NodePath, Map<string, string>>();
  const allocatedLowerByOwner = new Map<NodePath, Set<string>>();

  for (const ownerFnPath of ownerOrder) {
    const bindings = bindingsByOwner.get(ownerFnPath)!;

    // Seed claimedLowerToOrig and usedLowerNames from enclosing functions so a
    // nested closure defining `Item` when an enclosing function defines `item`
    // gets a distinct BrightScript name and __hsScope.vars key.
    const claimedLowerToOrig = new Map<string, string>();
    const usedLowerNames = new Set<string>();
    let parentFn = ownerFnPath.getFunctionParent();
    while (parentFn) {
      const parentClaimed = claimedLowerByOwner.get(parentFn);
      if (parentClaimed) {
        for (const [lower, orig] of parentClaimed.entries()) {
          if (!claimedLowerToOrig.has(lower)) {
            claimedLowerToOrig.set(lower, orig);
          }
        }
      }
      const parentAllocated = allocatedLowerByOwner.get(parentFn);
      if (parentAllocated) {
        for (const lower of parentAllocated) {
          usedLowerNames.add(lower);
        }
      }
      parentFn = parentFn.getFunctionParent();
    }

    const allDeclaredLower = new Set<string>();
    for (const binding of bindings) {
      allDeclaredLower.add(binding.identifier.name.toLowerCase());
    }
    // Direct truthiness checks cannot call the helper if any block shares
    // its name. BrightScript locals are function-scoped and case-insensitive.
    if (allDeclaredLower.has('hs_truthy')) ownerFnPath.setData('unsafeTruthyCall', true);

    const allocatedLower = new Set<string>();

    for (const binding of bindings) {
      const orig = binding.identifier.name;
      const lower = orig.toLowerCase();
      const existingOrig = claimedLowerToOrig.get(lower);
      const needsRename =
        isBrightScriptReservedWord(orig) ||
        lower === 'getinterface' || // Native typeof-string guards call this built-in.
        (existingOrig !== undefined && existingOrig !== orig);

      let emittedName: string;
      if (needsRename) {
        emittedName = allocateSafeLocalName(orig, usedLowerNames, allDeclaredLower);
        allocatedLower.add(emittedName.toLowerCase());
      } else {
        emittedName = orig;
        usedLowerNames.add(lower);
        if (existingOrig === undefined) {
          claimedLowerToOrig.set(lower, orig);
        }
      }

      if (emittedName !== orig) {
        analysis.byBinding.set(binding, emittedName);
        analysis.byIdentifierNode.set(binding.identifier, emittedName);
        (binding.identifier as any)['_hsEmittedLocalName'] = emittedName;
      }
    }

    claimedLowerByOwner.set(ownerFnPath, claimedLowerToOrig);
    allocatedLowerByOwner.set(ownerFnPath, allocatedLower);
  }

  state.localIdentifierBindings = analysis;
  return analysis;
}

export function getEmittedLocalName(
  binding: Binding | undefined,
  state: TranspileState
): string {
  if (!binding) {
    return '';
  }
  return state.localIdentifierBindings?.byBinding.get(binding) ?? binding.identifier.name;
}

export function getEmittedLocalNameForNode(
  node: Identifier | undefined,
  state?: TranspileState
): string {
  if (!node) {
    return '';
  }
  return (
    state?.localIdentifierBindings?.byIdentifierNode.get(node) ??
    (node as any)['_hsEmittedLocalName'] ??
    node.name
  );
}

/**
 * Returns true when an Identifier node represents a local binding or local
 * variable reference (as opposed to a non-computed member/object/class key,
 * declaration name at a public boundary, label, or type position).
 */
export function isLocalIdentifierPosition(node: Identifier, path: NodePath): boolean {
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
      return parent.key !== node || parent.computed === true;
    case 'ObjectMethod':
    case 'ClassProperty':
    case 'ClassMethod':
      return parent.key !== node || parent.computed === true;
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ClassDeclaration':
    case 'ClassExpression':
    case 'TSEnumDeclaration':
    case 'TSEnumMember':
      return parent.id !== node;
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

export function resolveLocalIdentifierName(node: Identifier, state: TranspileState): string {
  if (!state.localIdentifierBindings) {
    return node.name;
  }
  const direct = state.localIdentifierBindings.byIdentifierNode.get(node);
  if (direct) {
    return direct;
  }
  const path = state.nodePath;
  if (!path || !isLocalIdentifierPosition(node, path)) {
    return node.name;
  }
  const binding = path.scope?.getBinding(node.name);
  if (!binding) {
    return node.name;
  }
  return state.localIdentifierBindings.byBinding.get(binding) ?? node.name;
}
