import {
  isIdentifier, isOptionalMemberExpression, isRestElement,
  type MemberExpression, type NodePath, type OptionalMemberExpression,
} from '../ir/index.js';
import { EmissionNode } from '../interfaces.js';
import { createSourceNode, chunks } from './EmitUtils.js';
import { TranspileState } from './TranspileState.js';
import { HsSourceNode } from './HsSourceNode.js';
import ts from 'typescript';
import { getCachedType, isTsTypeStringLikeType } from '../TypeUtils.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { MAX_ROKU_SAFE_INT } from '../utils.js';

export class MemberExpressionHandler {
  private readonly length = new LengthMemberExpressionHandler();
  private readonly string = new StringMemberExpressionHandler();
  private readonly constructorAccess = new ClassConstructorExpressionHandler();
  private readonly constants = new NumberExpressionHandler();

  handleMemberExpression(
    node: (MemberExpression | OptionalMemberExpression) & EmissionNode,
    state: TranspileState,
    isMutation = false
  ) {
    const member = node as MemberExpression & EmissionNode;
    if (node.computed) {
      const indexed = this.string.processExpression(member, state);
      if (indexed) return indexed;
    } else if (isIdentifier(node.property, { name: 'length' })) {
      const length = this.length.processExpression(member, state, isMutation);
      if (length) return length;
    }
    if (isIdentifier(node.property) && (node.property.name === 'constructor' || node.property.name === 'name')) {
      const constructor = this.constructorAccess.processExpression(member, state);
      if (constructor) return constructor;
    }
    if (isIdentifier(node.object) && (node.object.name === 'Number' || node.object.name === 'Uint8Array')) {
      return this.constants.processExpression(member, state);
    }
    return undefined;
  }
}

abstract class BaseMemberExpressionHandler {
  abstract processExpression(
    node: MemberExpression & EmissionNode,
    state: TranspileState,
    isMutation?: boolean
  ): HsSourceNode | undefined;
}

type LengthReceiverKind = 'string' | 'array' | 'uint8array' | 'object' | 'dynamic';

interface LengthReceiverClassification {
  kind: LengthReceiverKind;
  nullable: boolean;
}

function isPureStringType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if ((type.flags & ts.TypeFlags.StringLike) !== 0) {
    return true;
  }
  if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
    const enumDecl = type.symbol.declarations?.[0];
    if (enumDecl && ts.isEnumDeclaration(enumDecl) && enumDecl.members.length > 0) {
      return enumDecl.members.every(member => {
        const memberType = getCachedType(checker, member);
        return !!memberType && (memberType.flags & ts.TypeFlags.StringLike) !== 0;
      });
    }
  }
  return false;
}

function isPureUint8ArrayType(type: ts.Type): boolean {
  const typeName = type.getSymbol()?.getName() || type.symbol?.getName();
  return typeName === 'Uint8Array' || typeName === 'roByteArray';
}

function isPureArrayType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    return true;
  }
  const typeName = type.getSymbol()?.getName() || type.symbol?.getName();
  return typeName === 'RegExpExecArray' || typeName === 'RegExpMatchArray' || typeName === 'roArray';
}

const globalArrayTypeCache = new WeakMap<ts.TypeChecker, ts.Type | null>();

function getGlobalArrayType(checker: ts.TypeChecker): ts.Type | undefined {
  const cached = globalArrayTypeCache.get(checker);
  if (cached !== undefined) {
    return cached ?? undefined;
  }
  const arraySym = checker.resolveName('Array', undefined, ts.SymbolFlags.Type, false);
  const arrayType = arraySym ? checker.getDeclaredTypeOfSymbol(arraySym) : null;
  globalArrayTypeCache.set(checker, arrayType);
  return arrayType ?? undefined;
}

