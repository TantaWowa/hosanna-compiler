import { minMaxAssignment } from './NumericMinMax.js';
import { isMemberExpression, type AssignmentExpression, type Identifier, type MemberExpression } from '../ir/index.js';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { createSourceNode, chunks, isIdentifier, wrapChunksForRoLongIntegerTarget, isTypeRoLongInteger, Chunks, HsIndent, HsOutdent, getTempVariableName } from './EmitUtils';
import { TranspileState } from './TranspileState';
import { getCachedType, isNodeArrayLike, shouldDiagnoseUndeclaredMemberWriteOnCallableReference } from '../TypeUtils';
import { formatOperator } from './brs-utils';
import { OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES } from './NullishCoalescing-utils';
import { widenMultiplicationLiteralChunks } from './BinaryExpression-utils';

function asChunkArray(value: Chunks): any[] {
  return Array.isArray(value) ? value : [value];
}

function isLogicalAssignmentOperator(operator: string): boolean {
  return operator === '&&=' || operator === '||=' || operator === '??=';
}

function isBitwiseAssignmentOperator(operator: string): boolean {
  return operator === '&=' || operator === '|=' || operator === '^=';
}

function buildCompoundValue(operator: string, leftChunks: Chunks, rightChunks: Chunks): any[] {
  const left = asChunkArray(leftChunks);
  const right = asChunkArray(rightChunks);
  switch (operator) {
    case '<<=':
      return ['hs_left_shift(', ...left, ', ', ...right, ')'];
    case '>>=':
      return ['hs_right_shift(', ...left, ', ', ...right, ')'];
    case '>>>=':
      return ['hs_unsigned_right_shift(', ...left, ', ', ...right, ')'];
    case '&=':
      return ['hs_bitwise_and(', ...left, ', ', ...right, ')'];
    case '|=':
      return ['hs_bitwise_or(', ...left, ', ', ...right, ')'];
    case '^=':
      return ['hs_bitwise_xor(', ...left, ', ', ...right, ')'];
    case '%=':
      return ['hs_remainder(', ...left, ', ', ...right, ')'];
    default:
      return [...left, ' ', formatOperator(operator.replace('=', '')), ' ', ...right];
  }
}

function buildLogicalAssignmentStatement(node: AssignmentExpression, operator: string, getterChunks: Chunks, rightChunks: Chunks, writeValue: (valueChunks: Chunks) => any[]): any[] {
  const tempVarName = getTempVariableName();
  const condition =
    operator === '&&='
      ? [`hs_truthy(${tempVarName})`]
      : operator === '||='
        ? [`not hs_truthy(${tempVarName})`]
        : [`${tempVarName} = invalid`];

  return [
    `${tempVarName} = `,
    getterChunks,
    '\n',
    `if `,
    ...condition,
    ` then\n`,
    HsIndent,
    ...writeValue(rightChunks),
    '\n',
    HsOutdent,
    `end if`
  ];
}

/**
 * Order-independent closure-write detection: the isClosureCaptured instance
 * flag is set by capture analysis, which in large project files can run after
 * this assignment renders — the write then slipped through undiagnosed and
 * emitted broken BRS (device compile error &h02). Resolve the binding through
 * lexical scopes instead: a write from a nested function to a local declared in
 * an outer function is the unsupported pattern regardless of pass ordering.
 */
export function isClosureWriteToOuterLocal(left: unknown, state: TranspileState): boolean {
  if (!isIdentifier(left)) {
    return false;
  }
  const path = state.nodePath;
  if (!path || !path.scope) {
    return false;
  }
  const binding = path.scope.getBinding((left as Identifier).name);
  if (!binding) {
    return false;
  }
  const bindingFunction = binding.scope.getFunctionParent();
  const currentFunction = path.scope.getFunctionParent();
  if (!bindingFunction || !currentFunction || bindingFunction === currentFunction) {
    return false;
  }
  return true;
}

