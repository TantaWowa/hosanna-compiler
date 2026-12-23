import ts from 'typescript';
import { getCachedType } from '../TypeUtils.js';

const mapOperations = new Set(['get', 'set', 'has', 'delete', 'clear', 'keys', 'values', 'entries']);

function getEscapingType(node: ts.Node, checker: ts.TypeChecker): ts.Type | undefined {
  if (ts.isElementAccessExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) ||
      ts.isSpreadAssignment(node)) {
    return getCachedType(checker, node.expression);
  }
  if (ts.isShorthandPropertyAssignment(node)) return getCachedType(checker, node.name);
  const parent = node.parent;
  if (!parent) return;
  const argument = (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression !== node;
  const container = ts.isArrayLiteralExpression(parent) || (ts.isPropertyAssignment(parent) && parent.initializer === node);
  const initializer = (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent)) && parent.initializer === node;
  const assignment = ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node;
  const returned = ts.isReturnStatement(parent) || (ts.isArrowFunction(parent) && parent.body === node);
  if (!argument && !container && !initializer && !assignment && !returned) return;
  if (!ts.isExpression(node)) return;
  const context = checker.getContextualType(node);
  const type = getCachedType(checker, node);
  if (context && context.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.NonPrimitive)) return type;
  const owner = type.getSymbol();
  if (owner && owner.flags & ts.SymbolFlags.Class && node.kind !== ts.SyntaxKind.ThisKeyword) {
    if (argument || container || (context && context.getSymbol() !== owner)) return type;
  }
}

export class PrivateMapIteration {
  private readonly dynamicOwners = new Set<ts.Symbol>();
  private readonly eligible = new Map<ts.PropertyDeclaration, boolean>();

  observe(node: ts.Node, checker: ts.TypeChecker) {
    const type = getEscapingType(node, checker);
    if (type) this.markDynamic(checker.getBaseConstraintOfType(type) ?? type);
  }

  private markDynamic(type: ts.Type) {
    if (type.isUnionOrIntersection()) {
      for (const part of type.types) this.markDynamic(part);
      return;
    }
    if (type.getConstructSignatures().length) return;
    const owner = type.getSymbol();
    if (!owner || !(owner.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) || this.dynamicOwners.has(owner)) return;
    this.dynamicOwners.add(owner);
    for (const base of type.getBaseTypes() ?? []) this.markDynamic(base);
  }

  canSnapshot(call: ts.Node | undefined, checker: ts.TypeChecker): boolean {
    if (!call || !ts.isCallExpression(call) || call.arguments.length || ts.isOptionalChain(call)) return false;
    const method = call.expression;
    if (!ts.isPropertyAccessExpression(method) || method.name.text !== 'values') return false;
    const receiver = method.expression;
    if (!ts.isPropertyAccessExpression(receiver) || receiver.expression.kind !== ts.SyntaxKind.ThisKeyword) return false;

    const field = checker.getSymbolAtLocation(receiver.name)?.valueDeclaration;
    if (!field || !ts.isPropertyDeclaration(field) || !ts.isIdentifier(field.name)) return false;
    const owner = ts.findAncestor(call, ts.isFunctionLike);
    if (!owner || !ts.isMethodDeclaration(owner) || owner.parent !== field.parent || owner.asteriskToken ||
        ts.getCombinedModifierFlags(owner) & ts.ModifierFlags.Async) return false;
    if (checker.getTypeAtLocation(receiver).getSymbol()?.name !== 'Map' ||
        !checker.getResolvedSignature(call)?.declaration?.getSourceFile().hasNoDefaultLib) return false;

    const cached = this.eligible.get(field);
    if (cached !== undefined) return cached;
    const safe = this.isOwnedMap(field, field.name.text, checker);
    this.eligible.set(field, safe);
    return safe;
  }

  private isOwnedMap(field: ts.PropertyDeclaration, name: string, checker: ts.TypeChecker): boolean {
    const flags = ts.getCombinedModifierFlags(field);
    if (!(flags & ts.ModifierFlags.Private) || flags & ts.ModifierFlags.Static ||
        ts.isAutoAccessorPropertyDeclaration(field) || ts.getDecorators(field)?.length) return false;
    const init = field.initializer;
    if (!init || !ts.isNewExpression(init) || !ts.isIdentifier(init.expression) || init.expression.text !== 'Map' ||
        !checker.getSymbolAtLocation(init.expression)?.valueDeclaration?.getSourceFile().hasNoDefaultLib) return false;
    const owner = checker.getTypeAtLocation(field.parent).getSymbol();
    if (!owner || this.dynamicOwners.has(owner)) return false;

    const unsafeUse = (node: ts.Node): boolean => {
      if (node.kind === ts.SyntaxKind.ThisKeyword && !ts.isPropertyAccessExpression(node.parent)) {
        if (!ts.isCallExpression(node.parent) || !ts.isExpression(node)) return true;
        const param = checker.getContextualType(node);
        return !param?.isClassOrInterface() || !(param.symbol.flags & ts.SymbolFlags.Interface) ||
          this.dynamicOwners.has(param.symbol) || !!param.getStringIndexType() || !!param.getProperty(name);
      }
      if (ts.isPropertyAccessExpression(node) && node.name.text === name) {
        const member = node.parent;
        if (node.expression.kind !== ts.SyntaxKind.ThisKeyword || !ts.isPropertyAccessExpression(member)) return true;
        if (member.name.text === 'size') return false;
        const call = member.parent;
        if (!mapOperations.has(member.name.text) || !ts.isCallExpression(call) || call.expression !== member) return true;
        if (member.name.text === 'set' && !ts.isExpressionStatement(call.parent)) return true;
      }
      return !!ts.forEachChild(node, unsafeUse);
    };

    return !unsafeUse(field.parent);
  }
}
