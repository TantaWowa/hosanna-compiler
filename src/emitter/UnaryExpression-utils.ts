/*******************************************************************
 * Mediates types for binary expressions.
 *******************************************************************/

import { stringConversion } from './string-utils.js';
import type {
  ConditionalExpression, LogicalExpression, MemberExpression, OptionalMemberExpression, UnaryExpression,
} from '../ir/index.js';
import ts from 'typescript';
import { EmissionNode } from '../interfaces.js';
import { createSourceNode, chunks } from './EmitUtils.js';
import { TranspileState } from './TranspileState.js';
import { getDeclarationNode, isNullableType, isOptionalChained, isReferenceCondition, isStateField, isTsTypeBooleanLikeType } from '../TypeUtils.js';
import { isTsTypeNumberLikeType } from '../TypeUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { renderDiscardedVoid, renderNullishConversion } from './TypeofExpression.js';
import { formatOperator } from './brs-utils.js';
import { literalPowerSide } from './BinaryExpression-utils.js';
import { isBrsNodeMethodAccess } from './brs-node-utils.js';
import { getTypeofRokuGlobalFunctionName } from './roku-global-functions.js';
import { getBuildFlagName } from './build-flag-runtime-lookup.js';


/*******************************************************************
 * Mediates types for unary expressions.
 *******************************************************************/

export function onUnaryExpression(node: UnaryExpression & EmissionNode, state: TranspileState) {
  const argumentNode = node.argument as EmissionNode;

  // Get TypeScript node and type
  const argumentTsNode = argumentNode.tsNode;
  const checker = state.file.typeChecker;
  const argumentType = checker.getTypeAtLocation(argumentTsNode);
  const declaration = getDeclarationNode(argumentTsNode, checker);

  return handleCompatibleUnaryExpression(node, argumentType, state, declaration);
}


function handleCompatibleUnaryExpression(
  node: UnaryExpression & EmissionNode,
  argumentType: ts.Type,
  state: TranspileState,
  argumentNode: ts.Node
) {

  const typeChecker = state.file.typeChecker;

  // const isArgumentNullable = isNullableType(argumentType, typeChecker, argumentNode);
  const isArgumentNullable = isNullableType(argumentType, typeChecker, (node.argument as any).tsNode);
  const argumentIsNumberLike = isTsTypeNumberLikeType(argumentType, typeChecker) && !isArgumentNullable;
  const argumentIsBooleanLike = isTsTypeBooleanLikeType(argumentType);

  const argument = node.argument;

  //this should let us know if this is the case _anywhere_
  const isComputedOrOptionalAccess = argument.type === "MemberExpression" && (argument as MemberExpression).computed || argument.type === "OptionalMemberExpression" || isOptionalChained((argument as any).tsNode);
  const argumentIsStrictlyBoolean = argumentIsBooleanLike && !isArgumentNullable && !isComputedOrOptionalAccess && !isStateField(argument as any, state);

  const brsOperator = formatOperator(node.operator);

  // Check if the type is actually invalid for this operator before emitting diagnostic
  const isTypeInvalid = (brsOperator === "-" && !argumentIsNumberLike) ||
                       (!["not", "!", "not "].includes(brsOperator) && !argumentIsBooleanLike && !argumentIsNumberLike);

  if (isTypeInvalid) {
    // Add diagnostic for invalid unary operator usage
    addTranspileDiagnostic(DiagnosticMessages.unaryOperatorOnInvalidType(brsOperator), state, false);
  }

  if (brsOperator === "+" && argumentIsNumberLike) {
    return createSourceNode(node, ['+ ', chunks(argument)]);
  }

  if (brsOperator === "-" && argumentIsNumberLike) {
    if (argument.type === 'UnaryExpression' && argument.operator === '-' && literalPowerSide(state.nodePath)) {
      return createSourceNode(node, ['-(', chunks(argument), ')']);
    }
    return createSourceNode(node, [`${brsOperator}`, chunks(node.argument)]);
  }

  if (brsOperator === "not" || brsOperator === "!") {
    //check if we are coercing with !!
    if (node.operator === "!" && argument.type === "UnaryExpression" && (argument as UnaryExpression).operator === "!") {
      return createSourceNode(node, [`hs_truthy(`, chunks(argument), `)`]);
    }
    if (isReferenceCondition(argument as EmissionNode, state)) {
      return createSourceNode(node, ['(', ...chunks(argument), ' = invalid)']);
    }
    if (argumentIsStrictlyBoolean) {
      // return createSourceNode(node, [`not `, chunks(node.argument)]);
      //More secure; but slower
      return createSourceNode(node, [`not `, '(true = ', chunks(node.argument), ')']);
    } else if (argumentIsBooleanLike) {
      // return createSourceNode(node, [`not `, chunks(node.argument)]);
      //More secure; but slower
      return createSourceNode(node, [`not `, '(true = ', chunks(node.argument), ')']);
    } else {
      //More secure; but slower
      return createSourceNode(node, [`not `, 'hs_truthy(', chunks(node.argument), ')']);
    }
  }

  if (argumentIsStrictlyBoolean) {
    return createSourceNode(node, [`${brsOperator} `, chunks(node.argument)]);
  } else {
    if (argumentIsBooleanLike) {
      // return createSourceNode(node, [`${brsOperator} `, chunks(node.argument)]);
      //More secure; but slower
      return createSourceNode(node, [`${brsOperator} `, '(true = ', chunks(node.argument), ')']);
    }
  }

  //More secure; but slower
  return createSourceNode(node, [`${brsOperator} `, '(true = ', chunks(node.argument), ')']);

  // return createSourceNode(node, [`${brsOperator} `, chunks(node.argument)]);
}

