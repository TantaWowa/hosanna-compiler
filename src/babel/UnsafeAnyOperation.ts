import ts from 'typescript';
import { getCachedType } from '../TypeUtils.js';

const typedOperators = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken, ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken, ts.SyntaxKind.CaretToken, ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.PlusEqualsToken, ts.SyntaxKind.MinusEqualsToken, ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken, ts.SyntaxKind.PercentEqualsToken, ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken, ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken, ts.SyntaxKind.BarEqualsToken, ts.SyntaxKind.CaretEqualsToken,
]);

/** Called in expression exit order. The checker resolves narrowing and generic instantiations at each use. */
export function unsafeAnyOperation(node: ts.Node, checker: ts.TypeChecker, unsafe: WeakSet<ts.Node>): string | undefined {
  function needsType(operand: ts.Node): boolean {
    const type = getCachedType(checker, operand);
    // TS represents an unresolved symbol as an error type with the Any flag.
    if (!type || !(type.flags & ts.TypeFlags.Any) || (type as ts.Type & { intrinsicName?: string }).intrinsicName === 'error') {
      return false;
    }
    // Report user.update() once, at user.update. A typed holder whose callback
    // is any still needs a diagnostic at the call, not at the property read.
    unsafe.add(node);
    while (ts.isParenthesizedExpression(operand) || ts.isNonNullExpression(operand) ||
        ts.isAsExpression(operand) || ts.isTypeAssertionExpression(operand) || ts.isSatisfiesExpression(operand)) {
      operand = operand.expression;
    }
    return !unsafe.has(operand);
  }

  if (ts.isPropertyAccessExpression(node)) {
    if (needsType(node.expression)) return 'member access';
  } else if (ts.isElementAccessExpression(node)) {
    if (needsType(node.expression) || needsType(node.argumentExpression)) return 'index access';
  } else if (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) {
    if (ts.isComputedPropertyName(node.name) && needsType(node.name.expression)) return 'computed key';
  } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    if (needsType(node.expression)) return ts.isNewExpression(node) ? 'construction' : 'call';
  } else if (ts.isTaggedTemplateExpression(node)) {
    if (needsType(node.tag)) return 'tagged template call';
  } else if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    if (node.operator !== ts.SyntaxKind.ExclamationToken && needsType(node.operand)) return 'numeric operation';
  } else if (ts.isBinaryExpression(node)) {
    const kind = node.operatorToken.kind;
    // Equality, truth tests and the left side of instanceof can be guards.
    if (typedOperators.has(kind) && (needsType(node.left) || needsType(node.right))) return 'binary operation';
    if (kind === ts.SyntaxKind.InstanceOfKeyword && needsType(node.right)) return 'instanceof check';
    if (kind === ts.SyntaxKind.EqualsToken && (ts.isObjectLiteralExpression(node.left) || ts.isArrayLiteralExpression(node.left)) &&
        needsType(node.right)) return 'destructuring';
  } else if (ts.isSpreadElement(node) || ts.isSpreadAssignment(node)) {
    if (needsType(node.expression)) return 'spread';
  } else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
    if (needsType(node.expression)) return 'iteration';
  } else if (ts.isVariableDeclaration(node) && !ts.isIdentifier(node.name) && node.initializer) {
    if (needsType(node.type ?? node.initializer)) return 'destructuring';
  } else if (ts.isParameter(node) && !ts.isIdentifier(node.name) && 'body' in node.parent && node.parent.body) {
    if (needsType(node.type ?? node.name)) return 'destructuring';
  }
}
