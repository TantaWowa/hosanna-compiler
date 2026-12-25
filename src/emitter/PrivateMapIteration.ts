import ts from 'typescript';
import { getCachedType } from '../TypeUtils.js';

const mapOperations = new Set(['get', 'set', 'has', 'delete', 'clear', 'keys', 'values', 'entries']);

const referenceOperators = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.CommaToken,
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

function canCarryReference(node: ts.Expression) {
  switch (node.kind) {
    case ts.SyntaxKind.OmittedExpression:
    case ts.SyntaxKind.TemplateExpression:
    case ts.SyntaxKind.ArrowFunction:
    case ts.SyntaxKind.FunctionExpression:
    case ts.SyntaxKind.PrefixUnaryExpression:
    case ts.SyntaxKind.PostfixUnaryExpression:
    case ts.SyntaxKind.TypeOfExpression:
    case ts.SyntaxKind.VoidExpression:
    case ts.SyntaxKind.DeleteExpression:
      return false;
    case ts.SyntaxKind.ObjectLiteralExpression:
      return (node as ts.ObjectLiteralExpression).properties.some(ts.isSpreadAssignment);
    case ts.SyntaxKind.BinaryExpression:
      return referenceOperators.has((node as ts.BinaryExpression).operatorToken.kind);
    default:
      return true;
  }
}

type ValueSite =
  | ts.CallExpression
  | ts.NewExpression
  | ts.ArrayLiteralExpression
  | ts.PropertyAssignment
  | ts.VariableDeclaration
  | ts.PropertyDeclaration
  | ts.BinaryExpression
  | ts.ReturnStatement
  | ts.ArrowFunction;

function getEscapingType(node: ts.Node, checker: ts.TypeChecker): ts.Type | undefined {
  if (ts.isElementAccessExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) ||
      ts.isSpreadAssignment(node)) {
    return getCachedType(checker, node.expression);
  }
  if (ts.isShorthandPropertyAssignment(node)) return getCachedType(checker, node.name);
  const parent = node.parent as ValueSite;
  let passed = false;
  switch (parent?.kind) {
    case ts.SyntaxKind.CallExpression:
    case ts.SyntaxKind.NewExpression:
      if (parent.expression === node) return;
      passed = true;
      break;
    case ts.SyntaxKind.ArrayLiteralExpression:
      passed = true;
      break;
    case ts.SyntaxKind.PropertyAssignment:
    case ts.SyntaxKind.VariableDeclaration:
    case ts.SyntaxKind.PropertyDeclaration:
      if (parent.initializer !== node) return;
      passed = ts.isPropertyAssignment(parent);
      break;
    case ts.SyntaxKind.BinaryExpression:
      if (parent.right !== node || parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return;
      break;
    case ts.SyntaxKind.ReturnStatement:
      if (parent.expression !== node) return;
      break;
    case ts.SyntaxKind.ArrowFunction:
      if (parent.body !== node) return;
      break;
    default:
      return;
  }
  if (!ts.isExpression(node) || !canCarryReference(node)) return;
  const contextualOnly = ts.isArrayLiteralExpression(node) || node.kind === ts.SyntaxKind.ThisKeyword;
  let type: ts.Type | undefined;
  if (passed && !contextualOnly) {
    type = getCachedType(checker, node);
    if (type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike |
        ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Never |
        ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return;
    if (type.getSymbol()?.flags & ts.SymbolFlags.Class) return type;
  }
  const context = checker.getContextualType(node);
  if (!context) return;
  if (context.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.NonPrimitive)) {
    return type ?? getCachedType(checker, node);
  }
  if (passed || contextualOnly) return;
  type = getCachedType(checker, node);
  const owner = type.getSymbol();
  if (owner && owner.flags & ts.SymbolFlags.Class && context.getSymbol() !== owner) return type;
}

export type MapOwner = [fileName: string, statementIndex: number];

export class PrivateMapIteration {
  private readonly dynamicOwners = new Set<ts.Symbol>();
  private readonly eligible = new Map<ts.PropertyDeclaration, boolean>();

  readonly consumers = new Set<ts.SourceFile>();
  private fileOwners?: Set<ts.Symbol>;
  private restoredOwners?: MapOwner[];

  startFile(references: MapOwner[] | undefined, program: ts.Program) {
    if (references && this.restoreFile(references, program)) {
      this.restoredOwners = references;
      return true;
    }
    this.fileOwners = new Set();
    return false;
  }

  finishFile(): MapOwner[] | undefined {
    if (this.restoredOwners) {
      const references = this.restoredOwners;
      this.restoredOwners = undefined;
      return references;
    }
    const owners = this.fileOwners;
    this.fileOwners = undefined;
    const references: MapOwner[] = [];
    for (const owner of owners) {
      const declaration = owner.declarations?.[0];
      if (!declaration || !(ts.isClassDeclaration(declaration) || ts.isInterfaceDeclaration(declaration))
        || !declaration.name || !ts.isSourceFile(declaration.parent)) return;
      const source = declaration.parent;
      references.push([source.fileName, source.statements.indexOf(declaration)]);
    }
    return references;
  }

  private restoreFile(references: MapOwner[], program: ts.Program) {
    const symbols: ts.Symbol[] = [];
    const checker = program.getTypeChecker();
    for (const [path, index] of references) {
      const declaration = program.getSourceFile(path)?.statements[index];
      if (!declaration || !(ts.isClassDeclaration(declaration) || ts.isInterfaceDeclaration(declaration)) || !declaration.name) return false;
      const symbol = checker.getSymbolAtLocation(declaration.name);
      if (!symbol) return false;
      symbols.push(symbol);
    }
    for (const symbol of symbols) this.dynamicOwners.add(symbol);
    return true;
  }

  observe(node: ts.Node, checker: ts.TypeChecker) {
    if (this.restoredOwners) return;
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
    if (!owner || !(owner.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface)) || (this.fileOwners ?? this.dynamicOwners).has(owner)) return;
    this.fileOwners?.add(owner);
    this.dynamicOwners.add(owner);
    for (const base of type.getBaseTypes() ?? []) this.markDynamic(base);
  }

  canSnapshot(call: ts.Node | undefined, checker: ts.TypeChecker): boolean {
    if (!call || !ts.isCallExpression(call) || call.arguments.length || ts.isOptionalChain(call)) return false;
    const method = call.expression;
    if (!ts.isPropertyAccessExpression(method) || method.name.text !== 'values') return false;
    const receiver = method.expression;
    if (!ts.isPropertyAccessExpression(receiver) || receiver.expression.kind !== ts.SyntaxKind.ThisKeyword) return false;

    this.consumers.add(call.getSourceFile());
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