/**
 * BrightScript assignments are statements: in any value position (`y = (x = v)`,
 * `foo(x = v)`, `return x = v`, arrow expression bodies, ...) the emitted `=`
 * would parse as a comparison and silently produce a boolean. For-init/update
 * and comma-lists inside them render as statements, so those are fine, as are
 * erased wrappers around statement-level assignments (`(x = v) as any;`,
 * `(x = v)!;`, statement-position `void (x = v);`).
 */
function isAssignmentInValuePosition(state: TranspileState): boolean {
  let currentPath = state.nodePath;
  let parentPath = currentPath?.parentPath;
  if (!currentPath || !parentPath) {
    return false;
  }

  // Walk out of type-level wrappers that are erased in the output, and out of
  // a statement-position `void`, whose operand renders as its own statement
  while (parentPath) {
    const wrapper = parentPath.node as any;
    const isErasedWrapper = OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(wrapper.type) && wrapper.expression === currentPath.node;
    const isStatementVoid = wrapper.type === 'UnaryExpression' && wrapper.operator === 'void'
      && wrapper.argument === currentPath.node && parentPath.parentPath?.isExpressionStatement();
    if (!isErasedWrapper && !isStatementVoid) {
      break;
    }
    currentPath = parentPath;
    parentPath = currentPath.parentPath;
  }
  if (!parentPath) {
    return false;
  }

  if (parentPath.isExpressionStatement()) {
    return false;
  }
  const parent = parentPath.node as any;
  const node = currentPath.node;
  if (parent.type === 'ForStatement' && (parent.init === node || parent.update === node)) {
    return false;
  }
  // Expression-bodied arrows (`v => obj.value = v`) render the assignment as
  // the function body statement; the value is not returned or consumed.
  if (parent.type === 'ArrowFunctionExpression' && parent.body === node) {
    return false;
  }
  if (parent.type === 'SequenceExpression') {
    const grandparent = parentPath.parentPath?.node as any;
    if (grandparent?.type === 'ForStatement' && (grandparent.init === parent || grandparent.update === parent)) {
      return false;
    }
  }
  return true;
}

function getAssignmentMember(node: AssignmentExpression): MemberExpression | undefined {
  let target = node.left as any;
  while (OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(target.type) && target.expression) {
    target = target.expression;
  }
  return isMemberExpression(target) ? target : undefined;
}

function clearAssignmentStatementChainMarker(state: TranspileState) {
  let path = state.nodePath;
  let parentPath = path.parentPath;
  while (parentPath && OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(parentPath.node.type)
    && (parentPath.node as any).expression === path.node) {
    path = parentPath;
    parentPath = path.parentPath;
  }
  if (parentPath?.isExpressionStatement()) {
    // A cast/non-null wrapper hides the assignment from the statement renderer's
    // direct AssignmentExpression check. It must not prepend `temporary =`.
    parentPath.node['hasIllegalChain'] = false;
  }
}

