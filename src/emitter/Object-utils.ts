import { stringConversion } from './string-utils.js';
import { Op } from '../ir/instructions.js';
import {
  isArrowFunctionExpression, isFunctionExpression, isIdentifier, isMemberExpression, isNumericLiteral,
  isOptionalMemberExpression, isStringLiteral,
  type ObjectExpression, type ObjectProperty,
} from '../ir/index.js';
import ts from 'typescript';
import { LiteralList } from '../lib/LiteralLayout.js';
import { TranspileState } from './TranspileState';
import { emitStatement, indentNode } from '../lib/SourceIndentationUtil';
import { createSourceNode, HsIndent, childChunks, HsOutdent, chunks, isTypeRoLongInteger, joinSourceNodes } from './EmitUtils';
import { handleObjectSpread } from './SpreadUtils';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { LogicalExpressionNodeType } from '../interfaces';
import { getCachedType, getObjectContext, getObjectExpressionPropertyType, isAsyncFunctionPointerType, isSceneGraphNodeType } from '../TypeUtils';
import { getValueRenderModeForObjectKey, getBooleanRenderedChunks } from './node-rendering-utils';
import { propertyAccessMode } from './MemberExpression-utils';

function getStaticObjectPropertyKeyName(prop: ObjectProperty): string | undefined {
  if (prop.computed) {
    return undefined;
  }
  if (prop.shorthand) {
    return (prop.value as any)?.['_originalIdentifierName'] ?? (prop.key as any)?.name ?? (prop.value as any)?.name;
  }
  if (isIdentifier(prop.key)) {
    return prop.key.name;
  }
  if (isStringLiteral(prop.key)) {
    return prop.key.value;
  }
  if (isNumericLiteral(prop.key)) {
    return String(prop.key.value);
  }
  return undefined;
}

function hasCaseCollidingLiteralKeys(node: ObjectExpression): boolean {
  const seen = new Map<string, string>();
  for (const prop of node.properties) {
    if (prop.type !== 'ObjectProperty') continue;
    const keyName = getStaticObjectPropertyKeyName(prop);
    if (keyName === undefined) continue;
    const lower = keyName.toLowerCase();
    const existing = seen.get(lower);
    if (existing !== undefined && existing !== keyName) {
      return true;
    }
    seen.set(lower, keyName);
  }
  return false;
}

function isDirectSceneGraphCallArgument(state: TranspileState): boolean {
  const parentNode = state.nodePath?.parentPath?.node as any;
  if (!parentNode || (parentNode.type !== 'CallExpression' && parentNode.type !== 'OptionalCallExpression')) {
    return false;
  }
  const callee = parentNode.callee;
  if (!callee || (!isMemberExpression(callee) && !isOptionalMemberExpression(callee))) {
    return false;
  }
  return isSceneGraphNodeType(state, callee.object as any);
}

export function shouldUseCaseSensitiveObject(node: ObjectExpression, state: TranspileState): boolean {
  if (hasCaseCollidingLiteralKeys(node)) {
    return true;
  }
  if (isDirectSceneGraphCallArgument(state)) {
    return false;
  }

  const checker = state.file?.typeChecker;
  const tsNode = (node as any)?.tsNode as ts.ObjectLiteralExpression | undefined;
  if (!checker || !tsNode) {
    return false;
  }

  try {
    const contextualType = getObjectContext(checker, tsNode);
    if (propertyAccessMode(contextualType, state) !== 'default') {
      return true;
    }

    const dynamicKeys = node.properties.some(prop => prop.type !== 'ObjectProperty' || prop.computed);
    if (dynamicKeys && propertyAccessMode(getCachedType(checker, tsNode), state) !== 'default') return true;

    let current: ts.Node = tsNode;
    let parent = current.parent;
    while (
      parent &&
      (ts.isParenthesizedExpression(parent) ||
        ts.isAsExpression(parent) ||
        ts.isTypeAssertionExpression(parent) ||
        ts.isSatisfiesExpression(parent))
    ) {
      const wrappedType = getCachedType(checker, parent);
      if (propertyAccessMode(wrappedType, state) !== 'default') {
        return true;
      }
      if (
        (ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent)) &&
        wrappedType &&
        (wrappedType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0
      ) {
        return false;
      }
      current = parent;
      parent = current.parent;
    }

    if (parent) {
      if (
        (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isParameter(parent)) &&
        parent.initializer === current
      ) {
        if (propertyAccessMode(getCachedType(checker, parent), state) !== 'default') {
          return true;
        }
      } else if (
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        parent.right === current
      ) {
        if (propertyAccessMode(getCachedType(checker, parent.left), state) !== 'default') {
          return true;
        }
      }
    }

    for (const prop of node.properties) {
      if (prop.type === 'SpreadElement') {
        const argTsNode = (prop.argument as any)?.tsNode as ts.Node | undefined;
        if (argTsNode && propertyAccessMode(getCachedType(checker, argTsNode), state) !== 'default') {
          return true;
        }
      }
    }
  } catch {
    return false;
  }

  return false;
}

