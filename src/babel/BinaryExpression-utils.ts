/*******************************************************************
 * Mediates types for binary expressions.
 *******************************************************************/

import { BinaryExpression, Expression, isIdentifier, isStringLiteral, isUnaryExpression } from '@babel/types';
import ts from 'typescript';
import { HSBabelNode } from '../interfaces.js';
import { createSourceNode, chunks, isAssignmentOperator } from './BabelUtils.js';
import { TranspileState } from './TranspileState.js';
import { getCachedType, getClassDeclarationFromIdentifier, getDeclarationNode, isNodeArrayLike, isOptionalPropertyAccess, isTsTypeBooleanLikeType, isTsTypeStringLikeType, typeHasAnyOrUnknown } from '../TypeUtils.js';
import { isTsTypeNumberLikeType } from '../TypeUtils.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { isCalleeTypeOfInterface } from './CallExpression-utils.js';
import { createNullishCoalescingExpression } from './NullishCoalescing-utils.js';
import { formatOperator, getChunksText, splitSurroundingCommentChunks } from './brs-utils.js';
import { DiagnosticSeverity } from '../diagnosticUtils.js';
import { isBrsNodeMethodAccess } from './brs-node-utils.js';

const MIN_WIDENED_MULTIPLIER_LITERAL = 1000;
const MIN_INT32 = -2147483648;
const MAX_INT32 = 2147483647;
const PLAIN_INT_LITERAL_RE = /^-?\d+$/;

interface PlainIntegerLiteralOperand {
  value: number;
  leading: any[];
  core: any[];
  trailing: any[];
}

function parsePlainIntegerLiteralOperand(rawChunks: unknown): PlainIntegerLiteralOperand | undefined {
  const { leading, core, trailing } = splitSurroundingCommentChunks(rawChunks);
  const text = getChunksText(core);
  if (!PLAIN_INT_LITERAL_RE.test(text)) {
    return undefined;
  }
  const value = Number(text);
  if (!Number.isSafeInteger(value)) {
    return undefined;
  }
  return { value, leading, core, trailing };
}

function appendLongSuffix(parsed: PlainIntegerLiteralOperand): any[] {
  return [...parsed.leading, ...parsed.core, '&', ...parsed.trailing];
}

export function widenMultiplicationLiteralChunks(rawChunks: any): any {
  const literal = parsePlainIntegerLiteralOperand(rawChunks);
  if (literal && Math.abs(literal.value) >= MIN_WIDENED_MULTIPLIER_LITERAL) {
    return appendLongSuffix(literal);
  }
  return rawChunks;
}

export function onBinaryExpression(node: BinaryExpression & HSBabelNode, state: TranspileState) {
  const leftNode = node.left as HSBabelNode;
  //I think this is only for assignments
  if (isAssignmentOperator(node.operator) && node.left['isClosureCaptured'] && !node.left['isLiveClosureBinding']) {
    //not supported
    addTranspileDiagnostic(DiagnosticMessages.closureVariableModification(), state, false);
    return undefined;
  }
  const rightNode = node.right as HSBabelNode;

  // Get TypeScript nodes and types
  const leftTsNode = leftNode.tsNode;
  const rightTsNode = rightNode.tsNode;
  const leftType = getCachedType(state.file.typeChecker, leftTsNode);
  const rightType = getCachedType(state.file.typeChecker, rightTsNode);

  return handleCompatibleBinaryExpression(node, leftType, rightType, state);
}

type StrictPrimitiveKind = 'string' | 'number' | 'boolean';

function isNullableTypeNode(
  typeNode: ts.TypeNode,
  checker: ts.TypeChecker,
  visited: Set<ts.TypeNode> = new Set()
): boolean {
  if (visited.has(typeNode)) {
    return false;
  }
  visited.add(typeNode);

  if (ts.isParenthesizedTypeNode(typeNode)) {
    return isNullableTypeNode(typeNode.type, checker, visited);
  }
  if (
    typeNode.kind === ts.SyntaxKind.UndefinedKeyword ||
    typeNode.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isLiteralTypeNode(typeNode) && typeNode.literal.kind === ts.SyntaxKind.NullKeyword)
  ) {
    return true;
  }
  if (ts.isUnionTypeNode(typeNode)) {
    return typeNode.types.some((member) => isNullableTypeNode(member, checker, visited));
  }
  if (ts.isTypeReferenceNode(typeNode)) {
    const symbol = checker.getSymbolAtLocation(typeNode.typeName);
    const decl = symbol?.declarations?.[0];
    if (decl && ts.isTypeAliasDeclaration(decl)) {
      return isNullableTypeNode(decl.type, checker, visited);
    }
  }
  const type = checker.getTypeFromTypeNode(typeNode);
  return (type.flags & ts.TypeFlags.Any) !== 0;
}

