import ts from 'typescript';
import type { Call, CallExpression, Expression } from '../ir/index.js';
import { getCachedType, isTsTypeBooleanLikeType } from '../TypeUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { chunks, createSourceNode } from './EmitUtils.js';
import { operand } from './NullishValue.js';
import { nullishFlags } from './TypeofExpression.js';
import type { TranspileState } from './TranspileState.js';

function directReturn(call: CallExpression): Expression | undefined {
  const callee = operand(call.callee);
  if (callee.type !== 'Identifier' || !callee.binding?.constant) return;
  const path = callee.binding.path;
  const fn = path.isVariableDeclarator() ? path.node.init : path.node;
  if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionDeclaration' &&
      fn.type !== 'FunctionExpression') || fn.async || fn.generator || !fn.body) return;
  let result = fn.body;
  if (result.type === 'BlockStatement') {
    const body = result.body;
    const last = body[body.length - 1];
    if (last?.type !== 'ReturnStatement' || !last.argument ||
        !body.every(s => s === last || s.type === 'VariableDeclaration' || s.type === 'ExpressionStatement')) return;
    result = last.argument;
  }
  const value = operand(result);
  if (value.type === 'Identifier' && value.binding?.kind === 'param' && value.binding.constant) {
    const index = fn.params.indexOf(value.binding.identifier);
    const arg = call.arguments[index];
    if (arg && arg.type !== 'SpreadElement' && !call.arguments.some(a => a.type === 'SpreadElement')) return arg;
  }
  return value;
}

interface Representation {
  number?: number | 'dynamic' | 'boolean';
  nullable?: boolean;
  undefinable?: boolean;
  unsupported?: string;
}

function mayBeZero(type: ts.Type): boolean {
  if (type.isUnion()) return type.types.some(mayBeZero);
  if (type.isNumberLiteral()) return type.value === 0;
  return !!(type.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter));
}

function representation(expression: Expression, state: TranspileState, seen = new Set<Expression>()): Representation {
  const value = operand(expression);
  const checker = state.file.typeChecker;
  if (!seen.has(value)) {
    seen.add(value);
    if (value.type === 'NumericLiteral') return { number: value.value };
    if (value.type === 'NullLiteral') return { nullable: true };
    if (value.type === 'Identifier') {
      if (value.name === 'undefined' && !value.binding) return { undefinable: true };
      if (value.name === 'Infinity' && !value.binding) return { number: Infinity };
      if (value.name === 'NaN' && !value.binding) return {};
      const path = value.binding?.path;
      if (value.binding?.constant && path.isVariableDeclarator() && path.node.id.type === 'Identifier' && path.node.init) {
        return representation(path.node.init, state, seen);
      }
    }
    if (value.type === 'MemberExpression' && value.object.type === 'Identifier' && value.object.name === 'Number' &&
        !value.object.binding && !value.computed && value.property.type === 'Identifier') {
      const constant = Number[value.property.name as keyof NumberConstructor];
      if (typeof constant === 'number') return { number: constant };
    }
    if (value.type === 'UnaryExpression') {
      if (value.operator === 'void') return seen.size === 1 ? { undefinable: true } :
        { unsupported: 'cannot compare a stored void expression on Roku. Run its effects first and pass undefined.' };
      if (value.operator === '+' && isTsTypeBooleanLikeType(getCachedType(checker, value.argument.tsNode))) {
        return { number: 'boolean' };
      }
      if (value.operator === '-' || value.operator === '+') {
        const arg = representation(value.argument, state, seen);
        if (value.operator === '-' && arg.number === 'boolean') {
          return { unsupported: 'cannot preserve a negated boolean conversion on Roku. Use a conditional to choose -1 or 0.' };
        }
        if (value.operator === '-' && typeof arg.number === 'number') return { number: -arg.number };
        return arg;
      }
    }
    if (value.type === 'CallExpression') {
      const result = directReturn(value);
      if (result) return representation(result, state, seen);
    }
  }
  const type = getCachedType(checker, value.tsNode);
  const flags = nullishFlags(value, state);
  const unknown = !!(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) ||
    (!flags && !!(type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)));
  return {
    number: mayBeZero(type) ? 'dynamic' : undefined,
    nullable: unknown || !!(flags & ts.TypeFlags.Null),
    undefinable: unknown || !!(flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)),
  };
}