export function renderObjectPropertyKeyAndValueChunks(
  prop: ObjectProperty,
  objectExpressionTsNode: any,
  state: TranspileState,
  mode: 'record' | 'plain' = 'record'
): { keyChunks: any[]; valueChunks: any[] } {
  // Match handleObjectProperty when replacing an ordinary AA in a spread.
  // Only identifier keys have a contextual type, and shorthand values stay as-is.
  const keyText = mode === 'plain' && !isIdentifier(prop.key) ? undefined : getStaticObjectPropertyKeyName(prop);
  const renderMode = mode === 'plain' && prop.shorthand
    ? LogicalExpressionNodeType.AsIs
    : getValueRenderModeForObjectKey(prop as any, keyText, state);
  const valueChunks = getBooleanRenderedChunks(prop.value as any, renderMode);
  const propType = keyText ? getObjectExpressionPropertyType(objectExpressionTsNode, keyText, state) : undefined;
  const wrapLong = isTypeRoLongInteger(propType, state);
  const finalValueChunks = wrapLong ? ['hs_makeLong(', ...valueChunks, ')'] : (Array.isArray(valueChunks) ? valueChunks : [valueChunks]);

  let keyChunks: any[];
  if (prop.computed) {
    if ((prop.key as any)['is_enum_value']) {
      keyChunks = [chunks(prop.key)];
    } else {
      keyChunks = [stringConversion(prop.key, state)];
    }
  } else if (prop.shorthand) {
    const keyName = (prop.value as any)?.['_originalIdentifierName'] ?? (prop.key as any)?.name ?? (prop.value as any)?.name;
    keyChunks = ['"', keyName, '"'];
  } else if (isIdentifier(prop.key)) {
    keyChunks = ['"', (prop.key as any).name, '"'];
  } else if (isStringLiteral(prop.key)) {
    keyChunks = [chunks(prop.key)];
  } else {
    keyChunks = ['"', chunks(prop.key), '"'];
  }

  return { keyChunks, valueChunks: finalValueChunks };
}

function hasComputedKeysThatNeedDesugaring(node: ObjectExpression): boolean {
  for (const prop of node.properties) {
    if (prop.type === 'ObjectProperty' && prop.computed && !(prop.key as any)['is_enum_value']) {
      return true;
    }
  }
  return false;
}

function handleObjectWithComputedKeys(node: ObjectExpression, state: TranspileState, caseSensitive: boolean) {
  addTranspileDiagnostic(DiagnosticMessages.computedPropertyInObjectLiteralPerformance(), state);

  const objectExpressionTsNode = (node as any)?.tsNode;
  const entryChunks: any[] = [];
  for (const prop of node.properties) {
    if (prop.type !== 'ObjectProperty') continue;
    const { keyChunks, valueChunks } = renderObjectPropertyKeyAndValueChunks(prop, objectExpressionTsNode, state);
    entryChunks.push(
      createSourceNode(prop, [
        '[',
        ...keyChunks,
        ', ',
        ...valueChunks,
        ']'
      ])
    );
  }

  return createSourceNode(node, [
    'hs_object_from_entries([',
    HsIndent,
    new LiteralList(joinSourceNodes(entryChunks)),
    HsOutdent,
    caseSensitive ? '], true)' : '])'
  ]);
}

function handleCaseSensitiveObjectExpression(node: ObjectExpression, state: TranspileState) {
  const objectExpressionTsNode = (node as any)?.tsNode;
  const pairChunks: any[] = [];
  for (const prop of node.properties) {
    if (prop.type !== 'ObjectProperty') continue;
    const { keyChunks, valueChunks } = renderObjectPropertyKeyAndValueChunks(prop, objectExpressionTsNode, state);
    pairChunks.push(
      createSourceNode(prop, [
        ...keyChunks,
        ', ',
        ...valueChunks
      ])
    );
  }

  if (pairChunks.length === 0) {
    return createSourceNode(node, ['hs_create_record()']);
  }

  // All static keys render as strings. Keep the four-pair helper cheap and
  // limit direct calls to eight pairs so larger literals use one array.
  const staticKeys = node.properties.every(prop =>
    prop.type === 'ObjectProperty' && getStaticObjectPropertyKeyName(prop) !== undefined
  );
  const direct = staticKeys && pairChunks.length <= 8;
  const helper = direct
    ? (pairChunks.length <= 4 ? 'hs_create_small_record(' : 'hs_create_medium_record(')
    : (staticKeys ? 'hs_create_static_record([' : 'hs_create_record([');
  return createSourceNode(node, [
    direct ? '' : helper,
    HsIndent,
    new LiteralList(joinSourceNodes(pairChunks), direct ? helper : undefined),
    HsOutdent,
    direct ? '' : '])'
  ]);
}

