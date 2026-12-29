import { stringConversion } from './string-utils.js';
import {
  isForStatement, isIdentifier, isMemberExpression, isNumericLiteral, isStringLiteral, isThisExpression,
  type Identifier, type MemberExpression, type NodePath, type UpdateExpression,
} from '../ir/index.js';
import ts from 'typescript';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { SlowCodeReason } from '../HsFile';
import { getCachedType, shouldDiagnoseUndeclaredMemberWriteOnCallableReference } from '../TypeUtils';
import { isTypeRoLongInteger } from './EmitUtils';
import { createSourceNode, chunks, getTempVariableName } from './EmitUtils';
import { TranspileState } from './TranspileState';
import { OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES } from './NullishCoalescing-utils';

/** Only statement positions may expand an update to a BrightScript assignment. */
export function getUpdateStatementContextPath(startPath: NodePath | null | undefined) {
  let path = startPath;
  let parentPath = path?.parentPath;
  while (parentPath && OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(parentPath.node.type)) {
    path = parentPath;
    parentPath = path.parentPath;
  }
  if (!path || !parentPath) return undefined;
  if (parentPath.isExpressionStatement()) return parentPath;
  const parent = parentPath.node;
  if (isForStatement(parent)) {
    return parent.init === path.node || parent.update === path.node ? parentPath : undefined;
  }
  if (parentPath.isSequenceExpression()) {
    const grandparent = parentPath.parentPath?.node;
    return isForStatement(grandparent) && (grandparent.init === parent || grandparent.update === parent)
      ? parentPath.parentPath : undefined;
  }
  return undefined;
}

function getUpdateStatementContext(state: TranspileState) {
  return getUpdateStatementContextPath(state.nodePath);
}

export function unwrapUpdateArgument(node: UpdateExpression) {
  let argument = node.argument;
  while (OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(argument.type) && (argument as any).expression) {
    argument = (argument as any).expression;
  }
  return argument;
}

function resolveModuleIdentifierUpdateTarget(
  argument: Identifier,
  state: TranspileState
): { target: string; field: string } | undefined {
  if ((argument as any)['isGlobalBrsFunc']) {
    return undefined;
  }
  const binding = state.nodePath.scope.getBinding(argument.name);
  if (!binding || !binding.scope.path.isProgram()) {
    return undefined;
  }
  if (!state.file['hs-skip-module'] && state.file.usedModuleIdentifiers.has(argument.name)) {
    const inOwnModuleCreate = (state as any).__moduleCreateContext === state.file.moduleName;
    const inOwnModuleInit = (state as any).__moduleInitContext === state.file.moduleName;
    const target = inOwnModuleCreate
      ? 'module'
      : (inOwnModuleInit ? 'm' : `__hs_m_${state.file.moduleName}()`);
    return { target, field: argument.name };
  }
  if ((argument as any)['isHSImport'] && (argument as any)['hsImportItem']) {
    const item = (argument as any)['hsImportItem'];
    const resolvedReference = state.moduleManager.getModuleReferenceText(item.moduleName, item.name);
    const [resolvedModuleName, resolvedItemName] = resolvedReference.split('.');
    if (resolvedModuleName && resolvedItemName) {
      return { target: `__hs_m_${resolvedModuleName}()`, field: resolvedItemName };
    }
  }
  return undefined;
}

function needsReceiverTemp(object: MemberExpression['object']): boolean {
  if (isThisExpression(object)) return false;
  if (isIdentifier(object)) {
    return Boolean((object as any).isHSImport || (object as any).isLiveClosureBinding);
  }
  return true;
}

function needsComputedKeyTemp(property: MemberExpression['property']): boolean {
  if (isNumericLiteral(property) || isStringLiteral(property)) return false;
  if (isIdentifier(property)) {
    return Boolean((property as any).isHSImport || (property as any).isLiveClosureBinding);
  }
  return true;
}

