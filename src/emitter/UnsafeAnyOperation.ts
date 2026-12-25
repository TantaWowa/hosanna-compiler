import ts from 'typescript';
import { getCachedType, hasCachedClassMember } from '../TypeUtils.js';

const typedOperators = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.LessThanLessThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
  ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken,
  ts.SyntaxKind.CaretToken,
  ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
]);

type Operation =
  | ts.PropertyAccessExpression
  | ts.ElementAccessExpression
  | ts.PropertyAssignment
  | ts.MethodDeclaration
  | ts.PropertyDeclaration
  | ts.CallExpression
  | ts.NewExpression
  | ts.TaggedTemplateExpression
  | ts.PrefixUnaryExpression
  | ts.PostfixUnaryExpression
  | ts.BinaryExpression
  | ts.SpreadElement
  | ts.SpreadAssignment
  | ts.ForInStatement
  | ts.ForOfStatement
  | ts.VariableDeclaration
  | ts.ParameterDeclaration;

export function unsafeAnyOperation(
  input: ts.Node,
  checker: ts.TypeChecker,
  unsafe: WeakSet<ts.Node>
): string | undefined {
  const node = input as Operation;
  function needsType(operand: ts.Node): boolean {
    if (ts.isStringLiteralLike(operand) || ts.isNumericLiteral(operand) || ts.isTemplateExpression(operand) ||
        operand.kind === ts.SyntaxKind.TrueKeyword || operand.kind === ts.SyntaxKind.FalseKeyword) return false;
    const type = getCachedType(checker, operand);
    // TS represents an unresolved symbol as an error type with the Any flag.
    if (
      !type ||
      !(type.flags & ts.TypeFlags.Any) ||
      (type as ts.Type & { intrinsicName?: string }).intrinsicName === 'error'
    ) {
      return false;
    }
    // Report user.update() once, at user.update. A typed holder whose callback
    // is any still needs a diagnostic at the call, not at the property read.
    unsafe.add(node);
    while (
      ts.isParenthesizedExpression(operand) ||
      ts.isNonNullExpression(operand) ||
      ts.isAsExpression(operand) ||
      ts.isTypeAssertionExpression(operand) ||
      ts.isSatisfiesExpression(operand)
    ) {
      operand = operand.expression;
    }
    return !unsafe.has(operand);
  }

  switch (node.kind) {
    case ts.SyntaxKind.PropertyAccessExpression:
      if (node.expression.kind === ts.SyntaxKind.ThisKeyword && hasCachedClassMember(node.name)) return;
      return needsType(node.expression) ? 'member access' : undefined;
    case ts.SyntaxKind.ElementAccessExpression:
      return needsType(node.expression) || needsType(node.argumentExpression) ? 'index access' : undefined;
    case ts.SyntaxKind.PropertyAssignment:
    case ts.SyntaxKind.MethodDeclaration:
    case ts.SyntaxKind.PropertyDeclaration:
      return ts.isComputedPropertyName(node.name) && needsType(node.name.expression) ? 'computed key' : undefined;
    case ts.SyntaxKind.CallExpression:
      if (checker.getResolvedSignature(node)?.declaration) return;
      return needsType(node.expression) ? 'call' : undefined;
    case ts.SyntaxKind.NewExpression:
      return needsType(node.expression) ? 'construction' : undefined;
    case ts.SyntaxKind.TaggedTemplateExpression:
      return needsType(node.tag) ? 'tagged template call' : undefined;
    case ts.SyntaxKind.PrefixUnaryExpression:
    case ts.SyntaxKind.PostfixUnaryExpression:
      return node.operator !== ts.SyntaxKind.ExclamationToken && needsType(node.operand)
        ? 'numeric operation'
        : undefined;
    case ts.SyntaxKind.BinaryExpression: {
      const kind = node.operatorToken.kind;
      if (typedOperators.has(kind) && (needsType(node.left) || needsType(node.right))) return 'binary operation';
      if (kind === ts.SyntaxKind.InstanceOfKeyword && needsType(node.right)) return 'instanceof check';
      if (
        kind === ts.SyntaxKind.EqualsToken &&
        (ts.isObjectLiteralExpression(node.left) || ts.isArrayLiteralExpression(node.left)) &&
        needsType(node.right)
      )
        return 'destructuring';
      return;
    }
    case ts.SyntaxKind.SpreadElement:
    case ts.SyntaxKind.SpreadAssignment:
      return needsType(node.expression) ? 'spread' : undefined;
    case ts.SyntaxKind.ForInStatement:
    case ts.SyntaxKind.ForOfStatement:
      return needsType(node.expression) ? 'iteration' : undefined;
    case ts.SyntaxKind.VariableDeclaration:
      if (!ts.isIdentifier(node.name) && node.initializer && needsType(node.type ?? node.initializer))
        return 'destructuring';
      return;
    case ts.SyntaxKind.Parameter:
      if (!ts.isIdentifier(node.name) && 'body' in node.parent && node.parent.body && needsType(node.type ?? node.name))
        return 'destructuring';
  }
}
