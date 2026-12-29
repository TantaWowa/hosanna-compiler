import { minMaxAssignment } from './NumericMinMax.js';
import { isArrayPattern, isObjectPattern, type VariableDeclarator } from '../ir/index.js';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { getCachedType, isTsTypeBooleanLikeType } from '../TypeUtils';
import { createSourceNode, handleObjectDestructuring, handleArrayDestructuring, chunks, isIdentifier, wrapChunksForRoLongIntegerTarget } from './EmitUtils';
import { isBrightScriptReservedWord } from './brs-utils';
import { getLiveClosureBinding } from './LiveClosureBindings';
import { TranspileState } from './TranspileState';

export function handleVariableDeclarator(node: VariableDeclarator, state: TranspileState) {
  if (isIdentifier(node.id) && state.nodePath.scope.path.isProgram()) {
    if (isBrightScriptReservedWord(node.id.name)) {
      addTranspileDiagnostic(DiagnosticMessages.brightscriptReservedWord(node.id.name), state, false);
    }
  }
  if (node['alternateStatement']) {
    return createSourceNode(node, [node['alternateStatement']]);
  }

  // If destructuring is detected
  if (isObjectPattern(node.id)) {
    return handleObjectDestructuring(node, state);
  } else if (isArrayPattern(node.id)) {
    return handleArrayDestructuring(node, state);
  } else {

    const isBooleanDeclaration = isDeclaratorBoolean(node);
    const liveBinding = isIdentifier(node.id)
      ? getLiveClosureBinding(state.nodePath.scope.getBinding(node.id.name), state)
      : undefined;

    if (liveBinding) {
      let valueChunks: any = 'invalid';
      if (node.init) {
        if (isBooleanDeclaration) {
          const testType = getCachedType(state.file.typeChecker, (node.init as any).tsNode);
          const isBooleanType = isTsTypeBooleanLikeType(testType);
          valueChunks = !isBooleanType ? ['hs_truthy(', chunks(node.init), ')'] : chunks(node.init);
        } else {
          valueChunks = wrapChunksForRoLongIntegerTarget(chunks(node.init), liveBinding.isRoLongInteger, state);
        }
      }
      if (liveBinding.needsPreInit) {
        if (!node.init) {
          return createSourceNode(node, '');
        }
        return createSourceNode(node, [liveBinding.localName, '.v = ', valueChunks]);
      }
      return createSourceNode(node, [liveBinding.localName, ' = { v: ', valueChunks, ' }']);
    }

    if (isBooleanDeclaration) {
      // Check if the variable is being assigned a value
      if (node.init) {
        const testType = getCachedType(state.file.typeChecker, (node.init as any).tsNode);
        const isBooleanType = isTsTypeBooleanLikeType(testType);
        if (!isBooleanType) {
          return createSourceNode(node,
              [chunks(node.id), ' = hs_truthy(', chunks(node.init), ')']);
        }

      }
    }
    if (node.init && node.id.type === 'Identifier' && state.nodePath.parent.type === 'VariableDeclaration' &&
        state.nodePath.parent.declarations.length === 1 && state.nodePath.parentPath.parentPath?.isBlockStatement()) {
      const selection = minMaxAssignment(node.id, node.init, state);
      if (selection) return selection;
    }
    // Existing handling for simple variable declarations
    return createSourceNode(node,
      node.init
        ? [chunks(node.id), ' = ', chunks(node.init)]
        : [chunks(node.id), ' = invalid']);
  }
}

function isDeclaratorBoolean(node: VariableDeclarator): boolean {
  const annotatedType = (node as any).id.typeAnnotation?.typeAnnotation?.type;
  return annotatedType === 'TSBooleanKeyword' || annotatedType === 'TSBooleanLiteralTypeAnnotation';
}