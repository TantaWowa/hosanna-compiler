import type { Call, LogicalExpression, Node, ObjectProperty } from '../ir/index.js';
import { EmissionNode, LogicalChainMetadata, LogicalExpressionNodeType } from '../interfaces';
import { chunks, isIIFE } from './EmitUtils';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { TranspileState } from './TranspileState';
import {
  getCachedType,
  getObjectContext,
  getCachedTypeOfSymbolAtLocation,
  getDeclarationNode,
  isNullableType,
  isOptionalChained,
  isStrictBooleanType,
  isTsTypeBooleanLikeType,
  unwrapTransparentExpression,
} from '../TypeUtils';
import ts from 'typescript';

export function wrapWithParensIfNeeded(node: EmissionNode, chunks: any): any {
  const needsParens = (node as any).extra?.parenthesized && !(node as any).extra?.isParenUsed;
  if (needsParens) {
    (node as any).extra.isParenUsed = true;
    return ['(', ...chunks, ')'];
  }
  return chunks;
}

export function renderLogicalExpressionNode(
  expressionNode: LogicalExpression,
  node: EmissionNode,
  state: TranspileState
): string[] {
  const metadata: LogicalChainMetadata = (node as any).logicalChainMetadata;

  if (!metadata) {
    console.warn('found logical expression node without metadata');
    return chunks(node);
  }

  const operator = expressionNode.operator === '||' ? 'or' : 'and';

  let result: string[];

  switch (metadata.renderMode) {
    case LogicalExpressionNodeType.AsIs:
      result = chunks(node);
      break;

    case LogicalExpressionNodeType.EqualsTrue:
      result = ['(', ...chunks(node), ' = true)'];
      break;

    case LogicalExpressionNodeType.Truthy:
      result = ['hs_truthy(', ...chunks(node), ')'];
      break;

    case LogicalExpressionNodeType.TruthyPreserveInvalid:
      result = ['hs_truthy_preserve_invalid(', ...chunks(node), ')'];
      break;

    case LogicalExpressionNodeType.ChainValue: {
      const chainFunc = operator === 'or' ? 'hs_logical_value_or' : 'hs_logical_value_and';

      if (node.type !== 'LogicalExpression') {
        result = [`${chainFunc}("${metadata.chainKey}", `, ...chunks(node), ')'];
      } else {
        result = chunks(node);
      }
      break;
    }

    default:
      result = chunks(node);
  }

  // BrightScript evaluates mixed AND/OR left to right. TypeScript groups
  // the right side of a || b && c as a || (b && c).
  if (
    expressionNode.operator === '||' &&
    node === expressionNode.right &&
    node.type === 'LogicalExpression' &&
    node.operator === '&&' &&
    !node.extra?.parenthesized
  ) {
    return ['(', ...result, ')'];
  }
  return result;
}

export function shouldRenderAsEqualsTrue(tsNode: ts.Node, type: ts.Type | undefined, state: TranspileState): boolean {
  if (!type) return false;

  if (type.isUnion()) {
    const flags = type.types.map(t => t.flags);
    if (flags.includes(ts.TypeFlags.Boolean) && flags.includes(ts.TypeFlags.Undefined)) {
      return !isOptionalChained(tsNode);
    }
  }

  if (!isTsTypeBooleanLikeType(type)) return false;
  if (ts.isElementAccessExpression(tsNode)) return true;
  const checker = state.file.typeChecker;
  return isNullableType(type, checker, getDeclarationNode(tsNode, checker));
}

export function getValueRenderModeForBooleanTarget(
  valueNode: ts.Node,
  state: TranspileState
): LogicalExpressionNodeType {
  const typeChecker = state.file.typeChecker;

  const argumentValueType = getCachedType(typeChecker, valueNode);
  if (isStrictBooleanType(argumentValueType)) {
    return shouldRenderAsEqualsTrue(valueNode, argumentValueType, state)
      ? LogicalExpressionNodeType.EqualsTrue
      : LogicalExpressionNodeType.AsIs;
  }

  return LogicalExpressionNodeType.Truthy;
}

