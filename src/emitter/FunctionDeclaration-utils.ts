import { minMaxReturn } from './NumericMinMax.js';
import { Op } from '../ir/instructions.js';
import {
  isArrayPattern, isAssignmentExpression, isAssignmentPattern, isIdentifier, isRestElement,
  type ArrowFunctionExpression, type FunctionDeclaration, type ReturnStatement,
} from '../ir/index.js';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { emitStatement, indentNode } from '../lib/SourceIndentationUtil';
import { isFunctionDeclarationValid, getDestructuringInitializers, createSourceNode, chunks, joinSourceNodes, HsIndent, HsOutdent } from './EmitUtils';
import { isBrightScriptReservedWord } from './brs-utils';
import { getAsyncReturnChunks, renderAsyncFastPathBody } from './AsyncFunction-utils';
import { getFunctionBoxedParams, getLiveClosureBinding } from './LiveClosureBindings';
import { getEmittedLocalName } from './LocalIdentifierBindings';
import { createClosureSourceNode } from './FunctionManager';
import { handleFinallyProtectedReturnStatement, isInsideEnclosingFinallyProtectedRegion } from './TryCatch-utilts';
import { TranspileState } from './TranspileState';
import { isConsoleMethod } from './CallExpression-utils';
import ts from 'typescript';

/**
 * Generate invalid checks for parameters with default values.
 * In JavaScript/TypeScript, passing undefined triggers the default value.
 * In BrightScript, defaults only apply when the argument is omitted, not when invalid is passed.
 * This generates: `if paramName = invalid then paramName = defaultValue`
 */
export function getDefaultParamInvalidChecks(params: any[], state: TranspileState): any[] {
  const checks: any[] = [];

  for (const param of params) {
    if (isAssignmentPattern(param)) {
      // param has a default value: left = right
      const paramName = isIdentifier(param.left) ? param.left.name : null;
      // Only generate check if the right side (default value) has been processed
      // This prevents generating incomplete checks for inherited constructor params
      const rightHasSourceNode = (param.right as any)?.bs;
      if (paramName && rightHasSourceNode) {
        // Use chunks(param.left) to preserve type augmentation like roLongInteger's & suffix
        checks.push(indentNode(param, [
          `if `,
          chunks(param.left),
          ` = invalid then `,
          chunks(param.left),
          ` = `,
          chunks(param.right),
          '\n'
        ]));
      }
    }
  }

  return checks;
}

export function handleNestedFunctionDeclaration(node: FunctionDeclaration, state: TranspileState) {
  if (!isIdentifier(node.id)) {
    return undefined;
  }

  const closureSourceNode = createClosureSourceNode(node as any, state, false, undefined, false);
  const binding =
    state.nodePath.scope.parent?.getBinding(node.id.name) ??
    state.nodePath.scope.getBinding(node.id.name);
  const liveBinding = getLiveClosureBinding(binding, state);
  const emittedName = getEmittedLocalName(binding, state) || node.id.name;

  node['_hsHoistedNestedFunction'] = true;

  if (liveBinding) {
    if (liveBinding.needsPreInit) {
      return createSourceNode(node, [liveBinding.localName, '.v = ', closureSourceNode]);
    }
    return createSourceNode(node, [liveBinding.localName, ' = { v: ', closureSourceNode, ' }']);
  }

  return createSourceNode(node, [emittedName, ' = ', closureSourceNode]);
}

