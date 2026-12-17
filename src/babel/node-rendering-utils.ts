import { LogicalExpression, ObjectProperty } from '@babel/types';
import { HSBabelNode, LogicalChainMetadata, LogicalExpressionNodeType } from '../interfaces';
import { chunks } from './BabelUtils';
import { TranspileState } from './TranspileState';
import { getCachedType, getCachedTypeOfSymbolAtLocation, getDeclarationNode, isNullableType, isOptionalChained, isStrictBooleanType, isTsTypeBooleanLikeType } from '../TypeUtils';
import ts from 'typescript';

export function wrapWithParensIfNeeded(node: HSBabelNode, chunks: any): any {
  const needsParens = (node as any).extra?.parenthesized && !(node as any).extra?.isParenUsed;
  if (needsParens) {
    (node as any).extra.isParenUsed = true; // Mark parens as handled
    return ['(', ...chunks, ')'];
  }
  return chunks;
}

export function renderLogicalExpressionNode(expressionNode: LogicalExpression, node: HSBabelNode, state: TranspileState): string[] {
  const metadata: LogicalChainMetadata = (node as any).logicalChainMetadata;

  if (!metadata) {
    console.warn('found logical expression node without metadata');
    return chunks(node);
  }

  const operator = expressionNode.operator === "||" ? "or" : "and";

  // console.info(`Rendering ${node.type}: ${tsNode?.getText()}, renderMode: ${metadata.renderMode}`);

  let result: string[];

  switch (metadata.renderMode) {
    case LogicalExpressionNodeType.AsIs:
      result = chunks(node);
      break;

    case LogicalExpressionNodeType.EqualsTrue:
      result = ['(', ...chunks(node), ' = true)'];
      // result = chunks(node);
      break;

    case LogicalExpressionNodeType.Truthy:
      result = ['hs_truthy(', ...chunks(node), ')'];
      break;

    case LogicalExpressionNodeType.TruthyPreserveInvalid:
      result = ['hs_truthy_preserve_invalid(', ...chunks(node), ')'];
      break;

    case LogicalExpressionNodeType.ChainValue:
      {
        const chainFunc = operator === "or" ? "hs_logical_value_or" : "hs_logical_value_and";

        // Important fix here:
        // ONLY wrap non-LogicalExpressions in the chain value function
        if (node.type !== 'LogicalExpression') {
          result = [`${chainFunc}("${metadata.chainKey}", `, ...chunks(node), ')'];
        } else {
          // For nested LogicalExpressions, render as-is; the children handle themselves.
          result = chunks(node);
        }
        break;
      }

    default:
      result = chunks(node);
  }

  // BrightScript evaluates mixed AND/OR left to right. TypeScript groups
  // the right side of a || b && c as a || (b && c).
  if (expressionNode.operator === '||' && node === expressionNode.right &&
      node.type === 'LogicalExpression' && node.operator === '&&' && !node.extra?.parenthesized) {
    return ['(', ...result, ')'];
  }
  return result;
}

export function shouldRenderAsEqualsTrue(tsNode: ts.Node, type: ts.Type | undefined, state: TranspileState): boolean {
  if (!type) return false;

  // If it's boolean | undefined
  if (type.isUnion()) {
    const flags = type.types.map(t => t.flags);
    if (flags.includes(ts.TypeFlags.Boolean) && flags.includes(ts.TypeFlags.Undefined)) {
      return !isOptionalChained(tsNode);
    }
  }

  const testType = getCachedType(state.file.typeChecker, tsNode);
  const declaratorType = getDeclarationNode(tsNode, state.file.typeChecker);

  const isBooleanType = isTsTypeBooleanLikeType(testType);
  const isNullable = isNullableType(testType, state.file.typeChecker, declaratorType);

  // Element access (obj[key]) can return invalid at runtime when key doesn't exist
  return isBooleanType && (isNullable || ts.isElementAccessExpression(tsNode));
}


