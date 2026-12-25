import {
  isIdentifier, isStringLiteral, isVariableDeclarator,
  type MemberExpression, type Node, type OptionalMemberExpression,
} from '../ir/index.js';
import { TranspileState } from './TranspileState';

const WRAPPER_NODE_TYPES = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSTypeAssertion',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
]);

function unwrapExpression(node: Node): Node {
  let current = node as Node & { expression?: Node };
  while (WRAPPER_NODE_TYPES.has(current.type) && current.expression) {
    current = current.expression as Node & { expression?: Node };
  }
  return current;
}

export function getBuildFlagName(node: Node): string | undefined {
  const current = unwrapExpression(node);
  if (!isIdentifier(current)) {
    return undefined;
  }
  return isBuildFlagName(current.name) ? current.name : undefined;
}

function isBuildFlagName(name: string): boolean {
  return name.length > 4 && name.startsWith('__') && name.endsWith('__');
}

function getMemberPropertyName(node: MemberExpression | OptionalMemberExpression): string | undefined {
  if (!node.computed && isIdentifier(node.property)) {
    return node.property.name;
  }
  if (node.computed && isStringLiteral(node.property)) {
    return node.property.value;
  }
  return undefined;
}

function isRuntimeGlobalObject(
  node: Node,
  state: TranspileState,
  visitedAliases = new Set<string>()
): boolean {
  const current = unwrapExpression(node);
  if (!isIdentifier(current)) {
    return false;
  }

  const binding = state.nodePath.scope.getBinding(current.name);
  if (current.name === 'globalThis' || current.name === 'global') {
    return !binding;
  }

  if (!binding?.constant || visitedAliases.has(current.name)) {
    return false;
  }

  const declaration = binding.path.node;
  if (!isVariableDeclarator(declaration) || !declaration.init) {
    return false;
  }

  visitedAliases.add(current.name);
  return isRuntimeGlobalObject(declaration.init, state, visitedAliases);
}

export function getRuntimeGlobalBuildFlagName(
  node: MemberExpression | OptionalMemberExpression,
  state: TranspileState
): string | undefined {
  const propertyName = getMemberPropertyName(node);
  if (!propertyName || !isBuildFlagName(propertyName)) {
    return undefined;
  }
  return isRuntimeGlobalObject(node.object, state) ? propertyName : undefined;
}