function losesPrecision(n: number) {
  return !Number.isFinite(n) || Math.abs(n) >= Number.MAX_SAFE_INTEGER || (!Number.isInteger(n) && Math.fround(n) !== n);
}

function argument(expression: Expression, info: Representation) {
  const value = operand(expression);
  if (info.number === 'boolean') {
    const input = value.type === 'UnaryExpression' ? value.argument : expression;
    return ['hs_ternary(', chunks(input), ', 1, 0)'];
  }
  if (value.type === 'UnaryExpression' && value.operator === 'void') {
    return createSourceNode(value, ['hs_ternary(false, ', chunks(value.argument), ', invalid)']);
  }
  return chunks(expression);
}

export function renderObjectIs(node: Call, state: TranspileState) {
  function reject(reason: string) {
    addTranspileDiagnostic(DiagnosticMessages.objectIsUnsupported(reason), state);
    return createSourceNode(node, ['invalid']);
  }
  const spread = node.arguments.length === 1 && node.arguments[0].type === 'SpreadElement' ?
    operand(node.arguments[0].argument) : undefined;
  const args = spread?.type === 'ArrayExpression' ? spread.elements : node.arguments;
  const [left, right] = args;
  if (args.length !== 2 || !left || !right || left.type === 'SpreadElement' || right.type === 'SpreadElement') {
    return reject('requires two individual arguments or a two-element array literal on Roku.');
  }

  const a = operand(left);
  const b = operand(right);
  const x = representation(a, state);
  const y = representation(b, state);
  if (x.unsupported || y.unsupported) return reject(x.unsupported ?? y.unsupported);
  let first = argument(left, x);
  const second = argument(right, y);
  const compare = () => ['hs_strict_equal(', first, ', ', second, ')'];
  if (state.nodePath.parent.type === 'ExpressionStatement' ||
      (a.type === 'Identifier' && b.type === 'Identifier' && a.binding && a.binding === b.binding)) {
    return createSourceNode(node, compare());
  }

  if ((x.nullable && y.undefinable) || (x.undefinable && y.nullable)) {
    if ((x.nullable && x.undefinable) || (y.nullable && y.undefinable)) {
      return reject('cannot distinguish null and undefined after both become invalid on Roku. Narrow the values before comparing them.');
    }
    first = ['hs_coalesce(', first, ', {})'];
  }
  if (typeof x.number === 'number' && typeof y.number === 'number' &&
      ((x.number === 0 && y.number === 0) || losesPrecision(x.number) || losesPrecision(y.number))) {
    return createSourceNode(node, [`hs_coalesce(${Object.is(x.number, y.number)}, `, compare(), ')']);
  }
  if ((x.number === 'boolean' && Object.is(y.number, -0)) || (y.number === 'boolean' && Object.is(x.number, -0))) {
    return createSourceNode(node, ['hs_coalesce(false, ', compare(), ')']);
  }
  if (x.number === 'dynamic' || y.number === 'dynamic') {
    const other = x.number === 'dynamic' ? y.number : x.number;
    if (other === 'dynamic' || other === 'boolean' || other === 0) {
      return reject('cannot distinguish +0 and -0 after Roku loses the sign of zero. Track the sign separately.');
    }
    if (typeof other === 'number' && losesPrecision(other)) {
      return reject('cannot preserve the precision of this numeric comparison on Roku. Use a representable constant.');
    }
  }
  return createSourceNode(node, compare());
}