export function getValueRenderModeForBooleanTarget(
  valueNode: ts.Node,
  state: TranspileState
): LogicalExpressionNodeType {
  const typeChecker = state.file.typeChecker;

  // Check the argument’s actual type
  const argumentValueType = getCachedType(typeChecker, valueNode);
  if (isStrictBooleanType(argumentValueType)) {
    return shouldRenderAsEqualsTrue(valueNode, argumentValueType, state) ? LogicalExpressionNodeType.EqualsTrue : LogicalExpressionNodeType.AsIs;
  }

  return LogicalExpressionNodeType.Truthy;
}


export function getValueRenderModeForObjectKey(node: ObjectProperty & HSBabelNode, keyText: string, state: TranspileState): LogicalExpressionNodeType {
  if (!keyText) {
    // console.error('Key text is empty or undefined');
    return LogicalExpressionNodeType.AsIs;
  }
  const typeChecker = state.file.typeChecker;
  const objectExpressionTsNode = node.tsNode.parent;
  // Check if the parent node is an object literal
  const valueTsNode = (node.value as any).tsNode;
  const objectValueType = getCachedType(typeChecker, valueTsNode);
  if (isStrictBooleanType(objectValueType)) {
    return LogicalExpressionNodeType.AsIs;
  }

  // Ensure we’re in an object literal
  if (!ts.isObjectLiteralExpression(objectExpressionTsNode)) {
    return LogicalExpressionNodeType.AsIs;
  }

  // Get the contextual type of the object (e.g., Record<string, boolean> or user-defined type)
  const contextualType = typeChecker.getContextualType(objectExpressionTsNode);
  if (!contextualType) {
    return LogicalExpressionNodeType.AsIs;
  }

  // Try to find a specific property (works for interfaces/type aliases)
  const propertySymbol = typeChecker.getPropertyOfType(contextualType, keyText);
  if (propertySymbol) {
    const propertyType = getCachedTypeOfSymbolAtLocation(typeChecker, propertySymbol, objectExpressionTsNode);
    if (isStrictBooleanType(propertyType)) {
      return LogicalExpressionNodeType.Truthy;
    }
    return LogicalExpressionNodeType.AsIs;
  }

  // Fall back to index signature (works for Record<string, T>)
  const indexInfos = typeChecker.getIndexInfosOfType(contextualType);
  for (const indexInfo of indexInfos) {
    if (indexInfo.keyType === typeChecker.getStringType()) {
      const valueType = indexInfo.type;
      if (isStrictBooleanType(valueType)) {
        if (shouldRenderAsEqualsTrue(valueTsNode, objectValueType, state)) {
          //e.g. if (something || otherThing)
          return LogicalExpressionNodeType.EqualsTrue;
        } else {
          return LogicalExpressionNodeType.Truthy;
        }
      }
      return LogicalExpressionNodeType.AsIs;
    }
  }

  // Default if no property or index signature matches
  return LogicalExpressionNodeType.AsIs;
}

export function getBooleanRenderedChunks(node: Node, renderMode: LogicalExpressionNodeType) {
  switch (renderMode) {
    case LogicalExpressionNodeType.EqualsTrue:
      return ['(true = ', chunks(node), ')'];
      break;
    case LogicalExpressionNodeType.Truthy:
      return ['hs_truthy(', chunks(node), ')'];
      break;
    case LogicalExpressionNodeType.TruthyPreserveInvalid:
      return ['hs_truthy_preserve_invalid(', chunks(node), ')'];
      break;
    case LogicalExpressionNodeType.AsIs:
    default:
      return [chunks(node)];
  }
}



