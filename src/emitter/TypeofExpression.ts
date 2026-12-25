import ts from 'typescript';
import type { ConditionalExpression, Expression, Node, NodePath, UnaryExpression } from '../ir/index.js';
import { getCachedType, getCachedTypeSymbol } from '../TypeUtils.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { createSourceNode, chunks, joinSourceNodes, type Chunks } from './EmitUtils.js';
import type { TranspileState } from './TranspileState.js';

function isWrapper(node: Node) {
  return node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion' || node.type === 'TSNonNullExpression' ||
    node.type === 'TSSatisfiesExpression' || node.type === 'ParenthesizedExpression';
}

function operand(node: Expression): Expression {
  while (isWrapper(node)) node = node.expression;
  return node;
}

function enclosingTypeof(path: NodePath) {
  let discarded = false;
  while (path?.parent) {
    const parent = path.parent;
    if (parent.type === 'UnaryExpression' && parent.operator === 'typeof') return { path: path.parentPath, discarded };
    if (parent.type === 'UnaryExpression' && parent.operator === 'void') discarded = true;
    else if (parent.type === 'SequenceExpression') discarded ||= parent.expressions[parent.expressions.length - 1] !== path.node;
    else if (!isWrapper(parent) && !(parent.type === 'ConditionalExpression' && parent.test !== path.node)) return;
    path = path.parentPath;
  }
}

function guardIgnoresNullishDifference(path: NodePath): boolean {
  while (path.parent && isWrapper(path.parent)) path = path.parentPath;
  const parent = path.parent;
  if (parent?.type === 'ExpressionStatement' || (parent?.type === 'UnaryExpression' && parent.operator === 'void')) return true;
  if (parent?.type !== 'BinaryExpression' || !['===', '!==', '==', '!='].includes(parent.operator)) return false;
  const target = parent.left === path.node ? parent.right : parent.left;
  return target.type === 'StringLiteral' && target.value !== 'object' && target.value !== 'undefined';
}

function guardedByTruthiness(value: Expression, path: NodePath) {
  if (value.type !== 'Identifier' || !value.binding?.constant) return false;
  for (; path.parent && !path.isFunction(); path = path.parentPath) {
    const parent = path.parent;
    const test = (parent.type === 'IfStatement' || parent.type === 'ConditionalExpression') && parent.consequent === path.node
      ? parent.test
      : parent.type === 'LogicalExpression' && parent.operator === '&&' && parent.right === path.node ? parent.left : undefined;
    if (test?.type === 'Identifier' && test.binding === value.binding) return true;
    if (test?.type === 'BinaryExpression' && test.operator === '!=') {
      const other = test.left.type === 'Identifier' && test.left.binding === value.binding ? test.right :
        test.right.type === 'Identifier' && test.right.binding === value.binding ? test.left : undefined;
      if (other?.type === 'NullLiteral' || (other?.type === 'Identifier' && other.name === 'undefined' && !other.binding)) return true;
    }
  }
  return false;
}

function declaredNullishFlags(type: ts.TypeNode, checker: ts.TypeChecker, seen = new Set<ts.TypeNode>()): number {
  if (!type || seen.has(type)) return 0;
  seen.add(type);
  if (ts.isLiteralTypeNode(type) && type.literal.kind === ts.SyntaxKind.NullKeyword) return ts.TypeFlags.Null;
  if (type.kind === ts.SyntaxKind.UndefinedKeyword || type.kind === ts.SyntaxKind.VoidKeyword) return ts.TypeFlags.Undefined;
  if (ts.isParenthesizedTypeNode(type)) return declaredNullishFlags(type.type, checker, seen);
  if (ts.isUnionTypeNode(type)) {
    return type.types.reduce((flags, part) => flags | declaredNullishFlags(part, checker, seen), 0);
  }
  if (ts.isTypeReferenceNode(type)) {
    let symbol = getCachedTypeSymbol(checker, type.typeName);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    const alias = symbol?.declarations?.find(ts.isTypeAliasDeclaration);
    if (alias) return declaredNullishFlags(alias.type, checker, seen);
  }
  return 0;
}

