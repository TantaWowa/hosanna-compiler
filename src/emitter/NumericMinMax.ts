import ts from 'typescript';
import { getCachedType, isTsTypeNumberLikeType } from '../TypeUtils.js';
import type { Call, CallExpression, Expression, Identifier, Node } from '../ir/index.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { getChunksText } from './brs-utils.js';
import { chunks, createSourceNode, HsIndent, HsOutdent, type Chunks } from './EmitUtils.js';
import { getBindingOwnerFunctionScope, getLiveClosureBinding } from './LiveClosureBindings.js';
import { getEmittedLocalName } from './LocalIdentifierBindings.js';
import type { TranspileState } from './TranspileState.js';

function numericLiteral(node: Node): boolean {
  return node.type === 'NumericLiteral' ||
    (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral');
}

// The call handler checks shadowing. Only mark standard-library numeric
// pairs for statement lowering, leaving all other contexts on the same helper.
export function minMaxStrategy(node: Call, checker: ts.TypeChecker): 'pair' | 'array' | undefined {
  const call = node.tsNode;
  if (!call || !ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) ||
      !ts.isIdentifier(call.expression.expression) || call.expression.expression.text !== 'Math' ||
      !checker.getResolvedSignature(call)?.declaration?.getSourceFile().hasNoDefaultLib) return;

  if (call.arguments.length === 2 && call.arguments.every(arg =>
    !ts.isSpreadElement(arg) && isTsTypeNumberLikeType(getCachedType(checker, arg), checker))) return 'pair';

  // The array retains the boxed result. Literal numbers cannot be the spread
  // marker, whereas a typed parameter can still receive it at runtime.
  if (node.arguments.length > 0 && node.arguments.every(numericLiteral)) return 'array';
}

// Reading a plain local again is harmless. Exclude live cells, captures, typed
// slots, module accessors and async slots even if TS gives them type number.
function plainLocal(id: Identifier, state: TranspileState) {
  const scope = state.nodePath.scope;
  const owner = scope.getFunctionParent();
  const binding = scope.getBinding(id.name);
  if (!binding || !owner?.path.isFunction() || owner.path.node.async || owner.path.node.generator ||
      !['let', 'const', 'param'].includes(binding.kind) || getBindingOwnerFunctionScope(binding) !== owner ||
      getLiveClosureBinding(binding, state)) return false;
  return getChunksText(chunks(id)) === getEmittedLocalName(binding, state);
}

// Only trust straight-line literal initializers immediately before this statement.
// A constant TS binding alone misses writes through casts and inline BrightScript.
function initializedHere(id: Identifier, state: TranspileState): boolean {
  const statement = state.nodePath.node.type === 'ReturnStatement' ? state.nodePath : state.nodePath.parentPath;
  if (typeof statement.key !== 'number' || !statement.parentPath?.isBlockStatement()) return false;
  const binding = state.nodePath.scope.getBinding(id.name);
  for (let i = statement.key - 1; i >= 0; i--) {
    const prev = statement.parentPath.node.body[i];
    if (prev.type !== 'VariableDeclaration' || prev.declarations.length !== 1 || prev.leadingComments?.length) break;
    const decl = prev.declarations[0];
    if (decl.id.type !== 'Identifier' || !decl.init || !numericLiteral(decl.init)) break;
    if (binding?.identifier === decl.id) return true;
  }
  return false;
}

type Value = { code: Chunks; guard: boolean };
function operand(node: Node, state: TranspileState): Value | undefined {
  if (numericLiteral(node)) return { code: chunks(node), guard: false };
  if (node.type === 'Identifier' && plainLocal(node, state)) {
    return { code: chunks(node), guard: !initializedHere(node, state) };
  }
}

function invalidCheck(a: Value, b: Value): Chunks[] {
  const check: Chunks[] = [];
  if (a.guard) check.push(a.code, ' = invalid');
  if (a.guard && b.guard) check.push(' or ');
  if (b.guard) check.push(b.code, ' = invalid');
  return check;
}

function pair(node: Node): node is CallExpression & { numericMinMax: 'min' | 'max' } {
  return node.type === 'CallExpression' && node.arguments.length === 2 && !!node.numericMinMax;
}

function comparison(call: CallExpression, a: Value, b: Value) {
  return createSourceNode(call, [b.code, call.numericMinMax === 'max' ? ' > ' : ' < ', a.code]);
}

// Compare before writing. This also preserves the destination if a mixed
// sentinel/number comparison throws, and retains the first operand on ties.
export function minMaxAssignment(dest: Identifier, rhs: Expression, state: TranspileState) {
  if (!pair(rhs) || !plainLocal(dest, state)) return;
  const a = operand(rhs.arguments[0], state);
  const b = operand(rhs.arguments[1], state);
  if (!a || !b) return;
  const target = chunks(dest);
  const test = comparison(rhs, a, b);
  const guard = invalidCheck(a, b);
  const self = getChunksText(target) === getChunksText(a.code);
  const right = getChunksText(target) === getChunksText(b.code);
  if (self && !b.guard) {
    return createSourceNode(rhs, ['if ', a.guard ? [target, ' <> invalid and '] : [], test, ' then ', target, ' = ', b.code]);
  }
  const line = (code: Chunks) => indentNode(rhs, code);
  const choose = right ? ['not (', test, ')'] : test;
  return createSourceNode(rhs, [
    guard.length ? ['if ', guard, '\n', HsIndent, line([target, ' = invalid\n']), HsOutdent, line('else ')] : [],
    'if ', choose, '\n', HsIndent, line([target, ' = ', right ? a.code : b.code, '\n']), HsOutdent,
    self || right ? [] : [line('else\n'), HsIndent, line([target, ' = ', a.code, '\n']), HsOutdent],
    line('end if')
  ]);
}

export function minMaxReturn(expr: Expression, state: TranspileState) {
  if (!pair(expr)) return;
  const [first, last] = expr.arguments;
  const inner = pair(first) ? first : undefined;
  const a = operand(inner ? inner.arguments[0] : first, state);
  const b = operand(inner ? inner.arguments[1] : last, state);
  if (!a || !b) return;
  const guard = invalidCheck(a, b);
  const test = comparison(inner ?? expr, a, b);
  const body: Chunks[] = [];
  const line = (code: Chunks) => body.length ? indentNode(expr, code) : createSourceNode(expr, code);
  if (guard.length) body.push(line(['if ', guard, ' then return invalid\n']));
  if (inner) {
    const c = operand(last, state);
    if (!c) return;
    // The inner comparison must run before checking the outer bound. A
    // sentinel can throw even when the last argument is invalid.
    const finish = (v: Value): Chunks[] => [
      c.guard ? line(['if ', c.code, ' = invalid then return invalid\n']) : [],
      line(['if ', comparison(expr, v, c), ' then return ', c.code, '\n']),
      line(['return ', v.code, '\n'])
    ];
    body.push(line(['if ', test, '\n']));
    body.push(HsIndent, ...finish(b), HsOutdent, line('end if\n'), ...finish(a));
  } else {
    body.push(line(['if ', test, ' then return ', b.code, '\n']));
    body.push(line(['return ', a.code, '\n']));
  }
  return createSourceNode(expr, body);
}