export function handleFunctionDeclaration(node: FunctionDeclaration, state: TranspileState) {
  //If parent is a function and it's NOT a variable assignment or a function call argument
  if (!isFunctionDeclarationValid(node, state)) {
    return undefined;
  }

  if (isIdentifier(node.id)) {
    if (isBrightScriptReservedWord(node.id.name)) {
      addTranspileDiagnostic(DiagnosticMessages.brightscriptReservedWord(node.id.name), state, false);
      return undefined;
    }
  }

  //get all destructuringInitializers from all node.params
  const destructuringInitializers = getDestructuringInitializers(node, state);

  // Generate invalid checks for parameters with default values
  // This ensures JavaScript semantics where passing undefined triggers the default
  const defaultParamChecks = getDefaultParamInvalidChecks(node.params, state);
  const boxedParamInits = getFunctionBoxedParams(node, state).map((param) =>
    indentNode(node, `${param.localName} = { v: ${param.isRoLongInteger ? `${param.emittedName}&` : param.emittedName} }\n`)
  );

  // fast-path async (no awaits): body wrapped in try/catch, returns settled
  // promises; the terminal return lives inside the wrap
  const isAsyncFastPath = node['_hsAsyncFastPath'] === true;
  const bodyChunks = isAsyncFastPath
    ? renderAsyncFastPathBody(node as any, chunks(node.body), [...defaultParamChecks, ...destructuringInitializers, ...boxedParamInits])
    : [chunks(node.body)];
  const returnStatement = !node['hasReturn'] && !isAsyncFastPath ? indentNode(node, ['\n', `return invalid\n`]) : '';
  return createSourceNode(node, [
    'function ',
    node['isOwnModuleItem'] ? '' : chunks(node.id),
    '(',
    joinSourceNodes(node.params.map((node: any) => {
      const paramNode = isRestElement(node) ? node.argument : node;
      if (isArrayPattern(node)) {
        return [(node as any).bs];
      }
      if (isAsyncFastPath && isAssignmentPattern(paramNode)) {
        return [chunks(paramNode.left), ' = invalid'];
      }
      return [paramNode.bs, paramNode.optional ? ' = invalid' : '']
    })),
    ')\n',
    HsIndent,
    ...(isAsyncFastPath ? [] : defaultParamChecks),
    ...(isAsyncFastPath ? [] : destructuringInitializers),
    ...(isAsyncFastPath ? [] : boxedParamInits),
    ...bodyChunks,
    returnStatement,
    state.newline,
    HsOutdent,
    indentNode(node, `end function\n\n`)]);
}

export function shouldNodeBeAppendedToReturnStatement(node: ts.Node): boolean {
  // Exclude specific cases that should not be treated as returning a value
  if (isConsoleMethod(node) || isAssignmentExpression((node as any).irNode) || ts.isVoidExpression(node)) {
    return false;
  }

  // By default, treat other expressions as returning a value
  return true;
}


export function handleReturnStatement(node: ReturnStatement, state: TranspileState) {

  const matchingPathNodeTypes: Record<string, boolean> = {
    'ClassMethod': true,
    'FunctionDeclaration': true,
    'FunctionExpression': true,
    'ArrowFunctionExpression': true,
    'ObjectMethod': true,
  };
  const owningFunction = state.nodePath.findParent((path) => matchingPathNodeTypes[path.node.type]);
  // Mark the function node with `hasReturn`
  if (owningFunction) {
    owningFunction['hasReturn'] = true;
  } else {
    console.warn('Return statement found outside of a function');
  }
  if (isInsideEnclosingFinallyProtectedRegion(state.nodePath)) {
    return handleFinallyProtectedReturnStatement(node, state);
  }
  // async-lowered functions record the result on the state AA and exit the
  // step machine with return-code 0 (complete)
  const asyncReturn = owningFunction ? getAsyncReturnChunks(node, owningFunction.node as any, state) : undefined;
  if (asyncReturn) {
    return asyncReturn;
  }
  if (node.argument && state.nodePath.parentPath?.isBlockStatement()) {
    const selection = minMaxReturn(node.argument, state);
    if (selection) return indentNode(node, [selection]);
  }
  return emitStatement(node, { op: Op.ReturnLine, value: node.argument ? chunks(node.argument) : undefined });
}


export function shouldEnforceTruthiness(node: ArrowFunctionExpression, state: TranspileState): boolean {
  const tsNode = node['tsNode'];
  if (!tsNode || !ts.isArrowFunction(tsNode) || !state.file.typeChecker) return false;

  const parent = tsNode.parent;
  if (!ts.isCallExpression(parent)) return false;

  const signature = state.file.typeChecker.getResolvedSignature(parent);
  if (!signature) return false;

  const paramIndex = parent.arguments.indexOf(tsNode);
  if (paramIndex < 0) return false;

  const paramTypes = signature.getParameters();
  const callbackSymbol = paramTypes[paramIndex];
  if (!callbackSymbol) return false;

  const callbackType = state.file.typeChecker.getTypeOfSymbolAtLocation(callbackSymbol, tsNode);
  const callSignatures = callbackType.getCallSignatures();

  for (const sig of callSignatures) {
    const returnType = state.file.typeChecker.getReturnTypeOfSignature(sig);
    if (state.file.typeChecker.typeToString(returnType) === "boolean") {
      return true;
    }
  }

  return false;
}
