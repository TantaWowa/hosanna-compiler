import type { MemberExpression, OptionalMemberExpression } from '@babel/types';
import type { Identifier } from '@babel/types';
import ts from 'typescript';
import { getCachedType } from '../TypeUtils.js';
import { isCalleeTypeOfInterface } from './CallExpression-utils.js';
import type { HSBabelNode } from '../interfaces.js';
import type { TranspileState } from './TranspileState.js';

const BRSNODE_INTERFACES = ['ISGROSGNode', 'IBrsNode'] as const;

/**
 * Returns true if the given MemberExpression or OptionalMemberExpression is
 * accessing a method (callable property) on an object typed as ISGROSGNode or
 * IBrsNode. Such access in typeof or comparison contexts can crash at runtime on Roku.
 */
export function isBrsNodeMethodAccess(
  node: MemberExpression | OptionalMemberExpression,
  state: TranspileState
): boolean {
  if (node.computed || node.property.type !== 'Identifier') {
    return false;
  }

  const objectNode = node.object as HSBabelNode;
  if (!objectNode?.tsNode) {
    return false;
  }

  const typeChecker = state.file.typeChecker;
  const objectType = getCachedType(typeChecker, objectNode.tsNode);
  const propertyName = (node.property as Identifier).name;
  const propertySymbol = objectType?.getProperty?.(propertyName);

  if (!propertySymbol) {
    return false;
  }

  const propertyType = typeChecker.getTypeOfSymbolAtLocation(propertySymbol, objectNode.tsNode);
  const isMethod = propertyType?.getCallSignatures?.()?.length > 0;

  if (!isMethod) {
    return false;
  }

  const symbol = objectType?.getSymbol?.();
  const className = symbol?.getName?.();
  if (className && state.classUtil.knownClasses.has(className)) {
    return false;
  }

  for (const iface of BRSNODE_INTERFACES) {
    if (!state.tsInfo.interfaces[iface]) {
      continue;
    }
    try {
      if (isCalleeTypeOfInterface(objectNode, iface, state)) {
        return true;
      }
    } catch {
      continue;
    }
  }

  return false;
}

/**
 * Required native methods are always present on their declared Roku object.
 * Reading the method itself as a value can crash on-device, so truthiness
 * guards may safely fold these accesses to true without evaluating the method
 * reference. Optional methods must retain their runtime presence check.
 */
export function isRequiredBrsNodeMethodAccess(
  node: MemberExpression | OptionalMemberExpression,
  state: TranspileState
): boolean {
  if (node.type === 'OptionalMemberExpression' || node.optional ||
      !isBrsNodeMethodAccess(node, state) || node.computed || node.property.type !== 'Identifier') {
    return false;
  }

  const objectNode = node.object as HSBabelNode;
  if (!objectNode?.tsNode) {
    return false;
  }

  const objectType = getCachedType(state.file.typeChecker, objectNode.tsNode);
  const propertySymbol = objectType?.getProperty?.((node.property as Identifier).name);
  return !!propertySymbol && (propertySymbol.flags & ts.SymbolFlags.Optional) === 0;
}