function getStrictPrimitiveKind(
  type: ts.Type,
  typeChecker: ts.TypeChecker,
  visited: Set<ts.Type> = new Set()
): StrictPrimitiveKind | undefined {
  if (visited.has(type)) {
    return undefined;
  }
  visited.add(type);

  if (
    (type.flags &
      (ts.TypeFlags.Any |
        ts.TypeFlags.Unknown |
        ts.TypeFlags.Never |
        ts.TypeFlags.Void |
        ts.TypeFlags.Null |
        ts.TypeFlags.Undefined)) !== 0
  ) {
    return undefined;
  }

  if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) {
    const constraint = typeChecker.getBaseConstraintOfType(type);
    return constraint ? getStrictPrimitiveKind(constraint, typeChecker, visited) : undefined;
  }

  if (type.isUnion()) {
    if (type.types.length === 0) {
      return undefined;
    }
    let kind: StrictPrimitiveKind | undefined;
    for (const member of type.types) {
      const memberKind = getStrictPrimitiveKind(member, typeChecker, visited);
      if (!memberKind) {
        return undefined;
      }
      if (kind && kind !== memberKind) {
        return undefined;
      }
      kind = memberKind;
    }
    return kind;
  }

  if (type.isIntersection()) {
    let kind: StrictPrimitiveKind | undefined;
    for (const member of type.types) {
      const memberKind = getStrictPrimitiveKind(member, typeChecker, visited);
      if (memberKind) {
        if (kind && kind !== memberKind) {
          return undefined;
        }
        kind = memberKind;
      }
    }
    return kind;
  }

  if ((type.flags & ts.TypeFlags.StringLike) !== 0) {
    return 'string';
  }
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) {
    return 'number';
  }
  if ((type.flags & ts.TypeFlags.BooleanLike) !== 0) {
    return 'boolean';
  }

  if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
    const enumDeclaration = type.symbol.declarations?.[0];
    if (enumDeclaration && ts.isEnumDeclaration(enumDeclaration) && enumDeclaration.members.length > 0) {
      let kind: StrictPrimitiveKind | undefined;
      for (const member of enumDeclaration.members) {
        const memberKind = getStrictPrimitiveKind(getCachedType(typeChecker, member), typeChecker, visited);
        if (!memberKind) {
          return undefined;
        }
        if (kind && kind !== memberKind) {
          return undefined;
        }
        kind = memberKind;
      }
      return kind;
    }
  }

  return undefined;
}

export function isPrimitiveOrNullishOnlyType(
  type: ts.Type,
  typeChecker: ts.TypeChecker,
  visited: Set<ts.Type> = new Set()
): boolean {
  if (visited.has(type)) {
    return false;
  }
  visited.add(type);

  if ((type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) !== 0) {
    return true;
  }
  if (type.isUnion()) {
    return type.types.length > 0 && type.types.every((member) => isPrimitiveOrNullishOnlyType(member, typeChecker, visited));
  }
  return getStrictPrimitiveKind(type, typeChecker) !== undefined;
}

