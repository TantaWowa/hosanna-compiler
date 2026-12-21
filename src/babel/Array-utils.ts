import { ArrayExpression } from '@babel/types';
import ts from 'typescript';
import { LogicalExpressionNodeType } from '../interfaces';
import { indentNode } from '../lib/SourceIndentationUtil';
import { getCachedType, isStrictBooleanType } from '../TypeUtils';
import { getArrayElementType, chunks, createSourceNode, HsIndent, HsOutdent } from './BabelUtils';
import { onSpreadArrayExit } from './SpreadUtils';
import { TranspileState } from './TranspileState';
import { getValueRenderModeForBooleanTarget, getBooleanRenderedChunks } from './node-rendering-utils';

export function handleArrayExpression(node: ArrayExpression, state: TranspileState) {
  const hasSpread = node['spreadDetected'];

  if (hasSpread) {
    return onSpreadArrayExit(node, state);
  }

  const typeChecker = state.file.typeChecker;
  const arrayTsNode = (node as any).tsNode as ts.ArrayLiteralExpression;

  // Get the contextual type of the array (e.g., boolean[])
  const contextualType = typeChecker.getContextualType(arrayTsNode);
  let isBooleanArray = false;

  // Check if the array is boolean[]
  if (contextualType) {
    // Handle array types (e.g., boolean[])
    const arrayType = getCachedType(typeChecker, arrayTsNode);
    if (typeChecker.isArrayLikeType(arrayType)) {
      const elementType = getArrayElementType(arrayType, typeChecker);
      if (elementType && isStrictBooleanType(elementType)) {
        isBooleanArray = true;
      }
    }
    // Handle type references (e.g., Array<boolean>)
    if (contextualType.symbol?.name === 'Array') {
      const typeArgs = typeChecker.getTypeArguments(contextualType as ts.TypeReference);
      if (typeArgs.length === 1 && isStrictBooleanType(typeArgs[0])) {
        isBooleanArray = true;
      }
    }
  }

  // Process elements with boolean safety
  if (isBooleanArray) {
    for (const element of node.elements) {
      if (!element) continue;
      const renderMode = getValueRenderModeForBooleanTarget((element as any).tsNode, state);

      // Non-boolean in boolean[]: use hs_truthy
      if (renderMode !== LogicalExpressionNodeType.AsIs) {
        element['custom_boolean_renderMode'] = renderMode;
      }
    }
  }

  // const indentedElements = indentStatementsOverMultipleLines(node.elements, state);

  // Custom childChunks to apply custom_boolean_renderMode
  const renderChildChunks = (elements: any[], separator: any[], indent?: any, prefix?: any, suffix?: boolean) => {
    const result: any[] = [];
    elements.forEach((element, index) => {
      if (!element) {
        result.push('invalid');
      } else if (element.custom_boolean_renderMode) {
        result.push(...getBooleanRenderedChunks(element, element.custom_boolean_renderMode));
      } else {
        result.push(...chunks(element));
      }
      if (index < elements.length - 1) {
        result.push(...separator);
      }
    });
    return result;
  };

  return createSourceNode(node, node.elements.length > 0
    ? [
      '[',
      state.newline,
      HsIndent,
      indentNode(node, ['']),
      ...renderChildChunks(node.elements, [`,\n`, indentNode(node, [''])], undefined, undefined, true),
      state.newline,
      HsOutdent,
      ']'
    ]
    : '[ ]');
}