function nullishFlags(value: Expression, state: TranspileState, seen = new Set<Expression>()): number {
  const node = value.tsNode;
  if (!node || seen.has(value)) return 0;
  seen.add(value);
  const checker = state.file.typeChecker;
  const options = state.file.tsProgram.getCompilerOptions();
  if (options.strictNullChecks ?? options.strict) {
    const type = getCachedType(checker, node);
    return type.isUnion() ? type.types.reduce((flags, part) => flags | part.flags, 0) : type.flags;
  }

  if (value.type === 'NullLiteral') return ts.TypeFlags.Null;
  if (value.type === 'Identifier') {
    if (value.name === 'undefined' && !value.binding) return ts.TypeFlags.Undefined;
    const binding = value.binding;
    if (binding?.constant && binding.path.isVariableDeclarator() && binding.path.node.init) {
      const initial = operand(binding.path.node.init);
      if (isLiteral(initial) && initial.type !== 'NullLiteral') return 0;
      const flags = nullishFlags(initial, state, seen);
      if (flags) return flags;
    }
  }
  if (value.type === 'ConditionalExpression') {
    return nullishFlags(operand(value.consequent), state, seen) | nullishFlags(operand(value.alternate), state, seen);
  }
  const declaration = ts.isCallExpression(node) ? checker.getResolvedSignature(node)?.declaration :
    getCachedTypeSymbol(checker, node)?.valueDeclaration;
  if (!declaration || !(ts.isVariableDeclaration(declaration) || ts.isParameter(declaration) ||
      ts.isPropertyDeclaration(declaration) || ts.isPropertySignature(declaration) ||
      ts.isGetAccessorDeclaration(declaration) || (ts.isCallExpression(node) && ts.isFunctionLike(declaration)))) return 0;
  let flags = declaredNullishFlags(declaration.type, checker);
  if (flags && (getCachedType(checker, node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))) return 0;
  if (ts.isOptionalChain(node) || ('questionToken' in declaration && declaration.questionToken)) flags |= ts.TypeFlags.Undefined;
  return flags;
}

function isLiteral(node: Expression) {
  return node.type === 'NumericLiteral' || node.type === 'StringLiteral' || node.type === 'BooleanLiteral' || node.type === 'NullLiteral';
}

export function renderTypeofVoid(node: UnaryExpression, state: TranspileState) {
  if (!enclosingTypeof(state.nodePath)) return;
  const value = operand(node.argument);
  return createSourceNode(node, value.type === 'SequenceExpression'
    ? ['[', joinSourceNodes(value.expressions.map(chunks)), ']']
    : chunks(node.argument));
}

export function renderTypeof(arg: Expression, state: TranspileState, path = state.nodePath): Chunks | undefined {
  const value = operand(arg);
  if (value.type === 'NullLiteral') return '"object"';
  if (value.type === 'UnaryExpression' && value.operator === 'void') {
    if (isLiteral(operand(value.argument))) return '"undefined"';
    return ['hs_coalesce("undefined", ', chunks(arg), ')'];
  }
  if (value.type === 'ConditionalExpression') return value['typeofBranches'] ? chunks(arg) : undefined;
  if (value.type === 'SequenceExpression') {
    const last = value.expressions[value.expressions.length - 1];
    const result = renderTypeof(last, state, path) ?? ['hs_typeof(', chunks(last), ')'];
    return value.expressions.slice(0, -1).reduceRight<Chunks>((rest, item) =>
      ['hs_ternary(false, ', chunks(item), ', ', rest, ')'], result);
  }
  if (guardIgnoresNullishDifference(path)) return;
  const flags = nullishFlags(value, state);
  if (!(flags & ts.TypeFlags.Null) || guardedByTruthiness(value, path)) return;
  if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) {
    addTranspileDiagnostic(DiagnosticMessages.unaryOperatorOnInvalidType('typeof'), state, false, path.node.tsNode);
    return;
  }
  return ['hs_typeof(hs_coalesce(', chunks(arg), ', {}))'];
}

export function typeofBranches(node: ConditionalExpression, state: TranspileState) {
  const context = enclosingTypeof(state.nodePath);
  if (!context) return;
  const lazy = [node.consequent, node.alternate].map(operand).some(arm =>
    !isLiteral(arm) && arm.type !== 'Identifier' &&
    !(arm.type === 'UnaryExpression' && arm.operator === 'void' && isLiteral(operand(arm.argument))));
  if (context.discarded) return { lazy, consequent: chunks(node.consequent), alternate: chunks(node.alternate) };
  const yes = renderTypeof(node.consequent, state, context.path);
  const no = renderTypeof(node.alternate, state, context.path);
  if (!yes && !no) return;
  node['typeofBranches'] = true;
  return {
    consequent: [createSourceNode(node.consequent, yes ?? ['hs_typeof(', chunks(node.consequent), ')'])],
    alternate: [createSourceNode(node.alternate, no ?? ['hs_typeof(', chunks(node.alternate), ')'])],
    lazy,
  };
}