function memberStatementUpdate(node: UpdateExpression, member: MemberExpression, state: TranspileState) {
  const op = node.operator === '++' ? ' + 1' : ' - 1';
  const needsReceiver = needsReceiverTemp(member.object);
  const needsKey = member.computed && member['computedKeyOverride'] === undefined && needsComputedKeyTemp(member.property);

  if (!needsReceiver && !needsKey) {
    const readChunks = member['getter_chunks'] || node.argument['getter_chunks'] || chunks(member);
    return createSourceNode(node, [
      chunks(member),
      ' = ',
      readChunks,
      op
    ]);
  }

  const receiver = needsReceiver ? getTempVariableName() : chunks(member.object);
  const prefix: any[] = needsReceiver ? [receiver, ' = ', chunks(member.object), '\n'] : [];

  let access: any[];
  if (member.computed) {
    const keyOverride = member['computedKeyOverride'];
    const key = keyOverride !== undefined
      ? keyOverride
      : (needsKey ? getTempVariableName() : chunks(member.property));
    if (needsKey) {
      prefix.push(key, ' = ', chunks(member.property), '\n');
    }
    const kind = member['computedAccessKind'];
    if (kind === 'hs_number') {
      access = [receiver, '[hs_number(', key, ')]'];
    } else if (kind === 'hs_toString') {
      access = [receiver, '[', stringConversion(member.property, state, key), ']'];
    } else if (kind === 'hs_safeKey') {
      access = [receiver, '[hs_safeKey(', key, ', ', receiver, ')]'];
    } else {
      access = [receiver, '[', key, ']'];
    }
  } else if (member['usesBracketKey']) {
    access = [receiver, '["', member['usesBracketKey'], '"]'];
  } else if (isIdentifier(member.property) && member.property.name.startsWith('$')) {
    access = [receiver, '["', chunks(member.property), '"]'];
  } else {
    access = [receiver, '.', chunks(member.property)];
  }

  return createSourceNode(node, [
    ...prefix,
    ...access,
    ' = ',
    ...access,
    op
  ]);
}

function casePreservingUpdate(node: UpdateExpression, member: MemberExpression, state: TranspileState, argumentType: ts.Type) {
  const propertyName = (member.property as any).name.replace(/&$/, '');
  const statementContext = getUpdateStatementContext(state);
  if (statementContext) {
    // The receiver has already marked calls followed by property access as an
    // illegal BRS expression chain. This lowering emits assignments, so the
    // expression-statement renderer must not prepend another `temporary =`.
    if (statementContext.isExpressionStatement()) {
      statementContext.node['hasIllegalChain'] = false;
    }
    // Local identifiers have no receiver side effects. Capture other receivers before
    // reading/writing so getItem().hitCount++ and rows[nextIndex()].hitCount++ run once.
    const needsReceiver = needsReceiverTemp(member.object);
    const receiver = needsReceiver ? getTempVariableName() : chunks(member.object);
    return createSourceNode(node, [
      ...(needsReceiver ? [receiver, ' = ', chunks(member.object), '\n'] : []),
      receiver, `["${propertyName}"] = `,
      receiver, `.${propertyName} ${node.operator === '++' ? '+' : '-'} 1`
    ]);
  }

  // A call expression is valid in every value position (return, argument, condition,
  // concise arrow, etc.). The helper captures the receiver and returns the old/new
  // value correctly. LookupCI has dot-read semantics, including legacy lowercase keys.
  state.file.registerSlowNode(node, SlowCodeReason.UpdateOperatorsInLoop);
  return createSourceNode(node, [
    node.prefix ? 'hs_value_object_prefix(' : 'hs_value_object_postfix(',
    chunks(member.object),
    `, "${propertyName}", "${node.operator}", `,
    isTypeRoLongInteger(argumentType, state) ? 'true' : 'false',
    ', true)'
  ]);
}