export function getValueRenderModeForObjectKey(
  node: ObjectProperty & EmissionNode,
  keyText: string,
  state: TranspileState
): LogicalExpressionNodeType {
  if (!keyText) return LogicalExpressionNodeType.AsIs;
  const object = node.tsNode.parent;
  if (!ts.isObjectLiteralExpression(object)) return LogicalExpressionNodeType.AsIs;

  const checker = state.file.typeChecker;
  const contextualType = getObjectContext(checker, object);
  if (!contextualType) return LogicalExpressionNodeType.AsIs;

  const property = checker.getPropertyOfType(contextualType, keyText);
  const target = property
    ? getCachedTypeOfSymbolAtLocation(checker, property, object)
    : checker.getIndexInfosOfType(contextualType).find(index => index.keyType === checker.getStringType())?.type;
  if (!isStrictBooleanType(target)) return LogicalExpressionNodeType.AsIs;

  const value = getCachedType(checker, node.value.tsNode);
  if (isStrictBooleanType(value)) return LogicalExpressionNodeType.AsIs;
  return !property && shouldRenderAsEqualsTrue(node.value.tsNode, value, state)
    ? LogicalExpressionNodeType.EqualsTrue
    : LogicalExpressionNodeType.Truthy;
}

export function getBooleanRenderedChunks(node: Node, renderMode: LogicalExpressionNodeType) {
  switch (renderMode) {
    case LogicalExpressionNodeType.EqualsTrue:
      return ['(true = ', chunks(node), ')'];
    case LogicalExpressionNodeType.Truthy:
      return ['hs_truthy(', chunks(node), ')'];
    case LogicalExpressionNodeType.TruthyPreserveInvalid:
      return ['hs_truthy_preserve_invalid(', chunks(node), ')'];
    case LogicalExpressionNodeType.AsIs:
    default:
      return [chunks(node)];
  }
}

type CallSite = ts.CallExpression | ts.NewExpression | ts.TaggedTemplateExpression;

function isCallSite(node: ts.Node): node is CallSite {
  return ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node);
}

function declaredArgumentType(node: ts.Node, checker: ts.TypeChecker): ts.Type | undefined {
  if (ts.isIdentifier(node)) {
    const decl = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (decl && ts.isVariableDeclaration(decl) && decl.type) return checker.getTypeFromTypeNode(decl.type);
  } else if (ts.isPropertyAccessExpression(node)) {
    const type = getCachedType(checker, node.expression);
    const prop = checker.getPropertyOfType(type, node.name.text);
    if (prop) return getCachedTypeOfSymbolAtLocation(checker, prop, node);
  } else if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
    const type = getCachedType(checker, node.expression);
    return checker.getIndexInfosOfType(type).find(index => index.keyType === checker.getStringType())?.type;
  }
}

const nullishFlags = ts.TypeFlags.Null | ts.TypeFlags.Undefined;

function nullish(type: ts.Type) {
  return (type.flags & nullishFlags) !== 0;
}

function nullableBoolean(type: ts.Type | undefined) {
  return (
    type?.isUnion() && type.types.some(nullish) && type.types.some(t => (t.flags & ts.TypeFlags.BooleanLike) !== 0)
  );
}

function optionalParameter(node: ts.Node | undefined) {
  return node && ts.isParameter(node) && (node.initializer !== undefined || node.questionToken !== undefined);
}

function optionalAt(decl: ts.Node | undefined, index: number, methodOnly = false) {
  if (!decl) return false;
  if (ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl)) return optionalParameter(decl.parameters[index]);
  if (!methodOnly && (ts.isFunctionDeclaration(decl) || ts.isFunctionExpression(decl) || ts.isArrowFunction(decl))) {
    return optionalParameter(decl.parameters[index]);
  }
  return false;
}

function preservesInvalid(call: CallSite, signature: ts.Signature, index: number, checker: ts.TypeChecker) {
  const parameter = signature.parameters[index];
  if (parameter.declarations?.some(optionalParameter) || optionalParameter(parameter.valueDeclaration)) return true;
  if (optionalAt(signature.getDeclaration(), index)) return true;
  if (!ts.isCallExpression(call)) return false;
  const callee = call.expression;
  const member = ts.isPropertyAccessExpression(callee);
  if (!member && !ts.isIdentifier(callee)) return false;
  const symbol = checker.getSymbolAtLocation(callee);
  return !!symbol?.declarations?.some(decl => optionalAt(decl, index, member));
}