export function handleObjectExpression(node: ObjectExpression, state: TranspileState) {
  const hasSpread = node['spreadDetected'];

  if (hasSpread) {
    return handleObjectSpread(node, state);
  }
  const caseSensitive = shouldUseCaseSensitiveObject(node, state);
  if (hasComputedKeysThatNeedDesugaring(node)) {
    return handleObjectWithComputedKeys(node, state, caseSensitive);
  }
  if (caseSensitive) {
    return handleCaseSensitiveObjectExpression(node, state);
  }
  return createSourceNode(node, [
    '{\n',
    HsIndent,
    ...childChunks(node.properties, ',\n', undefined, undefined, true),
    '\n',
    HsOutdent,
    indentNode(node, '}')
  ]);
}

export function handleObjectProperty(node: ObjectProperty, state: TranspileState) {
  if (node.computed && !node.key['is_enum_value']) {
    return undefined;
  }
  // Always render AA keys as strings in BrightScript.
  // Avoid double-quoting when the key node already renders with quotes (e.g., string literals, enum values via computed keys).
  const keyAlreadyQuoted = (node.key as any)['isCastAsString'] === true || isStringLiteral(node.key);
  let quoteMark = keyAlreadyQuoted ? '' : '"';
  // For computed keys (e.g., [MyEnum.A]), the rendered key will already be a string literal. Do not add extra quotes.
  if (node.computed) {
    quoteMark = '';
  } else if (!keyAlreadyQuoted) {
    (node.key as any)['isCastAsString'] = true;
  }


  if (node.shorthand) {
    // AA key must be raw name, never & suffix (key "runId" not "runId&")
    const keyName = node?.value?.['_originalIdentifierName'] ?? (node.key as any)?.name ?? (node.value as any)?.name;
    const objectExpressionTsNode = (node as any)?.tsNode?.parent;
    const propType = keyName ? getObjectExpressionPropertyType(objectExpressionTsNode, keyName, state) : undefined;
    const wrapLong = isTypeRoLongInteger(propType, state);
    const valueChunks = wrapLong ? ['hs_makeLong(', chunks(node.value), ')'] : chunks(node.value);
    if (quoteMark && typeof keyName === 'string') {
      return emitStatement(node, { op: Op.Property, key: keyName, value: Array.isArray(valueChunks) ? valueChunks : [valueChunks] });
    }
    return indentNode(node, [
      quoteMark,
      keyName,
      quoteMark,
      ': ',
      ...(Array.isArray(valueChunks) ? valueChunks : [valueChunks])
    ]);
  } else {
    const keyText = (node.key as any)?.name || undefined;

    // Validate AsyncFunctionPointer: check if value is an arrow function or function expression
    const objectExpressionTsNode = (node as any)?.tsNode?.parent as any;
    const isDecl = objectExpressionTsNode?.getSourceFile?.()?.isDeclarationFile === true;
    if (!isDecl && objectExpressionTsNode && (isArrowFunctionExpression(node.value) || isFunctionExpression(node.value))) {
      const propType = getObjectExpressionPropertyType(objectExpressionTsNode, keyText, state);
      if (isAsyncFunctionPointerType(propType, state.file.typeChecker)) {
        addTranspileDiagnostic(DiagnosticMessages.asyncFunctionPointerMustBeExported(), state);
        return undefined;
      }
    }

    // For AsyncFunctionPointer values, the identifier emitter now outputs
    // __hs_m_<module>().__hs_getFunctionPointer("name"). So just render value chunks
    // without forcing a string here.
    const renderMode: LogicalExpressionNodeType = getValueRenderModeForObjectKey(node as any, keyText, state);
    const valueChunks = getBooleanRenderedChunks(node.value as any, renderMode);
    const propType = keyText ? getObjectExpressionPropertyType(objectExpressionTsNode, keyText, state) : undefined;
    const wrapLong = isTypeRoLongInteger(propType, state);
    const finalValueChunks = wrapLong ? ['hs_makeLong(', ...valueChunks, ')'] : valueChunks;

    // AA keys must be string names without & - roLongInteger's & is for variable refs only, not property keys
    if (quoteMark && isIdentifier(node.key)) {
      return emitStatement(node, { op: Op.Property, key: node.key.name, value: finalValueChunks });
    }
    const keyRendered = isIdentifier(node.key) ? node.key.name : chunks(node.key);
    return indentNode(node, [
      quoteMark,
      keyRendered,
      quoteMark,
      ': ',
      ...finalValueChunks
    ]);

  }
}