export function handleUpdateExpression(node: UpdateExpression, state: TranspileState) {
  const operator = node.operator; // '++' or '--'
  const argument = unwrapUpdateArgument(node);
  const isLiveCellArg = Boolean(argument['isLiveClosureBinding']);
  if (!isLiveCellArg && (node['isClosureCaptured'] || node.argument['isClosureCaptured'] || argument['isClosureCaptured'])) {
    addTranspileDiagnostic(
      DiagnosticMessages.closureVariableModification(),
      state,
      false
    );
    return undefined;
  }

  if (isMemberExpression(argument)) {
    const mem = argument;
    const objectTs = (mem.object as any)?.tsNode as ts.Node | undefined;
    if (shouldDiagnoseUndeclaredMemberWriteOnCallableReference(state.file.typeChecker, objectTs, mem)) {
      addTranspileDiagnostic(DiagnosticMessages.memberAssignmentOnCallableReference(), state, false);
      return undefined;
    }
  }

  const typeChecker = state.file.typeChecker;
  const argumentType = getCachedType(typeChecker, (node as any).argument.tsNode);

  if ((argumentType.flags & ts.TypeFlags.NumberLike) === 0) {
    if (argumentType.flags & ts.TypeFlags.StringLike) {
      addTranspileDiagnostic(
        DiagnosticMessages.unsupportedUpdateExpressionOperator(),
        state,
        false
      );
      return undefined;
    }
    if (argumentType.flags & ts.TypeFlags.BooleanLike) {
      addTranspileDiagnostic(
        DiagnosticMessages.unsupportedUpdateExpressionOperator(),
        state,
        false
      );
      return undefined;
    }
    addTranspileDiagnostic(
      DiagnosticMessages.unsupportedUpdateExpressionOperator(),
      state,
      false
    );
    return undefined;
  }

  if (isLiveCellArg) {
    const statementContext = getUpdateStatementContext(state);
    const wrapAsLong = Boolean(argument['isLiveClosureBindingRoLong']) || isTypeRoLongInteger(argumentType, state);
    if (statementContext) {
      if (statementContext.isExpressionStatement()) {
        statementContext.node['hasIllegalChain'] = false;
      }
      const deltaExpr = [chunks(argument), operator === '++' ? ' + 1' : ' - 1'];
      return createSourceNode(node, [
        chunks(argument),
        ' = ',
        ...(wrapAsLong ? ['hs_makeLong(', ...deltaExpr, ')'] : deltaExpr),
      ]);
    }
    const cellTarget = argument['liveCellTarget'];
    return createSourceNode(node, [
      node.prefix ? 'hs_value_object_prefix(' : 'hs_value_object_postfix(',
      cellTarget,
      `, "v", "${operator}"`,
      wrapAsLong ? ', true' : '',
      ')',
    ]);
  }

  if (argument['hsAsyncStateTarget'] && argument['hsAsyncStateKey']) {
    const statementContext = getUpdateStatementContext(state);
    const wrapAsLong = Boolean(argument['hsAsyncStateRoLong']) || isTypeRoLongInteger(argumentType, state);
    if (statementContext) {
      if (statementContext.isExpressionStatement()) {
        statementContext.node['hasIllegalChain'] = false;
      }
      const deltaExpr = [chunks(argument), operator === '++' ? ' + 1' : ' - 1'];
      return createSourceNode(node, [
        chunks(argument),
        ' = ',
        ...(wrapAsLong ? ['hs_makeLong(', ...deltaExpr, ')'] : deltaExpr),
      ]);
    }
    return createSourceNode(node, [
      node.prefix ? 'hs_value_object_prefix(' : 'hs_value_object_postfix(',
      argument['hsAsyncStateTarget'],
      `, "${argument['hsAsyncStateKey']}", "${operator}"`,
      wrapAsLong ? ', true' : '',
      ')',
    ]);
  }

  if (isIdentifier(argument)) {
    const moduleTarget = resolveModuleIdentifierUpdateTarget(argument, state);
    if (moduleTarget) {
      const statementContext = getUpdateStatementContext(state);
      const wrapAsLong = isTypeRoLongInteger(argumentType, state);
      if (statementContext) {
        if (statementContext.isExpressionStatement()) {
          statementContext.node['hasIllegalChain'] = false;
        }
        const ref = `${moduleTarget.target}.${moduleTarget.field}`;
        const deltaExpr = [ref, operator === '++' ? ' + 1' : ' - 1'];
        return createSourceNode(node, [
          ref,
          ' = ',
          ...(wrapAsLong ? ['hs_makeLong(', ...deltaExpr, ')'] : deltaExpr),
        ]);
      }
      return createSourceNode(node, [
        node.prefix ? 'hs_value_object_prefix(' : 'hs_value_object_postfix(',
        moduleTarget.target,
        `, "${moduleTarget.field}", "${operator}"`,
        wrapAsLong ? ', true' : '',
        ')',
      ]);
    }
  }

  if (isMemberExpression(argument) && argument['structuralRead']) {
    const key = (argument.property as Identifier).name;
    const wrapLong = isTypeRoLongInteger(argumentType, state);
    return createSourceNode(node, ['hs_update_interface_field(', chunks(argument.object),
      `, "${key}", "${node.operator}", ${node.prefix}`, wrapLong ? ', true)' : ')']);
  }

  // TODO - what is aternate assginment
  if (node['is_setter']) {
    const isVagueSetter = node.argument['is_vague_field'] || node.argument['is_vague_computed_access'];
    return createSourceNode(node, [
      chunks(node.argument),
      isVagueSetter ? 'hs_value_operation(' : '(hs_value_operation(',
      node.argument['getter_chunks'],
      `,"${node.operator}"))`,
    ]);
  }


  if (node.argument['is_decorator_state_assignment'] || node.argument['is_decorator_layoutState_assignment']) {
    const getterChunks = node.argument['getter_chunks'] || chunks(node.argument);

    return createSourceNode(node, [
      chunks(node.argument),
      getterChunks,
      ` ${node.operator == '++' ? '+' : '-'} 1`,
      `)`
    ]);
  } else if (node['alternateAssignment']) {
    // Handle static member update
    if (node['isStaticSetter']) {
      // For setters, we need to read current value, compute new value, then call setter
      // Extract module/class info from node properties set by MemberExpression handler
      const moduleName = node['staticModuleName'] as string;
      const className = node['staticClassName'] as string;
      const fieldName = node['staticFieldName'] as string;
      const hasGetter = node['hasStaticGetter'] || false;

      if (moduleName && className && fieldName) {
        // Use helper functions to avoid IIFE pattern (which may not work reliably on Roku hardware)
        // Helper functions handle reading current value, computing new value, setting via setter, and returning appropriate value
        if (node.prefix) {
          // Prefix: return the new value
          // Use helper function to avoid IIFE pattern
          return createSourceNode(node, [
            `hs_value_static_member_prefix("${moduleName}", "${className}", "${fieldName}", "${node.operator}", `,
            hasGetter ? 'true' : 'false',
            `)`
          ]);
        } else {
          // Postfix: return the old value
          // Use helper function to avoid IIFE pattern (which may not work reliably on Roku hardware)
          return createSourceNode(node, [
            `hs_value_static_member_postfix("${moduleName}", "${className}", "${fieldName}", "${node.operator}", `,
            hasGetter ? 'true' : 'false',
            `)`
          ]);
        }
      }
      // Fallback if info is missing (shouldn't happen, but be safe)
      const setterFlag = ', true';
      return createSourceNode(node, [node['alternateAssignment'], `invalid, "${node.operator}"${setterFlag})`]);
    }
    // Handle static member update for non-setters - include setter flag if present
    const setterFlag = node['isStaticSetter'] ? ', true' : '';
    return createSourceNode(node, [node['alternateAssignment'], `invalid, "${node.operator}"${setterFlag})`]);
  }
  if (isMemberExpression(argument) && argument['preserveObjectKeyCase']) {
    return casePreservingUpdate(node, argument, state, argumentType);
  }
  // Check if this is a standalone statement (i.e., not used inside another expression)
  const statementContext = getUpdateStatementContext(state);
  // if it's not a standalone statement, we need to scrutinize a little bit
  if (!statementContext) {

    //if it's a member expression, we can actually update this
    if (isMemberExpression(argument)) {
      const memberExpression = argument;
      const object = memberExpression.object;
      const property = memberExpression.property;
      const isDirectThisMember = isThisExpression(object) && !memberExpression.computed && isIdentifier(property);
      if (isIdentifier(object) || isDirectThisMember) {
        state.file.registerSlowNode(node, SlowCodeReason.UpdateOperatorsInLoop);
        const wrapAsLong = isTypeRoLongInteger(argumentType, state);

        return createSourceNode(node, [
          node.prefix ? `hs_value_object_prefix(` : `hs_value_object_postfix(`,
          chunks(object),
          ',"',
          chunks(property),
          `",`,
          `"${operator}"`,
          wrapAsLong ? ', true' : '',
          ')'
        ]);
      }
    } else {
      addTranspileDiagnostic(DiagnosticMessages.unionExpressionOnlyInStatements(), state, false);
      return createSourceNode(node, '');
    }
  }
  if (statementContext?.isExpressionStatement()) {
    // Statement-form updates emit assignments, so the expression-statement renderer
    // must not prepend `hs_tmp =` and turn the assignment into a chained equality.
    statementContext.node['hasIllegalChain'] = false;
  }
  if (statementContext && isMemberExpression(argument)) {
    return memberStatementUpdate(node, argument, state);
  }
  // Statement-form update: the read side prefers the argument's distinct getter form when one
  // exists (case-preserving bracket writes read back via case-insensitive dot-get so legacy
  // lowercased keys are still found): obj["Prop"] = obj.Prop + 1
  const readChunks = () => node.argument['getter_chunks'] || chunks(node.argument);
  if (node.operator === '++') {
    return createSourceNode(node, [
      chunks(node.argument),
      ' = ',
      readChunks(),
      ' + 1'
    ]);
  } else if (node.operator === '--') {
    return createSourceNode(node, [
      chunks(node.argument),
      ' = ',
      readChunks(),
      ' - 1'
    ]);
  }

}