export function handleAssignmentExpression(node: AssignmentExpression, state: TranspileState) {
  const isLiveCellLeft = Boolean(node.left['isLiveClosureBinding']);
  if (!isLiveCellLeft && (node.left['isClosureCaptured'] || isClosureWriteToOuterLocal(node.left, state))) {
    //not supported - like sum = sum + 1
    addTranspileDiagnostic(DiagnosticMessages.closureVariableModification(), state);
    return undefined;
  }
  if (isAssignmentInValuePosition(state)) {
    addTranspileDiagnostic(DiagnosticMessages.assignmentExpressionValueNotSupported(), state);
    return undefined;
  }
  if (node['alternateStatement']) {
    return createSourceNode(node, [node['alternateStatement']]);
  }

  if (isMemberExpression(node.left)) {
    const objectTs = ((node.left as MemberExpression).object as any)?.tsNode;
    if (shouldDiagnoseUndeclaredMemberWriteOnCallableReference(state.file.typeChecker, objectTs, node.left)) {
      addTranspileDiagnostic(DiagnosticMessages.memberAssignmentOnCallableReference(), state);
      return undefined;
    }
  }

  if (node.operator === '>>>=') {
    addTranspileDiagnostic(DiagnosticMessages.unsignedRightShiftPolyfill(), state, false);
  } else if (isBitwiseAssignmentOperator(node.operator)) {
    addTranspileDiagnostic(DiagnosticMessages.bitwiseOperatorPolyfill(node.operator), state, false);
  } else if (isLogicalAssignmentOperator(node.operator)) {
    addTranspileDiagnostic(DiagnosticMessages.logicalCompoundAssignmentLowered(node.operator), state, false);
  }

  // Check for array.length = value assignments
  if (isMemberExpression(node.left) && !node.left.computed) {
    const leftMember = node.left as MemberExpression;
    const propertyName = (leftMember.property as Identifier)?.name;
    if (propertyName === 'length' && isNodeArrayLike(state, leftMember.object)) {
      const lengthGetterChunks = [
        chunks(leftMember.object),
        '?.count?()'
      ];
      const writeArrayLength = (valueChunks: Chunks) => [
        'hs_resize_array(',
        chunks(leftMember.object),
        ', ',
        valueChunks,
        ')'
      ];

      if (isLogicalAssignmentOperator(node.operator)) {
        const rightChunks = node.right['getter_chunks'] || chunks(node.right);
        return createSourceNode(node, buildLogicalAssignmentStatement(node, node.operator, lengthGetterChunks, rightChunks, writeArrayLength));
      }

      // Handle compound assignments (e.g., array.length += 1)
      if (node.operator !== '=') {
        // For compound assignments, we need to read current length, apply operator, then resize
        const rightChunks = node.right['getter_chunks'] || chunks(node.right);
        return createSourceNode(node, writeArrayLength(buildCompoundValue(node.operator, lengthGetterChunks, rightChunks)));
      } else {
        // Simple assignment: array.length = value
        const rightChunks = node.right['getter_chunks'] || chunks(node.right);
        return createSourceNode(node, writeArrayLength(rightChunks));
      }
    }
  }

  if (isIdentifier(node.left) && !isLiveCellLeft) {
    const varName = (node.left as Identifier).name;

    // Check if this identifier is an exported module variable
    if (state.file.usedModuleIdentifiers.has(varName)) {
      const refText = `__hs_m_${state.file.moduleName}().${varName}`;
      // Replace the assignment with the module accessor
      if (isLogicalAssignmentOperator(node.operator)) {
        return createSourceNode(node, buildLogicalAssignmentStatement(
          node,
          node.operator,
          refText,
          chunks(node.right),
          valueChunks => [refText, ' = ', valueChunks]
        ));
      } else if (node.operator !== '=' && !['+=', '-=', '*=', '/='].includes(node.operator)) {
        return createSourceNode(node, [
          refText,
          ` = `,
          ...buildCompoundValue(node.operator, refText, chunks(node.right))
        ]);
      } else {
        const rawRight = chunks(node.right);
        return createSourceNode(node, [
          refText,
          ` ${node.operator} `,
          node.operator === '*=' ? widenMultiplicationLiteralChunks(rawRight) : rawRight
        ]);
      }
    }
  }

  if (node.operator === '=' && node.left.type === 'Identifier' && !isLiveCellLeft &&
      state.nodePath.parentPath?.isExpressionStatement() && state.nodePath.parentPath.parentPath?.isBlockStatement()) {
    const selection = minMaxAssignment(node.left, node.right, state);
    if (selection) return selection;
  }

  // const typeChecker = state.file.typeChecker;
  // const leftType = getCachedType(typeChecker, (node.left as any).tsNode);
  // const rightType = getCachedType(typeChecker, (node.right as any).tsNode);

  // if (
  //   isNodeArrayLike(state, node.left) &&
  //   isStrictBooleanArrayType(leftType, typeChecker) &&
  //   isNodeArrayLike(state, node.right) &&
  //   isAnyArrayType(rightType, typeChecker)
  // ) {
  //   addTranspileDiagnostic(DiagnosticMessages.closureVariableModification(), state);
  // }


  const rawRightChunks = node.right['getter_chunks'] || chunks(node.right);
  const rightChunks = node.operator === '*=' ? widenMultiplicationLiteralChunks(rawRightChunks) : rawRightChunks;
  const member = getAssignmentMember(node);
  const structuralWrite = member?.['structuralRead'];
  const indirectMember = structuralWrite || member?.['preserveObjectKeyCase'] ? member : undefined;
  if (indirectMember) clearAssignmentStatementChainMarker(state);

  // Wrap RHS with hs_makeLong when assigning to roLongInteger plain slot (MemberExpression, not Identifier)
  let wrapLong = Boolean(node.left['isLiveClosureBindingRoLong']);
  if (!wrapLong && (indirectMember || isMemberExpression(node.left))) {
    const leftTsNode = ((indirectMember || node.left) as any).tsNode;
    const leftType = leftTsNode ? getCachedType(state.file.typeChecker, leftTsNode) : undefined;
    wrapLong = isTypeRoLongInteger(leftType, state);
  }
  const finalRightChunks = wrapChunksForRoLongIntegerTarget(rightChunks, wrapLong, state);

  const isLeftDecoratorAssignment = node.left['is_decorator_state_assignment'] || node.left['is_decorator_layoutState_assignment'] || node.left['is_vague_field'] || node.left['is_vague_computed_access'];
  if (isLeftDecoratorAssignment || node.left['is_setter']) {
    const writeSetterValue = (valueChunks: Chunks) => [
      chunks(node.left),
      (isLeftDecoratorAssignment) ? '' : `(`,
      valueChunks,
      `)`
    ];

    if (node.operator === '=') {
      //TODO might need to see if we can get a different opreator to equal here
      return createSourceNode(node, writeSetterValue(finalRightChunks));
    } else {
      if (isLogicalAssignmentOperator(node.operator)) {
        return createSourceNode(node, buildLogicalAssignmentStatement(
          node,
          node.operator,
          node.left['getter_chunks'],
          finalRightChunks,
          writeSetterValue
        ));
      }
      //handle compound assignment (e.g.  +=, -=, etc.)
      const compoundChunks = wrapLong
        ? wrapChunksForRoLongIntegerTarget(buildCompoundValue(node.operator, node.left['getter_chunks'], rightChunks), true, state)
        : buildCompoundValue(node.operator, node.left['getter_chunks'], rightChunks);
      return createSourceNode(node, writeSetterValue(compoundChunks));
    }
  } else if (node['alternateAssignment']) {
    // Handle static member assignment - include setter flag if present
    const setterFlag = node['isStaticSetter'] ? ', invalid, true' : '';
    const writeStaticValue = (valueChunks: Chunks) => {
      const valueArr = asChunkArray(valueChunks);
      return [
        node['alternateAssignment'],
        '(',
        ...valueArr,
        ')',
        setterFlag,
        ')'
      ];
    };

    if (node.operator === '=') {
      // Simple assignment
      const valueChunks = Array.isArray(finalRightChunks) ? finalRightChunks : [finalRightChunks];
      return createSourceNode(node, [node['alternateAssignment'], ...valueChunks, setterFlag, ')']);
    } else {
      // Compound assignment (e.g., +=, -=, *=, /=)
      // For compound assignments, we need to read current value, apply operation, then set
      const getterChunks = node['getter_chunks'] || chunks(node.left);
      if (isLogicalAssignmentOperator(node.operator)) {
        return createSourceNode(node, buildLogicalAssignmentStatement(
          node,
          node.operator,
          getterChunks,
          finalRightChunks,
          writeStaticValue
        ));
      }
      const valueToPass = wrapLong ? wrapChunksForRoLongIntegerTarget(buildCompoundValue(node.operator, getterChunks, rightChunks), true, state) : buildCompoundValue(node.operator, getterChunks, rightChunks);

      return createSourceNode(node, writeStaticValue(valueToPass));
    }
  }
  if (node.operator === '=' && structuralWrite) {
    return createSourceNode(node, ['hs_write_interface_field(', chunks(member.object),
      `, "${(member.property as Identifier).name}", `, finalRightChunks, ')']);
  }
  if (node.operator !== '=' && indirectMember) {
    // JavaScript resolves the target reference and reads its value before evaluating the
    // RHS. Capture both: repeating `getItem()` or a nested/indexed receiver can select a
    // different object, and the RHS can mutate either the receiver path or its old value.
    const receiverName = getTempVariableName();
    const propertyName = (indirectMember.property as Identifier).name.replace(/&$/, '');
    const readValue = structuralWrite
      ? ['hs_read_interface_field(', receiverName, ', "', propertyName, '")']
      : [receiverName, '.', propertyName];
    const writeValue = (valueChunks: Chunks) => structuralWrite
      ? ['hs_write_interface_field(', receiverName, ', "', propertyName, '", ', valueChunks, ')']
      : [receiverName, '["', propertyName, '"] = ', valueChunks];
    const prefixChunks = [receiverName, ' = ', chunks(indirectMember.object), '\n'];

    if (isLogicalAssignmentOperator(node.operator)) {
      return createSourceNode(node, [
        ...prefixChunks,
        ...buildLogicalAssignmentStatement(node, node.operator, readValue, finalRightChunks, writeValue)
      ]);
    }

    // The original RHS is a single operand. Keep that grouping when replacing an
    // assignment operator with a binary operation (e.g. `x *= a + b`).
    const valueName = getTempVariableName();
    const compoundChunks = buildCompoundValue(node.operator, valueName, ['(', rightChunks, ')']);
    return createSourceNode(node, [
      ...prefixChunks,
      valueName, ' = ', ...readValue, '\n',
      ...writeValue(wrapChunksForRoLongIntegerTarget(compoundChunks, wrapLong, state))
    ]);
  }
  if (isLogicalAssignmentOperator(node.operator)) {
    // Use the LHS's distinct read form when it has one (e.g. case-preserving bracket writes
    // read back via case-insensitive dot-get so legacy lowercased keys are still found).
    return createSourceNode(node, buildLogicalAssignmentStatement(
      node,
      node.operator,
      node.left['getter_chunks'] || chunks(node.left),
      finalRightChunks,
      valueChunks => [chunks(node.left), ' = ', valueChunks]
    ));
  }
  // Compound assignment to roLongInteger: expand to left = hs_makeLong(left op right)
  if (wrapLong && node.operator !== '=') {
    const getterChunks = node.left['getter_chunks'] || chunks(node.left);
    return createSourceNode(node, [
      chunks(node.left),
      ' = ',
      wrapChunksForRoLongIntegerTarget(buildCompoundValue(node.operator, getterChunks, rightChunks), true, state)
    ]);
  }
  // Compound assignment where the LHS has a distinct read form (case-preserving bracket
  // writes): expand `obj.Prop += x` to `obj["Prop"] = obj.Prop + (x)` — bracket write keeps
  // the stored key's exact case, dot read stays case-insensitive so a legacy lowercased key
  // (written by an older build) is still found instead of reading invalid.
  if (node.operator !== '=' && node.left['getter_chunks']) {
    return createSourceNode(node, [
      chunks(node.left),
      ' = ',
      buildCompoundValue(node.operator, node.left['getter_chunks'], finalRightChunks)
    ]);
  }
  if (node.operator !== '=' && (isLiveCellLeft || !['+=', '-=', '*=', '/='].includes(node.operator))) {
    const compoundRight: Chunks = isLiveCellLeft
      ? ['(', ...asChunkArray(finalRightChunks), ')']
      : finalRightChunks;
    const compoundExpr = buildCompoundValue(node.operator, chunks(node.left), compoundRight);
    return createSourceNode(node, [
      chunks(node.left),
      ' = ',
      wrapLong ? wrapChunksForRoLongIntegerTarget(compoundExpr, true, state) : compoundExpr
    ]);
  }
  return createSourceNode(node, [
    chunks(node.left),
    ` ${node.operator} `,
    finalRightChunks
  ]);
}
