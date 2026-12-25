import ts from 'typescript';
import { getCachedTypeSymbol, getCachedType } from '../TypeUtils';
import { TranspileState } from './TranspileState';

/**
 *  Unused code snippets that could be used in the future
 */

export function getPointerInvokedFunctionDeclaration(
  node: ts.Node,
  state: TranspileState,
  typeChecker: ts.TypeChecker
): ts.Node | undefined {

  if (ts.isIdentifier(node)) {
    return getVariableDeclaration(node, state, typeChecker);
  } else if (ts.isPropertyAccessExpression(node)) {
    return getPropertyDeclaration(node, state, typeChecker);
  } else if (ts.isCallExpression(node)) {
    return getReturnedFunctionDeclaration(node, state, typeChecker);
  } else if (ts.isElementAccessExpression(node)) {
    return getArrayFunctionPointerDeclaration(node, state, typeChecker);
  }

  return undefined;
}

function getVariableDeclaration(
  node: ts.Identifier,
  state: TranspileState,
  typeChecker: ts.TypeChecker
): ts.Node | undefined {

  const symbol = getCachedTypeSymbol(typeChecker, node);
  if (!symbol) return undefined;

  const declarations = symbol.getDeclarations();
  if (!declarations || declarations.length === 0) return undefined;

  // Return the first declaration (should be the function reference)
  return declarations[0];
}

function getPropertyDeclaration(
  node: ts.PropertyAccessExpression,
  state: TranspileState,
  typeChecker: ts.TypeChecker
): ts.Node | undefined {

  const type = getCachedType(typeChecker, node.expression);
  const symbol = typeChecker.getPropertyOfType(type, node.name.text);
  if (!symbol) return undefined;

  const declarations = symbol.getDeclarations();
  if (!declarations || declarations.length === 0) return undefined;

  return declarations[0];
}

function getReturnedFunctionDeclaration(
  node: ts.CallExpression,
  state: TranspileState,
  typeChecker: ts.TypeChecker
): ts.Node | undefined {

  const callType = getCachedType(typeChecker, node);
  const signatures = callType.getCallSignatures();

  if (signatures.length === 0) return undefined;

  const returnType = typeChecker.getReturnTypeOfSignature(signatures[0]);

  // If return type is a function, we need to check it
  if (returnType.getCallSignatures().length > 0) {
    return returnType.symbol?.declarations?.[0];
  }

  return undefined;
}

function getArrayFunctionPointerDeclaration(
  node: ts.ElementAccessExpression,
  state: TranspileState,
  typeChecker: ts.TypeChecker
): ts.Node | undefined {

  const arrayType = getCachedType(typeChecker, node.expression);

  // If the array contains functions, get the function type
  if (arrayType.getCallSignatures().length > 0) {
    return arrayType.symbol?.declarations?.[0];
  }

  return undefined;
}