export function handleUnaryExpression(node: UnaryExpression, state: TranspileState) {
  if (isStatementPositionVoidExpression(node, state)) {
    return createSourceNode(node, expressionMayHaveSideEffects(node.argument) ? chunks(node.argument) : '');
  }

  if (node.operator === 'void') {
    const discarded = renderDiscardedVoid(node, state);
    if (discarded) return discarded;
  }

  if (node['isBooleanCoalescing']) {
    return createSourceNode(node, chunks(node.argument));
  }

  if (node['transformedToHsTruthy']) {
    return createSourceNode(node, [
      'hs_truthy(',
      chunks((node as UnaryExpression).argument), // The inner argument (e.g., 'b')
      ')'
    ]);
  }

  if (node['negatedBooleanCoalescing']) {
    // We're handling !!!x → not (true = hs_truthy(x))
    const innerMost = (node.argument as UnaryExpression).argument as UnaryExpression;
    return createSourceNode(node, ['not hs_truthy(', chunks(innerMost.argument), ')']);
  }

  const op = formatOperator(node.operator);
  const argumentNode = chunks(node.argument);

  if (op === 'typeof') {
    const arg = node.argument;
    const buildFlagName = getBuildFlagName(arg);
    if (buildFlagName) {
      addTranspileDiagnostic(DiagnosticMessages.buildFlagRuntimeLookupNotSupported(buildFlagName), state);
    }
    const rokuGlobalFunctionName = getTypeofRokuGlobalFunctionName(arg);
    if (rokuGlobalFunctionName) {
      addTranspileDiagnostic(DiagnosticMessages.typeofRokuGlobalFunction(rokuGlobalFunctionName), state);
    }
    if ((arg.type === 'MemberExpression' || arg.type === 'OptionalMemberExpression') &&
        isBrsNodeMethodAccess(arg, state)) {
      addTranspileDiagnostic(DiagnosticMessages.typeofOnBrsNodeMethodCausesCrash(), state);
    }
    const result = renderNullishConversion(arg, state, 'typeof');
    if (result && state.nodePath.parent.type === 'ExpressionStatement') {
      return createSourceNode(node, ['hs_discard(', result, ')']);
    }
    return createSourceNode(node, result ?? ['hs_typeof(', argumentNode, ')']);
  } else if (node.operator === '~') {
    addTranspileDiagnostic(DiagnosticMessages.bitwiseOperatorPolyfill(node.operator), state, false);
    return createSourceNode(node, [`hs_bitwise_not(`, argumentNode, `)`]);
  } else if (node.operator === 'delete') {
    if (node['isClosureCaptured']) {
      // Not supported
      addTranspileDiagnostic(DiagnosticMessages.closureVariableModification(), state, false);
      return undefined;
    }

    // Ensure the argument is a MemberExpression
    if (node.argument.type === 'MemberExpression') {
      const objectNode = chunks(node.argument.object);
      const propertyNode = node.argument.property;
      const isComputed = node.argument.computed; // bracket notation

      if (!isComputed) {
        // Case 1: Dot notation (e.g., delete obj.property or delete obj.$special)
        if (propertyNode.type === 'Identifier') {
          // Identifiers (including those starting with $) need quotes for BRS
          return createSourceNode(node, [
            `hs_delete(`,
            objectNode,
            `, "`,
            propertyNode.name,
            `")`
          ]);
        } else {
          console.error(`Unexpected property type in non-computed MemberExpression: ${propertyNode.type}`);
          addTranspileDiagnostic(DiagnosticMessages.unexpectedDeleteOperatorArgs(), state);
          return undefined;
        }
      } else {
        // Case 2 & 3: Bracket notation (e.g., delete obj['property'] or delete obj[key])
        if (propertyNode.type === 'StringLiteral' || propertyNode.type === 'NumericLiteral') {
          // Case 2: Literal string key (e.g., delete obj['property'])
          return createSourceNode(node, [
            `hs_delete(`,
            objectNode,
            `, "`,
            `${propertyNode.value}`, // Use .value for StringLiteral
            `")`
          ]);
        } else {
          // Case 3: Computed expression (e.g., delete obj[key] or delete obj[key + ''])
          return createSourceNode(node, [
            `hs_delete(`,
            objectNode,
            `, `,
            stringConversion(propertyNode, state),
            `)`
          ]);
        }
      }
    } else {
      console.error(`Unexpected argument type for delete operator: ${node.argument.type}`);
      addTranspileDiagnostic(DiagnosticMessages.unsupportedUseOfDeleteOperator(), state);
      return undefined;
    }
  }

  // Fallback to generic unary expression handling
  return onUnaryExpression(node, state);
}