function isNullableForEquality(
  node: HSBabelNode,
  type: ts.Type,
  declNode: ts.Declaration | undefined,
  checker: ts.TypeChecker
): boolean {
  if (node.type === 'OptionalMemberExpression' || isOptionalPropertyAccess(node.tsNode, checker)) {
    return true;
  }
  if ((type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) {
    return true;
  }
  if (type.isUnion() && type.types.some((t) => (t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0)) {
    return true;
  }
  if (declNode) {
    try {
      if (
        (ts.isParameter(declNode) || ts.isPropertySignature(declNode) || ts.isPropertyDeclaration(declNode)) &&
        (declNode.questionToken !== undefined ||
          (declNode.type !== undefined && isNullableTypeNode(declNode.type, checker)))
      ) {
        return true;
      }
      if (
        node.tsNode &&
        ts.isCallExpression(node.tsNode) &&
        ts.isFunctionLike(declNode) &&
        declNode.type !== undefined &&
        isNullableTypeNode(declNode.type, checker)
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function isStringLiteralOrTypeof(node: HSBabelNode): boolean {
  return isStringLiteral(node) || isUnaryExpression(node, { operator: 'typeof' });
}

// Narrowing, branch planning and emission must recognize exactly the same test.
export function stringTypeGuard(test: Expression) {
  if (test.type !== 'BinaryExpression' || (test.operator !== '===' && test.operator !== '!==')) return;
  const tag = isStringLiteral(test.left) ? test.left : test.right;
  const check = tag === test.left ? test.right : test.left;
  if (isStringLiteral(tag, { value: 'string' }) && isUnaryExpression(check, { operator: 'typeof' })) {
    return { check, tag, whenString: test.operator === '===' };
  }
}

function provesString(test: Expression, whenTrue: boolean, name: string): boolean {
  // Both terms are known only for a true conjunction or a false disjunction.
  if (test.type === 'LogicalExpression' && test.operator === (whenTrue ? '&&' : '||')) {
    return provesString(test.left, whenTrue, name) || provesString(test.right, whenTrue, name);
  }
  const guard = stringTypeGuard(test);
  return guard?.whenString === whenTrue && isIdentifier(guard.check.argument, { name });
}

// With strictNullChecks off, a string type alone can't rule out undefined.
// A typeof guard proves it for the same unmodified local, even in a nested block.
function isGuardedString(node: HSBabelNode, state: TranspileState): boolean {
  if (node.type !== 'Identifier') return false;
  const binding = state.nodePath.scope.getBinding(node.name);
  if (!binding?.constant || binding.kind === 'module') return false;

  for (let path = state.nodePath; path.parentPath && !path.isFunction(); path = path.parentPath) {
    const parent = path.parentPath;
    let test: Expression;
    let whenTrue: boolean;
    if (parent.isIfStatement() || parent.isConditionalExpression()) {
      if (path.node === parent.node.test) continue;
      test = parent.node.test;
      whenTrue = path.node === parent.node.consequent;
    } else if (parent.isLogicalExpression() && path.node === parent.node.right && parent.node.operator !== '??') {
      test = parent.node.left;
      whenTrue = parent.node.operator === '&&';
    } else {
      continue;
    }
    if (provesString(test, whenTrue, node.name) && parent.scope.getBinding(node.name) === binding) {
      return true;
    }
  }
  return false;
}

function hasNullableInDeclaredType(declNode: ts.Declaration, checker: ts.TypeChecker): boolean {
  try {
    if (ts.isVariableDeclaration(declNode) && declNode.type) {
      // Check the declared type node directly for undefined, null, or any
      if (declNode.type.kind === ts.SyntaxKind.UnionType) {
        const unionTypeNode = declNode.type as ts.UnionTypeNode;
        return unionTypeNode.types.some(
          typeNode =>
            typeNode?.kind === ts.SyntaxKind.UndefinedKeyword ||
            typeNode?.kind === ts.SyntaxKind.NullKeyword ||
            checker.getTypeFromTypeNode(typeNode).flags & ts.TypeFlags.Any
        );
      }

      // Check if the type itself is directly 'any'
      const type = checker.getTypeFromTypeNode(declNode.type);
      return (type.flags & ts.TypeFlags.Any) !== 0;
    }
  } catch (e) {
    console.error(`Error checking for nullable or any type in declared type: ${e}`);
  }
  return false;
}

/**
 * Checks if a type is an SGNode type (ISGROSGNode or any subtype)
 */
function isSGNodeType(node: HSBabelNode, state: TranspileState): boolean {
  // Check if the interface exists first
  if (!state.tsInfo.interfaces['ISGROSGNode']) {
    return false;
  }
  try {
    return isCalleeTypeOfInterface(node, 'ISGROSGNode', state);
  } catch {
    // Interface not found or other error - not an SGNode type
    return false;
  }
}

function handleCompatibleBinaryExpression(
  node: BinaryExpression & HSBabelNode,
  leftType: ts.Type,
  rightType: ts.Type,
  state: TranspileState
) {
  const typeChecker = state.file.typeChecker;

  // Check if either left or right side is null or undefined and exit early
  const isLeftNullish = (leftType.flags & ts.TypeFlags.Null) || (leftType.flags & ts.TypeFlags.Undefined);
  const isRightNullish = (rightType.flags & ts.TypeFlags.Null) || (rightType.flags & ts.TypeFlags.Undefined);

  // const isParentParentesized = (state.nodePath.parentPath?.node as any)?.extra?.parenthesized;
  // Determine if the original source had explicit parentheses
  // const openParen = (!isParentParentesized && (node as any).extra?.parenthesized) ? '(' : '';


  let nodeNeedsParen = false;
  if ((node as any).extra?.parenthesized && !(node as any).extra.isParenUsed) {
    (node as any).extra.isParenUsed = true;
    nodeNeedsParen = true;
  }
  const openParen = nodeNeedsParen ? '(' : '';
  const closeParen = nodeNeedsParen ? ')' : '';

  let leftNeedsParen = false;
  if ((node.left as any).extra?.parenthesized && !(node.left as any).extra.isParenUsed) {
    (node.left as any).extra.isParenUsed = true;
    leftNeedsParen = true;
  }
  let rightNeedsParen = false;
  if ((node.right as any).extra?.parenthesized && !(node.right as any).extra.isParenUsed) {
    (node.right as any).extra.isParenUsed = true;
    rightNeedsParen = true;
  }

  let rawLeftChunks = chunks(node.left);
  let rawRightChunks = chunks(node.right);

  if (node.operator === '*') {
    const leftLit = parsePlainIntegerLiteralOperand(rawLeftChunks);
    const rightLit = parsePlainIntegerLiteralOperand(rawRightChunks);

    if (leftLit && rightLit) {
      const product = leftLit.value * rightLit.value;
      if (product < MIN_INT32 || product > MAX_INT32) {
        if (Math.abs(rightLit.value) >= Math.abs(leftLit.value)) {
          rawRightChunks = appendLongSuffix(rightLit);
        } else {
          rawLeftChunks = appendLongSuffix(leftLit);
        }
      }
    } else if (rightLit && Math.abs(rightLit.value) >= MIN_WIDENED_MULTIPLIER_LITERAL) {
      rawRightChunks = appendLongSuffix(rightLit);
    } else if (leftLit && Math.abs(leftLit.value) >= MIN_WIDENED_MULTIPLIER_LITERAL) {
      rawLeftChunks = appendLongSuffix(leftLit);
    }
  }

  const leftChunks = leftNeedsParen ? ['(', ...rawLeftChunks, ')'] : rawLeftChunks;
  const rightChunks = rightNeedsParen ? ['(', ...rawRightChunks, ')'] : rawRightChunks;

  const isBrsNodeMethodAccessNode = (n: any) =>
    (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') && isBrsNodeMethodAccess(n, state);
  if (isBrsNodeMethodAccessNode(node.left) || isBrsNodeMethodAccessNode(node.right)) {
    addTranspileDiagnostic(DiagnosticMessages.comparisonOfBrsNodeMethodCausesCrash(), state);
  }

  if (node.operator === '<<' || node.operator === '>>' || node.operator === '>>>') {
    if (node.operator === '>>>') {
      addTranspileDiagnostic(DiagnosticMessages.unsignedRightShiftPolyfill(), state, false, (node as any).tsNode);
    }
    const helperName = node.operator === '<<'
      ? 'hs_left_shift'
      : node.operator === '>>'
        ? 'hs_right_shift'
        : 'hs_unsigned_right_shift';
    return createSourceNode(node, [
      openParen,
      helperName,
      '(',
      leftChunks,
      ', ',
      rightChunks,
      ')',
      closeParen,
    ]);
  }

  if (node.operator === '&' || node.operator === '|' || node.operator === '^') {
    addTranspileDiagnostic(DiagnosticMessages.bitwiseOperatorPolyfill(node.operator), state, false, (node as any).tsNode);
    const helperName = node.operator === '&'
      ? 'hs_bitwise_and'
      : node.operator === '|'
        ? 'hs_bitwise_or'
        : 'hs_bitwise_xor';
    return createSourceNode(node, [
      openParen,
      helperName,
      '(',
      leftChunks,
      ', ',
      rightChunks,
      ')',
      closeParen,
    ]);
  }

  if (node.operator === '%') {
    return createSourceNode(node, [
      openParen,
      'hs_remainder(',
      leftChunks,
      ', ',
      rightChunks,
      ')',
      closeParen,
    ]);
  }

  const isEqualityOperator = node.operator === '===' || node.operator === '!==';
  const leftString = isEqualityOperator && isStringLiteralOrTypeof(node.left);
  const rightString = isEqualityOperator && isStringLiteralOrTypeof(node.right);

  // ifString also accepts roPath. ifStringOps matches primitive and boxed strings.
  // Use the argument once, even for a call or a getter on the right of the literal.
  const guard = leftString && rightString && stringTypeGuard(node);
  if (guard) {
    const { check, tag } = guard;
    return createSourceNode(node, [
      openParen,
      createSourceNode(check, ['getInterface(', chunks(check.argument), ', "ifStringOps")']),
      guard.whenString ? ' <> ' : ' = ',
      createSourceNode(tag, ['invalid']),
      closeParen,
    ]);
  }

  if (isLeftNullish || isRightNullish || (leftString && rightString)) {
    return createSourceNode(node, [
      openParen,
      leftChunks,
      ` ${formatOperator(node.operator)} `,
      rightChunks,
      closeParen
    ]);
  }

  // Never inherit the argument's optionality when comparing the result of typeof.
  const leftDeclaration = leftString ? undefined : getDeclarationNode((node.left as HSBabelNode).tsNode, typeChecker);
  const rightDeclaration = rightString ? undefined : getDeclarationNode((node.right as HSBabelNode).tsNode, typeChecker);

  const isRightNullable =
    (rightDeclaration ? hasNullableInDeclaredType(rightDeclaration, typeChecker) : false)
    || node.right.type === "OptionalMemberExpression";

  const isLeftNullable =
    (leftDeclaration ? hasNullableInDeclaredType(leftDeclaration, typeChecker) : false)
    || node.left.type === "OptionalMemberExpression";

  const leftIsStringLike = isTsTypeStringLikeType(leftType, typeChecker) && !isLeftNullable;
  const rightIsStringLike = isTsTypeStringLikeType(rightType, typeChecker) && !isRightNullable;
  const leftIsNumberLike = isTsTypeNumberLikeType(leftType, typeChecker) && !isLeftNullable;
  const rightIsNumberLike = isTsTypeNumberLikeType(rightType, typeChecker) && !isRightNullable;
  const leftIsBooleanLike = isTsTypeBooleanLikeType(leftType) && !isLeftNullable;
  const rightIsBooleanLike = isTsTypeBooleanLikeType(rightType) && !isRightNullable;

  // Use checker types for operands (not only Babel tsNode): indexed `Record<string, any>[key]` vs `unknown`
  // can mismatch node-level any/unknown helpers and skip HS-1118 while still emitting hs_equal.
  const isLeftWeakTop = typeHasAnyOrUnknown(leftType);
  const isRightWeakTop = typeHasAnyOrUnknown(rightType);

  const leftIsBasicType = isTsTypeBooleanLikeType(leftType) || isTsTypeStringLikeType(leftType, typeChecker) || isTsTypeNumberLikeType(leftType, typeChecker);
  const rightIsBasicType = isTsTypeBooleanLikeType(rightType) || isTsTypeStringLikeType(rightType, typeChecker) || isTsTypeNumberLikeType(rightType, typeChecker);

  const brsOperator = formatOperator(node.operator);
  const isComparisonOperator = ["==", "!=", "===", "!==", "<", ">", "<=", ">="].includes(node.operator);
  const isUndefinedComparison = (leftType.flags & ts.TypeFlags.Undefined) || (rightType.flags & ts.TypeFlags.Undefined);
  const strictObjectEquality = state.config?.transpileOptions?.strictObjectEquality === true;
  const equalityHelperCall = strictObjectEquality ? 'hs_strict_equal(' : 'hs_equal(';
  const leftPrimitiveKind = getStrictPrimitiveKind(leftType, typeChecker);
  const rightPrimitiveKind = getStrictPrimitiveKind(rightType, typeChecker);
  const leftOnlyPrimitiveOrNullish = isPrimitiveOrNullishOnlyType(leftType, typeChecker);
  const rightOnlyPrimitiveOrNullish = isPrimitiveOrNullishOnlyType(rightType, typeChecker);
  const isLeftNullableForEq = isLeftNullable || isNullableForEquality(node.left, leftType, leftDeclaration, typeChecker);
  const isRightNullableForEq = isRightNullable || isNullableForEquality(node.right, rightType, rightDeclaration, typeChecker);

  // `any` / `unknown` skip the structured paths below; for ===/!==, plain `=` is wrong for objects. Use hs_equal
  // except when one side is weak/top and the other is a known primitive (string/number/boolean) or primitive union,
  // which still uses hs_equal without emitting HS-1118 so incompatible runtime primitives do not coerce or hit &h18.
  const oneSideWeakTopAndOtherPrimitive =
    (isLeftWeakTop && !isRightWeakTop && (rightIsBasicType || rightOnlyPrimitiveOrNullish)) ||
    (isRightWeakTop && !isLeftWeakTop && (leftIsBasicType || leftOnlyPrimitiveOrNullish));

  if (isEqualityOperator && !isUndefinedComparison) {
    const sameStrictPrimitive =
      leftPrimitiveKind !== undefined &&
      leftPrimitiveKind === rightPrimitiveKind &&
      (!isLeftNullableForEq || (leftPrimitiveKind === 'string' && isGuardedString(node.left, state))) &&
      (!isRightNullableForEq || (rightPrimitiveKind === 'string' && isGuardedString(node.right, state)));

    if (sameStrictPrimitive) {
      return createSourceNode(node, [
        openParen,
        leftChunks,
        ` ${brsOperator} `,
        rightChunks,
        closeParen,
      ]);
    }

    const oneSideStrictPrimitiveAndOtherUnion =
      (leftPrimitiveKind !== undefined && rightType.isUnion()) ||
      (rightPrimitiveKind !== undefined && leftType.isUnion());

    if (
      (leftOnlyPrimitiveOrNullish && rightOnlyPrimitiveOrNullish) ||
      ((isLeftNullableForEq || isRightNullableForEq) && (leftIsBasicType || rightIsBasicType)) ||
      oneSideWeakTopAndOtherPrimitive ||
      oneSideStrictPrimitiveAndOtherUnion ||
      (strictObjectEquality && leftIsBasicType && rightIsBasicType)
    ) {
      return createSourceNode(node, [
        openParen,
        node.operator === '!==' ? 'not ' : '',
        equalityHelperCall,
        leftChunks,
        ', ',
        rightChunks,
        ')',
        closeParen,
      ]);
    }
  }

  if (
    isComparisonOperator &&
    isEqualityOperator &&
    (isLeftWeakTop || isRightWeakTop) &&
    !isUndefinedComparison &&
    !oneSideWeakTopAndOtherPrimitive
  ) {
    addTranspileDiagnostic(DiagnosticMessages.anyEqualityUsesHsEqual(), state);
    const negate = node.operator === '!==';
    return createSourceNode(node, [
      openParen,
      negate ? 'not ' : '',
      equalityHelperCall,
      leftChunks,
      ', ',
      rightChunks,
      ')',
      closeParen,
    ]);
  }



  if (
    isComparisonOperator &&
    !isUndefinedComparison && // Allow comparisons with undefined
    (!leftIsBasicType || !rightIsBasicType) && // Exclude basic types (string, boolean, number)
    (!(isLeftNullable || isRightNullable) || (!leftIsBasicType && !rightIsBasicType)) && // Allow nullable basic-type comparisons to fall through to coercion, but still handle nullable object types
    !(isLeftWeakTop || isRightWeakTop) // Allow any/unknown-type comparisons (handled above for ===/!==)
  ) {
    // Check if both sides are SGNode types (ISGROSGNode)
    const isLeftSGNode = isSGNodeType(node.left, state);
    const isRightSGNode = isSGNodeType(node.right, state);

    // If one side is SGNode and the other isn't, error
    if ((isLeftSGNode && !isRightSGNode) || (!isLeftSGNode && isRightSGNode)) {
      addTranspileDiagnostic(
        DiagnosticMessages.onlyBasicTypesSupportedForBinaryComparison(),
        state
      );
      // Still return something to avoid breaking the transpilation
      return createSourceNode(node, [
        openParen,
        leftChunks,
        ` ${brsOperator} `,
        rightChunks,
        closeParen,
      ]);
    }

    if (isLeftSGNode && isRightSGNode) {
      // SGNode types: use hs_equal for === and !==, error for other operators
      const isEqualityOperator = node.operator === '===' || node.operator === '!==';

      if (isEqualityOperator) {
        // Warn that SGNode equality is not safe on Roku; we use hs_equal/hs_strict_equal for safe comparison
        addTranspileDiagnostic(DiagnosticMessages.sgnodeEqualityUsesHsEqual(), state);
        const negate = node.operator === '!==';
        return createSourceNode(node, [
          openParen,
          negate ? 'not ' : '',
          equalityHelperCall,
          leftChunks,
          ', ',
          rightChunks,
          ')',
          closeParen,
        ]);
      } else {
        // Error for <, >, <=, >= on SGNode types
        addTranspileDiagnostic(
          DiagnosticMessages.onlyBasicTypesSupportedForBinaryComparison(),
          state
        );
        // Still return something to avoid breaking the transpilation
        return createSourceNode(node, [
          openParen,
          leftChunks,
          ` ${brsOperator} `,
          rightChunks,
          closeParen,
        ]);
      }
    }

    //check to see if we are IHsIdentifiable on both sides, if so we can modify the code
    const isLeftKnownClass = getClassDeclarationFromIdentifier((node.left as any).tsNode, state) !== undefined;
    const isRightKnownClass = getClassDeclarationFromIdentifier((node.right as any).tsNode, state) !== undefined;
    const hasIHsIdentifiable = !!state.tsInfo.interfaces['IHsIdentifiable'];
    const isLeftIHsIdentifiable = (hasIHsIdentifiable && isCalleeTypeOfInterface(node.left, 'IHsIdentifiable', state)) || isLeftKnownClass;
    const isRightIHsIdentifiable = (hasIHsIdentifiable && isCalleeTypeOfInterface(node.right, 'IHsIdentifiable', state)) || isRightKnownClass;
    if (isLeftIHsIdentifiable && isRightIHsIdentifiable) {
      // console.warn('Using _hid comparison on this object, to compare it, as oject type comparison is not supported, and this object is compliant with IHsIdentifiable')
      if (isLeftKnownClass && isRightKnownClass) {
        addTranspileDiagnostic(DiagnosticMessages.objectComparisonForKnownClasses(), state);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.objectComparisonUsingIHsIdentifiable(), state);
      }
      return createSourceNode(node, [
        openParen,
        leftChunks,
        '?._hid ',
        brsOperator,
        rightChunks,
        `?._hid`,
        closeParen,
      ]);
    } else {
      // For non-SGNode, non-IHsIdentifiable objects: use hs_equal for === and !==, error for others
      const isEqualityOperator = node.operator === '===' || node.operator === '!==';

      if (isEqualityOperator) {
        // Downgrade to warning and use hs_equal/hs_strict_equal as fallback
        const diagnostic = { ...DiagnosticMessages.onlyBasicTypesSupportedForBinaryComparison() };
        diagnostic.severity = DiagnosticSeverity.Warning;
        addTranspileDiagnostic(diagnostic, state);

        const negate = node.operator === '!==';
        return createSourceNode(node, [
          openParen,
          negate ? 'not ' : '',
          equalityHelperCall,
          leftChunks,
          ', ',
          rightChunks,
          ')',
          closeParen,
        ]);
      } else {
        // Error for <, >, <=, >= on non-basic types
        addTranspileDiagnostic(
          DiagnosticMessages.onlyBasicTypesSupportedForBinaryComparison(),
          state
        );
      }
    }
  }

  if (brsOperator === 'in') {
    if (leftIsStringLike && !rightIsStringLike) {
      if (isNodeArrayLike(state, node.right)) {
        return createSourceNode(node, [
          openParen,
          `hs_Number(`,
          leftChunks,
          ') >= 0 and hs_Number(',
          leftChunks,
          ') < ',
          rightChunks,
          `.count()`,
          closeParen
        ]);
      }
      return createSourceNode(node, [
        openParen,
        rightChunks,
        `.doesExist(`,
        leftChunks,
        ')',
        closeParen
      ]);
    }

    if (leftIsNumberLike && !rightIsNumberLike) {
      if (isNodeArrayLike(state, node.right)) {
        return createSourceNode(node, [
          openParen,
          leftChunks,
          '>= 0 and ',
          leftChunks,
          '< ',
          rightChunks,
          `.count()`,
          closeParen
        ]);
      }
    }

  }


  // Ideal case: No conversion needed if both types are the same
  if ((leftIsStringLike && rightIsStringLike) ||
    (leftIsNumberLike && rightIsNumberLike) ||
    (leftIsBooleanLike && rightIsBooleanLike)) {
    return createSourceNode(node, [
      openParen,
      leftChunks,
      ` ${brsOperator} `,
      rightChunks, // Keep as-is when types match
      closeParen
    ]);
  }

  // Case 1: Right is string-like, left is not - convert left to string
  if (rightIsStringLike && !leftIsStringLike) {
    return createSourceNode(node, [
      openParen,
      createSourceNode(node.left, [`hs_toString(`, leftChunks, `)`]), // Convert any non-string type to string
      ` ${brsOperator} `,
      rightChunks,
      closeParen
    ]);
  }

  // Case 2: Left is string-like, right is not - convert right to string
  if (leftIsStringLike && !rightIsStringLike) {
    return createSourceNode(node, [
      openParen,
      leftChunks,
      ` ${brsOperator} `,
      createSourceNode(node.right, [`hs_toString(`, rightChunks, `)`]), // Convert any non-string type to string
      closeParen
    ]);
  }

  // Case 3: Right is number-like, left is not - convert left to number
  if (rightIsNumberLike && !leftIsNumberLike) {
    return createSourceNode(node, [
      openParen,
      createSourceNode(node.left, [`hs_Number(`, leftChunks, `)`]), // Convert any non-number type to number
      ` ${brsOperator} `,
      rightChunks,
      closeParen
    ]);
  }

  // Case 4: Left is number-like, right is not - convert right to number
  if (leftIsNumberLike && !rightIsNumberLike) {
    return createSourceNode(node, [
      openParen,
      leftChunks,
      ` ${brsOperator} `,
      createSourceNode(node.right, [`hs_Number(`, rightChunks, `)`]), // Convert any non-number type to number
      closeParen
    ]);
  }

  // Case 5: Right is boolean-like, left is not - convert left to boolean
  if (rightIsBooleanLike && !leftIsBooleanLike) {
    return createSourceNode(node, [
      openParen,
      createSourceNode(node.left, [`hs_truthy(`, leftChunks, `)`]), // Convert any non-boolean type to boolean
      ` ${brsOperator} `,
      rightChunks,
      closeParen
    ]);
  }

  // Case 6: Left is boolean-like, right is not - convert right to boolean
  if (leftIsBooleanLike && !rightIsBooleanLike) {
    return createSourceNode(node, [
      openParen,
      leftChunks,
      ` ${brsOperator} `,
      createSourceNode(node.right, [`hs_truthy(`, rightChunks, `)`]), // Convert any non-boolean type to boolean
      closeParen
    ]);
  }

  if (isComparisonOperator && leftIsBasicType && rightIsBasicType) {
    return createSourceNode(node, [
      openParen,
      leftChunks,
      ` ${brsOperator} `,
      rightChunks,
      closeParen
    ]);
  }

  addTranspileDiagnostic(
    DiagnosticMessages.unhandledBinaryExpression(node.operator, (node.left as any)?.tsNode?.getText(), (node.right as any)?.tsNode?.getText()),
    state
  );
  // Fallback: If no specific conversion is needed, just return the original chunks
  return createSourceNode(node, [
    openParen,
    leftChunks,
    ` ${brsOperator} `,
    rightChunks,
    closeParen
  ]);
}

export function handleBinaryExpression(node: BinaryExpression, state: TranspileState) {

  const leftNode = chunks(node.left);
  const rightNode = chunks(node.right);

  const op = formatOperator(node.operator);
  if (op === '??') {
    return createNullishCoalescingExpression(state.nodePath, state, leftNode, rightNode);
  } else if (op === 'instanceof') {
    return createSourceNode(node, [`hs_isInstanceOf(`, leftNode, `, "`, rightNode, `")`]);
  } else if (op === 'typeof') {
    return createSourceNode(node, [`hs_type(`, leftNode, `)`]);
  }

  //check for any need to manipulate the types of the operands
  const result = onBinaryExpression(node, state)
  if (result) {
    return result;
  }
}