function classifyLengthReceiverType(
  type: ts.Type | undefined,
  checker: ts.TypeChecker,
  seen?: Set<ts.Type>
): LengthReceiverClassification {
  if (!type) {
    return { kind: 'dynamic', nullable: true };
  }
  if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !== 0) {
    return { kind: 'dynamic', nullable: true };
  }
  if ((type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)) !== 0) {
    return { kind: 'dynamic', nullable: true };
  }
  if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) {
    const visited = seen ?? new Set<ts.Type>();
    if (visited.has(type)) {
      return { kind: 'dynamic', nullable: true };
    }
    visited.add(type);
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint ? classifyLengthReceiverType(constraint, checker, visited) : { kind: 'dynamic', nullable: true };
  }
  if (type.isUnion()) {
    let nullable = false;
    const nonNullish: ts.Type[] = [];
    for (const part of type.types) {
      if ((part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)) !== 0) {
        nullable = true;
      } else if ((part.flags & ts.TypeFlags.Never) === 0) {
        nonNullish.push(part);
      }
    }
    if (nonNullish.length === 0) {
      return { kind: 'dynamic', nullable: true };
    }
    const parts = nonNullish.map(part => classifyLengthReceiverType(part, checker, seen));
    const firstKind = parts[0].kind;
    if (firstKind !== 'dynamic' && parts.every(part => part.kind === firstKind)) {
      return { kind: firstKind, nullable: nullable || parts.some(part => part.nullable) };
    }
    return { kind: 'dynamic', nullable: true };
  }
  if (type.isIntersection()) {
    const parts = type.types.map(part => classifyLengthReceiverType(part, checker, seen));
    for (const preferred of ['string', 'array', 'uint8array'] as const) {
      if (parts.some(part => part.kind === preferred)) {
        return { kind: preferred, nullable: false };
      }
    }
    if (parts.some(part => part.kind === 'dynamic')) {
      return { kind: 'dynamic', nullable: true };
    }
  }
  if (isPureStringType(type, checker)) {
    return { kind: 'string', nullable: false };
  }
  if (isPureUint8ArrayType(type)) {
    return { kind: 'uint8array', nullable: false };
  }
  if (isPureArrayType(type, checker)) {
    return { kind: 'array', nullable: false };
  }
  if ((type.flags & (ts.TypeFlags.Object | ts.TypeFlags.NonPrimitive)) !== 0) {
    const stringType = checker.getStringType();
    const arrayType = getGlobalArrayType(checker);
    if (
      checker.isTypeAssignableTo(stringType, type) ||
      (arrayType && checker.isTypeAssignableTo(arrayType, type)) ||
      checker.getIndexTypeOfType(type, ts.IndexKind.Number) !== undefined
    ) {
      return { kind: 'dynamic', nullable: true };
    }
  }
  return { kind: 'object', nullable: false };
}

class LengthMemberExpressionHandler extends BaseMemberExpressionHandler {
  processExpression(
    node: MemberExpression & EmissionNode,
    state: TranspileState,
    isMutation = false
  ): HsSourceNode | undefined {
    if (node.computed || !isIdentifier(node.property) || node.property.name !== 'length') {
      return undefined;
    }
    if (isMutation) {
      return undefined;
    }
    const parent = state.nodePath.parent;
    if ((parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') && parent.callee === node) {
      return undefined;
    }

    const checker = state.file.typeChecker;
    const objectNode = node.object as EmissionNode;
    let objectType: ts.Type | undefined;

    if (objectNode.tsNode) {
      objectType = getCachedType(checker, objectNode.tsNode);
    } else {
      const params = findFunctionParameters(state.nodePath);
      const name = (objectNode as any).name;
      const paramNode = params?.find(param =>
        isRestElement(param) ? (param.argument as any).name === name : (param as any).name === name
      );
      if (paramNode && (paramNode as any).tsNode) {
        objectType = getCachedType(checker, (paramNode as any).tsNode);
      }
    }

    const isOptionalAccess = isOptionalMemberExpression(node as any) || Boolean((node as any).optional);
    const { kind, nullable } = classifyLengthReceiverType(objectType, checker);

    switch (kind) {
      case 'string':
        if (nullable || isOptionalAccess) {
          return createSourceNode(node, [
            'hs_length(',
            chunks(node.object),
            ')'
          ]);
        }
        // Only this form guarantees an integer result for a saved loop bound.
        node.isNativeStringLength = true;
        return createSourceNode(node, [
          'len(',
          chunks(node.object),
          ')'
        ]);
      case 'array':
        return createSourceNode(node, [
          chunks(node.object),
          '?.count?()'
        ]);
      case 'uint8array':
        return createSourceNode(node, [
          chunks(node.object),
          '?.Count?()'
        ]);
      case 'dynamic':
        return createSourceNode(node, [
          'hs_length(',
          chunks(node.object),
          ')'
        ]);
      case 'object':
        return undefined;
    }
  }
}

/**
 * For translating string indexed access to bridge string methods
 */
class StringMemberExpressionHandler extends BaseMemberExpressionHandler {
  private typeChecker: ts.TypeChecker;

