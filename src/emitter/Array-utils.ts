import type { ArrayExpression } from '../ir/index.js';
import ts from 'typescript';
import { LogicalExpressionNodeType } from '../interfaces';
import { indentNode } from '../lib/SourceIndentationUtil';
import { getCachedType, isStrictBooleanType } from '../TypeUtils';
import { getArrayElementType, chunks, createSourceNode, HsIndent, HsOutdent } from './EmitUtils';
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

  if (node.elements.length && isBooleanArrayLiteral(arrayTsNode, typeChecker)) {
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

function isBooleanArrayLiteral(node: ts.ArrayLiteralExpression, checker: ts.TypeChecker) {
  const context = checker.getContextualType(node);
  if (!context) return false;
  if (context.symbol?.name === 'Array') {
    const args = checker.getTypeArguments(context as ts.TypeReference);
    if (args.length === 1 && isStrictBooleanType(args[0])) return true;
  }
  for (const element of node.elements) {
    if (ts.isStringLiteralLike(element) || ts.isNumericLiteral(element) || ts.isArrayLiteralExpression(element) ||
        (ts.isObjectLiteralExpression(element) && !element.properties.some(ts.isSpreadAssignment))) return false;
  }
  const inferred = getCachedType(checker, node);
  return checker.isArrayType(inferred) && isStrictBooleanType(getArrayElementType(inferred, checker));
}