export function expressionMayHaveSideEffects(node: any): boolean {
  if (!node) {
    return false;
  }

  switch (node.type) {
    case 'CallExpression':
    case 'OptionalCallExpression':
    case 'NewExpression':
    case 'AssignmentExpression':
    case 'UpdateExpression':
    case 'AwaitExpression':
      return true;
    case 'UnaryExpression':
      return (node as UnaryExpression).operator === 'delete' || expressionMayHaveSideEffects((node as UnaryExpression).argument);
    case 'MemberExpression':
    case 'OptionalMemberExpression': {
      const member = node as MemberExpression | OptionalMemberExpression;
      return expressionMayHaveSideEffects(member.object) ||
        (member.computed && expressionMayHaveSideEffects(member.property));
    }
    case 'LogicalExpression': {
      const logical = node as LogicalExpression;
      return expressionMayHaveSideEffects(logical.left) || expressionMayHaveSideEffects(logical.right);
    }
    case 'ConditionalExpression': {
      const conditional = node as ConditionalExpression;
      return expressionMayHaveSideEffects(conditional.test) ||
        expressionMayHaveSideEffects(conditional.consequent) ||
        expressionMayHaveSideEffects(conditional.alternate);
    }
    case 'BinaryExpression': {
      return expressionMayHaveSideEffects(node.left) || expressionMayHaveSideEffects(node.right);
    }
    case 'SequenceExpression':
      return node.expressions?.some(expressionMayHaveSideEffects) ?? false;
    case 'TSAsExpression':
    case 'TSNonNullExpression':
      return expressionMayHaveSideEffects(node.expression);
    default:
      return false;
  }
}

function isStatementPositionVoidExpression(node: UnaryExpression, state: TranspileState): boolean {
  if (node.operator !== 'void') {
    return false;
  }

  const irParent = state.nodePath?.parent as any;
  if (irParent?.type === 'ExpressionStatement' && irParent.expression === node) {
    return true;
  }

  const tsNode = (node as EmissionNode).tsNode;
  return Boolean(tsNode && ts.isVoidExpression(tsNode) && ts.isExpressionStatement(tsNode.parent));
}

export function onEnterUnaryExpression(node: UnaryExpression, state: TranspileState) {
  if (node.operator !== '!') return;

  let depth = 1;
  let current = node.argument;

  while (current?.type === 'UnaryExpression' && current.operator === '!') {
    depth++;
    current = current.argument;
  }

  if (depth > 3) {
    addTranspileDiagnostic(DiagnosticMessages.tooManyNotsUnsupported(), state);
    return;
  }

  if (depth === 3) {
    // Mark outermost `!` for negated boolean coalescing
    node['negatedBooleanCoalescing'] = true;

    // Mark the middle `!` for truthy coercion
    const middle = node.argument as UnaryExpression;
    middle['isBooleanCoalescing'] = true;

    // Mark the innermost `!` as the actual `!!x` to be passed through
    const inner = middle.argument as UnaryExpression;
    inner['isBooleanCoalescing'] = true;

  } else if (depth === 2) {
    // This is just `!!x` → hs_truthy(x)

    // Mark the outer `!` to wrap in hs_truthy(...)
    node['transformedToHsTruthy'] = true;

    // Mark the inner `!` to pass through the argument
    const inner = node.argument as UnaryExpression;
    inner['isBooleanCoalescing'] = true;
  }
}