function booleanArgumentMode(
  node: ts.Node,
  index: number,
  call: CallSite,
  signature: ts.Signature,
  state: TranspileState
): LogicalExpressionNodeType {
  const checker = state.file.typeChecker;
  const actual = getCachedType(checker, node);
  const declared = declaredArgumentType(node, checker);
  const boolean = isStrictBooleanType(actual);
  const equalsTrue = shouldRenderAsEqualsTrue(node, actual, state);
  if (boolean && !nullableBoolean(actual) && !nullableBoolean(declared) && !equalsTrue) {
    return LogicalExpressionNodeType.AsIs;
  }

  const useDefault = preservesInvalid(call, signature, index, checker);
  if (useDefault && !boolean) return LogicalExpressionNodeType.TruthyPreserveInvalid;
  const type = declared ?? actual;
  const nullable =
    nullish(type) ||
    (type.isUnion() && type.types.some(nullish)) ||
    isNullableType(type, checker) ||
    nullish(actual) ||
    (actual.isUnion() && actual.types.some(nullish)) ||
    equalsTrue;
  if (!nullable) return LogicalExpressionNodeType.Truthy;
  return useDefault ? LogicalExpressionNodeType.TruthyPreserveInvalid : LogicalExpressionNodeType.EqualsTrue;
}

function unwrapConstant(node: ts.Node, checker: ts.TypeChecker) {
  let value = unwrapTransparentExpression(node);
  const seen = new Set<ts.Node>();
  while (ts.isIdentifier(value) && !seen.has(value)) {
    seen.add(value);
    const declaration = getDeclarationNode(value, checker);
    if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer ||
        !(declaration.parent.flags & ts.NodeFlags.Const)) break;
    value = unwrapTransparentExpression(declaration.initializer);
  }
  return value;
}

function reachesArrowDefault(
  site: ts.CallExpression,
  signature: ts.Signature,
  index: number,
  state: TranspileState,
  seen = new Set<ts.ParameterDeclaration>()
): boolean {
  if (ts.isNonNullExpression(site.expression) || isIIFE(site) || site.arguments.some(ts.isSpreadElement)) return false;
  const checker = state.file.typeChecker;
  const declaration = signature?.declaration;
  const arrow = declaration && ts.isArrowFunction(declaration) ? declaration : unwrapConstant(site.expression, checker);
  if (!ts.isArrowFunction(arrow)) return false;
  if (!state.config?.transpileOptions?.enableAsyncAwait && arrow.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) return false;
  const parameter = arrow.parameters[index];
  if (!parameter || !ts.isIdentifier(parameter.name) || seen.has(parameter)) return false;
  if (parameter.initializer) return true;
  seen.add(parameter);
  const body = arrow.body;
  const call = unwrapTransparentExpression(ts.isBlock(body) && body.statements.length === 1 && ts.isReturnStatement(body.statements[0])
    ? body.statements[0].expression : body);
  if (!call || !ts.isCallExpression(call)) return false;
  return call.arguments.some((arg, i) => {
    const value = unwrapTransparentExpression(arg);
    return ts.isIdentifier(value) && getDeclarationNode(value, checker) === parameter &&
      reachesArrowDefault(call, checker.getResolvedSignature(call), i, state, seen);
  });
}

export function resolveCallArguments(node: Call, state: TranspileState) {
  if (!node.arguments.length || !node.tsNode) return;
  const site = node.tsNode;
  const call = isCallSite(site) ? site : 'expression' in site ? (site.expression as ts.Node) : undefined;
  if (!call || !isCallSite(call)) return;
  const checker = state.file.typeChecker;
  let signature: ts.Signature | undefined;
  for (let i = 0; i < node.arguments.length; i++) {
    const argument: EmissionNode = node.arguments[i];
    const source = argument.tsNode;
    if (!source || source.kind === ts.SyntaxKind.TrueKeyword || source.kind === ts.SyntaxKind.FalseKeyword) continue;
    signature ??= checker.getResolvedSignature(call);
    const declaration = signature?.declaration;
    if (declaration && ts.isCallExpression(call) && (ts.isArrowFunction(declaration) || ts.isFunctionTypeNode(declaration))) {
      const value = unwrapConstant(source, checker);
      if ((value.kind === ts.SyntaxKind.NullKeyword || (getCachedType(checker, source).flags & ts.TypeFlags.Null)) &&
          reachesArrowDefault(call, signature, i, state)) {
        addTranspileDiagnostic(DiagnosticMessages.nullArgumentToArrowDefault(), state, false, source);
      }
    }
    if (source['_needsTruthyPreserveInvalid']) {
      argument.custom_boolean_renderMode = LogicalExpressionNodeType.TruthyPreserveInvalid;
      continue;
    }
    const parameter = signature?.parameters[i];
    if (!parameter || !isStrictBooleanType(getCachedTypeOfSymbolAtLocation(checker, parameter, call))) continue;
    const mode = booleanArgumentMode(source, i, call, signature, state);
    if (mode !== LogicalExpressionNodeType.AsIs) argument.custom_boolean_renderMode = mode;
  }
}