export function getValueRenderModeForCallArgument(
  argumentTsNode: ts.Node,
  argumentIndex: number,
  callExpressionTsNode: ts.CallExpression | ts.NewExpression | ts.TaggedTemplateExpression,
  state: TranspileState
): LogicalExpressionNodeType {
  const typeChecker = state.file.typeChecker;

  // Fastest path: boolean literals (true/false) should NEVER be wrapped
  // This is critical for performance on Roku - avoid unnecessary function calls
  if (argumentTsNode.kind === ts.SyntaxKind.TrueKeyword || argumentTsNode.kind === ts.SyntaxKind.FalseKeyword) {
    return LogicalExpressionNodeType.AsIs;
  }

  // Fast path: check pre-computed flag from TS pre-parse phase
  if ((argumentTsNode as any)['_needsTruthyPreserveInvalid']) {
    return LogicalExpressionNodeType.TruthyPreserveInvalid;
  }

  // Check the argument's actual type
  const argumentValueType = getCachedType(typeChecker, argumentTsNode);

  // Also check the declared type if it's an identifier (to catch boolean | undefined declarations)
  let declaredType: ts.Type | undefined;
  if (ts.isIdentifier(argumentTsNode)) {
    const symbol = typeChecker.getSymbolAtLocation(argumentTsNode);
    if (symbol && symbol.valueDeclaration && ts.isVariableDeclaration(symbol.valueDeclaration)) {
      if (symbol.valueDeclaration.type) {
        declaredType = typeChecker.getTypeFromTypeNode(symbol.valueDeclaration.type);
      }
    }
  } else if (ts.isElementAccessExpression(argumentTsNode) || ts.isPropertyAccessExpression(argumentTsNode)) {
    // For ElementAccessExpression (args["key"]) or PropertyAccessExpression (args.key),
    // try to extract the property type from the object's index signature or property type
    const objectType = getCachedType(typeChecker,
      ts.isElementAccessExpression(argumentTsNode) ? argumentTsNode.expression : argumentTsNode.expression
    );

    if (ts.isElementAccessExpression(argumentTsNode) && ts.isStringLiteral(argumentTsNode.argumentExpression)) {
      // For args["key"], check index signature type
      const indexInfos = typeChecker.getIndexInfosOfType(objectType);
      for (const indexInfo of indexInfos) {
        if (indexInfo.keyType === typeChecker.getStringType()) {
          declaredType = indexInfo.type;
          break;
        }
      }
    } else if (ts.isPropertyAccessExpression(argumentTsNode)) {
      // For args.key, check property type
      const propertySymbol = typeChecker.getPropertyOfType(objectType, argumentTsNode.name.text);
      if (propertySymbol) {
        declaredType = getCachedTypeOfSymbolAtLocation(typeChecker, propertySymbol, argumentTsNode);
      }
    }
  }

  // Early check: if argument is boolean | undefined union, check if parameter is boolean
  // If so, use TruthyPreserveInvalid to allow default parameter handling
  let isBooleanUndefinedUnion = false;
  if (argumentValueType.isUnion && typeof argumentValueType.isUnion === 'function') {
    if (argumentValueType.isUnion()) {
      const hasBoolean = argumentValueType.types.some(t =>
        (t.flags & ts.TypeFlags.Boolean) !== 0 || (t.flags & ts.TypeFlags.BooleanLiteral) !== 0
      );
      const hasUndefined = argumentValueType.types.some(t =>
        (t.flags & ts.TypeFlags.Undefined) !== 0 || (t.flags & ts.TypeFlags.Null) !== 0
      );
      isBooleanUndefinedUnion = hasBoolean && hasUndefined;
    }
  }
  let declaredIsBooleanUndefinedUnion = false;
  if (declaredType && declaredType.isUnion && typeof declaredType.isUnion === 'function') {
    if (declaredType.isUnion()) {
      const hasBoolean = declaredType.types.some(t =>
        (t.flags & ts.TypeFlags.Boolean) !== 0 || (t.flags & ts.TypeFlags.BooleanLiteral) !== 0
      );
      const hasUndefined = declaredType.types.some(t =>
        (t.flags & ts.TypeFlags.Undefined) !== 0 || (t.flags & ts.TypeFlags.Null) !== 0
      );
      declaredIsBooleanUndefinedUnion = hasBoolean && hasUndefined;
    }
  }

  // Only use the strict boolean early return if argument is NOT a nullable boolean
  // If it's boolean | undefined, we need to fall through to check for TruthyPreserveInvalid
  if (isStrictBooleanType(argumentValueType) && !isBooleanUndefinedUnion && !declaredIsBooleanUndefinedUnion) {
    // Also check shouldRenderAsEqualsTrue - if it returns true, argument is nullable
    if (!shouldRenderAsEqualsTrue(argumentTsNode, argumentValueType, state)) {
      return LogicalExpressionNodeType.AsIs;
    }
    // If shouldRenderAsEqualsTrue returns true, fall through to TruthyPreserveInvalid checks
  }

  // Get the function signature
  if (!(ts.isCallExpression(callExpressionTsNode) || ts.isNewExpression(callExpressionTsNode) || ts.isTaggedTemplateExpression(callExpressionTsNode))) {
    //check for weird case
    const subExpression = (callExpressionTsNode as any).expression;
    if (!subExpression || !(ts.isCallExpression(subExpression) || ts.isNewExpression(subExpression) || ts.isTaggedTemplateExpression(subExpression))) {
      console.error('Was passed wrong call expression node');
      return LogicalExpressionNodeType.AsIs;
    } else {
      callExpressionTsNode = subExpression;
    }
  }

  const signature = typeChecker.getResolvedSignature(callExpressionTsNode);
  if (!signature || argumentIndex >= signature.parameters.length) {
    return LogicalExpressionNodeType.AsIs;
  }

  // Get the parameter type
  const parameterSymbol = signature.parameters[argumentIndex];
  const parameterType = getCachedTypeOfSymbolAtLocation(typeChecker, parameterSymbol, callExpressionTsNode);

  // Check if the parameter expects a boolean
  if (isStrictBooleanType(parameterType)) {
    // Get parameter declaration to check for default value FIRST
    // This is important because even if argument type is 'any', we need to preserve invalid
    // when parameter has a default value
    let paramHasDefault = false;

    // Strategy: Get the actual function declaration node from the callee
    if (ts.isCallExpression(callExpressionTsNode)) {
      const callee = callExpressionTsNode.expression;

      // Try to get the function declaration directly from the callee
      if (ts.isIdentifier(callee)) {
        const calleeSymbol = typeChecker.getSymbolAtLocation(callee);
        if (calleeSymbol && calleeSymbol.declarations) {
          for (const decl of calleeSymbol.declarations) {
            let params: readonly ts.ParameterDeclaration[] | undefined;
            if (ts.isFunctionDeclaration(decl)) {
              params = decl.parameters;
            } else if (ts.isFunctionExpression(decl) || ts.isArrowFunction(decl)) {
              params = decl.parameters;
            } else if (ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl)) {
              params = decl.parameters;
            }

            if (params && argumentIndex < params.length) {
              const paramDecl = params[argumentIndex];
              // Check for default value OR optional parameter (?: syntax)
              if (paramDecl && (paramDecl.initializer !== undefined || paramDecl.questionToken !== undefined)) {
                paramHasDefault = true;
                break;
              }
            }
          }
        }
      } else if (ts.isPropertyAccessExpression(callee)) {
        // Handle method calls: this.getStandardHeaders(...)
        const calleeSymbol = typeChecker.getSymbolAtLocation(callee);
        if (calleeSymbol && calleeSymbol.declarations) {
          for (const decl of calleeSymbol.declarations) {
            let params: readonly ts.ParameterDeclaration[] | undefined;
            if (ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl)) {
              params = decl.parameters;
            }

            if (params && argumentIndex < params.length) {
              const paramDecl = params[argumentIndex];
              if (paramDecl && (paramDecl.initializer !== undefined || paramDecl.questionToken !== undefined)) {
                paramHasDefault = true;
                break;
              }
            }
          }
        }
      }
    }

    // Fallback: check parameter symbol's declarations directly
    if (!paramHasDefault && parameterSymbol.declarations) {
      for (const decl of parameterSymbol.declarations) {
        // Check for default value OR optional parameter
        if (ts.isParameter(decl) && (decl.initializer !== undefined || decl.questionToken !== undefined)) {
          paramHasDefault = true;
          break;
        }
      }
    }

    // Fallback: check valueDeclaration
    if (!paramHasDefault && parameterSymbol.valueDeclaration && ts.isParameter(parameterSymbol.valueDeclaration)) {
      const paramDecl = parameterSymbol.valueDeclaration;
      paramHasDefault = paramDecl.initializer !== undefined || paramDecl.questionToken !== undefined;
    }

    // Fallback: check signature declaration
    if (!paramHasDefault) {
      const signatureDecl = signature.getDeclaration();
      if (signatureDecl) {
        let params: readonly ts.ParameterDeclaration[] | undefined;
        if (ts.isFunctionDeclaration(signatureDecl) || ts.isFunctionExpression(signatureDecl) || ts.isArrowFunction(signatureDecl)) {
          params = signatureDecl.parameters;
        } else if (ts.isMethodDeclaration(signatureDecl) || ts.isMethodSignature(signatureDecl)) {
          params = signatureDecl.parameters;
        }

        if (params && argumentIndex < params.length) {
          const paramDecl = params[argumentIndex];
          // Check for default value OR optional parameter
          if (paramDecl && (paramDecl.initializer !== undefined || paramDecl.questionToken !== undefined)) {
            paramHasDefault = true;
          }
        }
      }
    }

    // Check if argument is nullable - check multiple ways
    // Use declared type if available (catches boolean | undefined declarations)
    const typeToCheck = declaredType || argumentValueType;
    let argIsNullable = (typeToCheck.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0;
    if (!argIsNullable && typeToCheck.isUnion && typeToCheck.isUnion()) {
      const hasUndefined = typeToCheck.types.some(t =>
        (t.flags & ts.TypeFlags.Undefined) !== 0 || (t.flags & ts.TypeFlags.Null) !== 0
      );
      if (hasUndefined) {
        argIsNullable = true;
      }
    }
    if (!argIsNullable) {
      argIsNullable = isNullableType(typeToCheck, typeChecker);
    }
    // Also check the inferred type as fallback
    if (!argIsNullable) {
      argIsNullable = (argumentValueType.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0;
      if (!argIsNullable && argumentValueType.isUnion && argumentValueType.isUnion()) {
        argIsNullable = argumentValueType.types.some(t =>
          (t.flags & ts.TypeFlags.Undefined) !== 0 || (t.flags & ts.TypeFlags.Null) !== 0
        );
      }
    }
    // Check shouldRenderAsEqualsTrue as another way to detect nullable
    if (!argIsNullable) {
      argIsNullable = shouldRenderAsEqualsTrue(argumentTsNode, argumentValueType, state);
    }

    // Special case: if parameter has default AND argument type is 'any', preserve invalid
    // This handles cases like args["authenticated"] where args is JsonData (Record<string, any>)
    // The 'any' type could be undefined, so we need to preserve invalid to allow default
    const isAnyType = (argumentValueType.flags & ts.TypeFlags.Any) !== 0;
    if (paramHasDefault && isAnyType) {
      return LogicalExpressionNodeType.TruthyPreserveInvalid;
    }

    // If argument is nullable AND parameter has a default value, preserve invalid
    // This allows BrightScript to apply the default when invalid is passed
    if (argIsNullable && paramHasDefault) {
      return LogicalExpressionNodeType.TruthyPreserveInvalid;
    }

    // If parameter has default AND argument is NOT strictly boolean, preserve invalid
    // This ensures defaults work even when argument type is not detected as nullable or any
    // We need to preserve invalid so BrightScript can apply the default value
    // BUT: don't wrap if argument is strictly boolean (boolean literals should pass as-is)
    const argIsStrictlyBoolean = isStrictBooleanType(argumentValueType);
    if (paramHasDefault && !argIsStrictlyBoolean) {
      return LogicalExpressionNodeType.TruthyPreserveInvalid;
    }

    // If argument is nullable but NO default value, use EqualsTrue
    // This converts invalid to false, which is the expected behavior
    if (argIsNullable) {
      return LogicalExpressionNodeType.EqualsTrue;
    }

    return LogicalExpressionNodeType.Truthy;
  }

  return LogicalExpressionNodeType.AsIs;
}
