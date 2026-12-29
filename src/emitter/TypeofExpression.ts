import ts from 'typescript';
import type { Binding, ConditionalExpression, Expression, LogicalExpression, Node, NodePath, UnaryExpression } from '../ir/index.js';
import { getCachedType, getCachedTypeSymbol } from '../TypeUtils.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { createSourceNode, chunks, joinSourceNodes, type Chunks } from './EmitUtils.js';
import { guardedByTruthiness, isWrapper, operand } from './NullishValue.js';
import type { TranspileState } from './TranspileState.js';

function enclosingNullishConversion(path: NodePath) {
  let discarded = false;
  while (path?.parent) {
    const parent = path.parent;
    if (parent.type === 'UnaryExpression' && parent.operator === 'typeof') return { path: path.parentPath, discarded, kind: 'typeof' as const };
    if ((parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') &&
        parent.callee.type === 'Identifier' && parent.callee.name === 'String' && !parent.callee.binding &&
        parent.arguments[0] === path.node) return { path: path.parentPath, discarded, kind: 'String' as const };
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

function guardTerm(test: Expression, binding: Binding, whenTrue: boolean) {
  if (test.type !== 'BinaryExpression' || test.left.type === 'PrivateName') return;
  const equal = test.operator === '===' || test.operator === '==';
  if (!equal && test.operator !== '!==' && test.operator !== '!=') return;
  const left = operand(test.left);
  const right = operand(test.right);
  const positive = equal === whenTrue;
  const onLeft = left.type === 'UnaryExpression' || (left.type === 'Identifier' && left.binding === binding);
  const node = onLeft ? left : right;
  const target = onLeft ? right : left;
  if (node.type === 'Identifier' && node.binding === binding && !positive) {
    const nullValue = target.type === 'NullLiteral';
    if (!nullValue && !(target.type === 'Identifier' && target.name === 'undefined' && !target.binding)) return;
    const excludes = test.operator === '==' || test.operator === '!=' ? ts.TypeFlags.Null | ts.TypeFlags.Undefined :
      nullValue ? ts.TypeFlags.Null : ts.TypeFlags.Undefined;
    return { node, excludes };
  }
  if (node.type === 'UnaryExpression' && node.operator === 'typeof' && target.type === 'StringLiteral' && target.value === 'object') {
    const value = operand(node.argument);
    if (value.type === 'Identifier' && value.binding === binding) {
      return { node, excludes: positive ? ts.TypeFlags.Undefined : ts.TypeFlags.Null };
    }
  }
}

function pairedGuard(first: ReturnType<typeof guardTerm>, second: ReturnType<typeof guardTerm>, check?: Node) {
  return first && second && (!check || first.node === check || second.node === check) &&
    mixedNullish(first.excludes | second.excludes);
}

function logicalGuard(test: LogicalExpression, binding: Binding, check?: Node) {
  if (test.operator === '??') return;
  let left = operand(test.left);
  let right = operand(test.right);
  while (left.type === 'LogicalExpression' && left.operator === test.operator) left = operand(left.right);
  while (right.type === 'LogicalExpression' && right.operator === test.operator) right = operand(right.left);
  return pairedGuard(guardTerm(left, binding, test.operator === '&&'), guardTerm(right, binding, test.operator === '&&'), check);
}

function returned(branch: Node) {
  if (branch?.type === 'BlockStatement' && branch.body.length === 1) branch = branch.body[0];
  if (branch?.type === 'ReturnStatement') return branch;
}

function branchGuard(test: Expression, yes: Expression, no: Expression, binding: Binding, check: Node) {
  if (!yes || !no) return false;
  yes = operand(yes);
  no = operand(no);
  const fallback = yes.type === 'BooleanLiteral' ? yes : no;
  if (fallback.type !== 'BooleanLiteral') return false;
  return pairedGuard(guardTerm(operand(test), binding, fallback === no),
    guardTerm(fallback === no ? yes : no, binding, !fallback.value), check);
}

function typeFlags(type: ts.Type) {
  return type.isUnion() ? type.types.reduce((flags, part) => flags | part.flags, 0) : type.flags;
}

function mixedNullish(flags: number) {
  return !!(flags & ts.TypeFlags.Null) && !!(flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void));
}

function guardEffect(test: Expression, binding: Binding, whenTrue: boolean, checker: ts.TypeChecker): 'safe' | 'ambiguous' | undefined {
  test = operand(test);
  if (test.type === 'UnaryExpression' && test.operator === '!') return guardEffect(test.argument, binding, !whenTrue, checker);
  if (test.type === 'Identifier' && test.binding === binding && whenTrue) return 'safe';
  if (test.type === 'LogicalExpression' && test.operator === (whenTrue ? '&&' : '||')) {
    if (logicalGuard(test, binding)) return 'safe';
    const left = guardEffect(test.left, binding, whenTrue, checker);
    const right = guardEffect(test.right, binding, whenTrue, checker);
    return left === 'safe' || right === 'safe' ? 'safe' : left ?? right;
  }
  const term = guardTerm(test, binding, whenTrue);
  if (term?.node.type !== 'Identifier') return;
  if (mixedNullish(term.excludes)) return 'safe';
  if (mixedNullish(typeFlags(getCachedType(checker, term.node.tsNode)))) return 'ambiguous';
}

function ambiguousNullish(value: Expression, path: NodePath, checker: ts.TypeChecker, flags: number) {
  let ambiguous = mixedNullish(flags);
  if (value.type !== 'Identifier' || !value.binding || value.binding.kind === 'module') return ambiguous;
  const binding = value.binding;
  const check = path.node;
  function guarded(test: Expression, whenTrue: boolean) {
    if (!binding.constant) return false;
    const effect = guardEffect(test, binding, whenTrue, checker);
    if (effect === 'ambiguous') ambiguous = true;
    return effect === 'safe';
  }
  for (; path.parent && !path.isFunction(); path = path.parentPath) {
    const parent = path.parent;
    if (parent.type === 'LogicalExpression' && parent.operator !== '??') {
      if (logicalGuard(parent, binding, check) || (parent.right === path.node && guarded(parent.left, parent.operator === '&&'))) return false;
    } else if (parent.type === 'IfStatement' || parent.type === 'ConditionalExpression') {
      const yes = parent.type === 'IfStatement' ? returned(parent.consequent)?.argument : parent.consequent;
      const no = parent.type === 'IfStatement' ? returned(parent.alternate ?? path.parentPath.getNextSibling()?.node)?.argument : parent.alternate;
      if (branchGuard(parent.test, yes, no, binding, check)) return false;
      if (parent.test !== path.node && guarded(parent.test, parent.consequent === path.node)) return false;
    } else if (parent.type === 'BlockStatement') {
      for (let i = Number(path.key) - 1; i >= 0; i--) {
        const previous = parent.body[i];
        if (previous.type !== 'IfStatement' || previous.alternate) continue;
        const exit = returned(previous.consequent);
        if (!exit) continue;
        if (i + 1 === path.key && path.node.type === 'ReturnStatement' &&
            branchGuard(previous.test, exit.argument, path.node.argument, binding, check)) return false;
        if (guarded(previous.test, false)) return false;
      }
    }
  }
  return ambiguous;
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

export function nullishFlags(value: Expression, state: TranspileState, seen = new Set<Expression>()): number {
  const node = value.tsNode;
  if (!node || seen.has(value)) return 0;
  seen.add(value);
  const checker = state.file.typeChecker;
  const options = state.file.tsProgram.getCompilerOptions();
  if (options.strictNullChecks ?? options.strict) {
    return typeFlags(getCachedType(checker, node));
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

export function renderDiscardedVoid(node: UnaryExpression, state: TranspileState) {
  if (!enclosingNullishConversion(state.nodePath)) return;
  const value = operand(node.argument);
  return createSourceNode(node, value.type === 'SequenceExpression'
    ? ['[', joinSourceNodes(value.expressions.map(chunks)), ']']
    : chunks(node.argument));
}

type Conversion = 'typeof' | 'String';

function defaultOperand(arg: Expression, kind: Conversion): Chunks {
  return kind === 'typeof' ? ['hs_typeof(', chunks(arg), ')'] : chunks(arg);
}

export function renderNullishConversion(arg: Expression, state: TranspileState, kind: Conversion, path = state.nodePath): Chunks | undefined {
  const value = operand(arg);
  if (value.type === 'NullLiteral') return kind === 'typeof' ? '"object"' : '"null"';
  if (value.type === 'UnaryExpression' && value.operator === 'void') {
    if (isLiteral(operand(value.argument))) return '"undefined"';
    return ['hs_coalesce("undefined", ', chunks(arg), ')'];
  }
  if (value.type === 'ConditionalExpression') return value['convertedBranches'] ? chunks(arg) : undefined;
  if (value.type === 'SequenceExpression') {
    const last = value.expressions[value.expressions.length - 1];
    const result = renderNullishConversion(last, state, kind, path) ?? defaultOperand(last, kind);
    return value.expressions.slice(0, -1).reduceRight<Chunks>((rest, item) =>
      ['hs_ternary(false, ', chunks(item), ', ', rest, ')'], result);
  }
  if (kind === 'typeof' && guardIgnoresNullishDifference(path)) return;
  const flags = nullishFlags(value, state);
  if (!(flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) || guardedByTruthiness(value, path)) return;
  if (ambiguousNullish(value, path, state.file.typeChecker, flags)) {
    if (kind === 'typeof') {
      addTranspileDiagnostic(DiagnosticMessages.unaryOperatorOnInvalidType('typeof'), state, false, path.node.tsNode);
    } else {
      addTranspileDiagnostic(DiagnosticMessages.ambiguousStringConversion(), state, false, arg.tsNode);
    }
  }
  if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return;
  return kind === 'typeof' ? ['hs_typeof(hs_coalesce(', chunks(arg), ', {}))'] : ['hs_coalesce(', chunks(arg), ', "null")'];
}

export function convertedBranches(node: ConditionalExpression, state: TranspileState) {
  const context = enclosingNullishConversion(state.nodePath);
  if (!context) return;
  const lazy = [node.consequent, node.alternate].map(operand).some(arm =>
    !isLiteral(arm) && arm.type !== 'Identifier' &&
    !(arm.type === 'UnaryExpression' && arm.operator === 'void' && isLiteral(operand(arm.argument))));
  if (context.discarded) return { lazy, consequent: chunks(node.consequent), alternate: chunks(node.alternate) };
  const yes = renderNullishConversion(node.consequent, state, context.kind, context.path);
  const no = renderNullishConversion(node.alternate, state, context.kind, context.path);
  if (!yes && !no) return;
  node['convertedBranches'] = true;
  return {
    consequent: [createSourceNode(node.consequent, yes ?? defaultOperand(node.consequent, context.kind))],
    alternate: [createSourceNode(node.alternate, no ?? defaultOperand(node.alternate, context.kind))],
    lazy,
  };
}