  processExpression(node: MemberExpression & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (!node.computed) {
      return undefined;
    }
    this.typeChecker = state.file.typeChecker;

    const nodeType = getCachedType(state.file.typeChecker, (node.object as any).tsNode);
    if (isTsTypeStringLikeType(nodeType, this.typeChecker)) {
      // Handle computed property access (e.g., s[i])
      // TypeScript ensures the index resolves to a number
      return createSourceNode(node, [
        chunks(node.object),
        '.mid(',
        node.property['isLoopIndex'] ? ['hs_Number(', chunks(node.property), ')'] : chunks(node.property),
        ', 1)'
      ]);
    }
    return undefined;
  }
}

class ClassConstructorExpressionHandler extends BaseMemberExpressionHandler {
  processExpression(node: MemberExpression & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if ((node.property as any)?.name === 'constructor') {
      return createSourceNode(node, [
        chunks(node.object),
      ]);
    }

    // Check if this is constructor.name pattern
    // Handle both MemberExpression and OptionalMemberExpression for node.object
    const objectNode = node.object;
    const propertyName = (node.property as any)?.name;

    // Check if object is a member expression accessing 'constructor'
    const objectPropertyName = (objectNode as any)?.property?.name;

    if (objectPropertyName === 'constructor' && propertyName === 'name') {
      // Determine if we need optional chaining
      // If the current node is optional, or if the object node is optional, we need to preserve it
      const isCurrentOptional = isOptionalMemberExpression(node as any) || (node as any).optional;
      const isObjectOptional = isOptionalMemberExpression(objectNode) || (objectNode as any).optional;
      const needsOptional = isCurrentOptional || isObjectOptional;

      // Get the base object (the object of the object node)
      // For view?.constructor?.name, we want to extract 'view' from 'view?.constructor'
      const baseObject = (objectNode as any).object;

      const optionalOperator = needsOptional ? '?.' : '.';

      return createSourceNode(node, [
        chunks(baseObject),
        optionalOperator,
        'constructorName'
      ]);
    }
    return undefined;
  }
}
class NumberExpressionHandler extends BaseMemberExpressionHandler {
  private numberConstants = {
    'MAX_VALUE': `${MAX_ROKU_SAFE_INT}`,
    'MAX_SAFE_INTEGER': `${MAX_ROKU_SAFE_INT}`,
    'MIN_VALUE': '0',
    'MIN_SAFE_INTEGER': `-${MAX_ROKU_SAFE_INT}`,
    'EPSILON': '0.0001',
    'POSITIVE_INFINITY': `${MAX_ROKU_SAFE_INT}`,
    'NEGATIVE_INFINITY': `-${MAX_ROKU_SAFE_INT}`
  }

  private constantWarnings = {
    'POSITIVE_INFINITY': DiagnosticMessages.infinityNotSupported,
    'NEGATIVE_INFINITY': DiagnosticMessages.infinityNotSupported,
    'EPSILON': DiagnosticMessages.episilonKeywordNotSupported
  }
  processExpression(node: MemberExpression & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (isIdentifier(node.object) && node.object.name === 'Number') {
      const name = (node.property as any)?.name;
      if (name) {
        if (name === 'NaN') {
          addTranspileDiagnostic(DiagnosticMessages.nanKeywordNotSupported(), state);
          return undefined;
        }
      }

      const warningFunction = this.constantWarnings[name];
      const value = this.numberConstants[name];
      if (value) {
        if (warningFunction) {
          addTranspileDiagnostic(warningFunction(), state);
        }
        return createSourceNode(node, [
          value
        ]);
      }
    }

    // Handle Uint8Array.BYTES_PER_ELEMENT
    if (isIdentifier(node.object) && node.object.name === 'Uint8Array') {
      const name = (node.property as any)?.name;
      if (name === 'BYTES_PER_ELEMENT') {
        return createSourceNode(node, ['1']);
      }
    }

    return undefined;
  }
}


function findFunctionParameters(path: NodePath<any>): Array<EmissionNode> | null {
  // Access the correct scope context
  let scope = path.scope;

  // Traverse up the scope chain to find the function scope
  while (scope && !scope.block?.type.includes('Function')) {
    scope = scope.parent;
  }

  // Once the function scope is found, return the params
  if (scope?.block?.type.includes('Function')) {
    const functionNode = scope.block;
    //@ts-expect-error have to cast like this for now
    return functionNode.params as Array<EmissionNode>;
  }

  return null; // If no function scope is found
}
