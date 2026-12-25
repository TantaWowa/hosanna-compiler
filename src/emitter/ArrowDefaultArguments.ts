import ts from 'typescript';
import { isFunction, type Call, type Expression, type FunctionNode, type Node } from '../ir/index.js';
import { getCachedType } from '../TypeUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { guardedByTruthiness, operand } from './NullishValue.js';
import type { TranspileState } from './TranspileState.js';

function localValue(expression: Expression, singleUse = false): Node {
  let value = operand(expression);
  let seen: Set<Expression>;
  while (value.type === 'Identifier' && value.binding?.constant && !seen?.has(value)) {
    const { path, referencePaths } = value.binding;
    if (singleUse && referencePaths.length !== 1) break;
    if (path.isFunctionDeclaration()) return path.node;
    if (!path.isVariableDeclarator() || !path.node.init || path.node.id.type !== 'Identifier') break;
    (seen ??= new Set()).add(value);
    value = operand(path.node.init);
  }
  return value;
}

function returned(fn: FunctionNode) {
  if (fn.body?.type !== 'BlockStatement') return fn.body;
  const statements = fn.body.body;
  const last = statements[statements.length - 1];
  if (last?.type === 'ReturnStatement' && statements.every(s => s === last || s.type === 'VariableDeclaration')) {
    return last.argument;
  }
}

function knownNull(argument: Expression, state: TranspileState): boolean {
  const value = localValue(argument);
  if (value.type === 'NullLiteral') return true;
  if (value.type === 'CallExpression') {
    const fn = localValue(value.callee);
    if (isFunction(fn) && !fn.async && !fn.generator && returned(fn)?.type === 'NullLiteral') return true;
  }
  return !!(argument.tsNode && (getCachedType(state.file.typeChecker, argument.tsNode).flags & ts.TypeFlags.Null));
}

function reachesDefault(fn: FunctionNode, index: number, state: TranspileState, forwarded = false): boolean {
  if (fn.async && !state.config?.transpileOptions?.enableAsyncAwait) return false;
  const param = fn.params[index];
  if (param?.type === 'AssignmentPattern') {
    return fn.type === 'ArrowFunctionExpression' && param.left.type === 'Identifier' && operand(param.right).type !== 'NullLiteral';
  }
  if (forwarded || param?.type !== 'Identifier' || !param.binding?.constant) return false;
  const call = returned(fn);
  if (call?.type !== 'CallExpression' || call.arguments.some(arg => arg.type === 'SpreadElement')) return false;
  const target = localValue(call.callee);
  return isFunction(target) && call.arguments.some((arg, i) => arg.type === 'Identifier' &&
    arg.binding === param.binding && reachesDefault(target, i, state, true));
}

export function checkArrowDefaultArguments(node: Call, state: TranspileState) {
  if (!node.arguments.length || node.callee.type === 'TSNonNullExpression') return;
  const callee = node.callee;
  let target = localValue(callee);
  let args = node.arguments;
  if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier' &&
      (callee.property.name === 'call' || callee.property.name === 'apply')) {
    target = localValue(callee.object);
    if (callee.property.name === 'call') {
      args = args.slice(1);
    } else {
      if (!args[1] || args[1].type === 'SpreadElement') return;
      const list = localValue(args[1], true);
      if (list.type !== 'ArrayExpression') return;
      args = list.elements;
    }
  } else if (!isFunction(target) && node.tsNode && ts.isCallExpression(node.tsNode)) {
    const declaration = state.file.typeChecker.getResolvedSignature(node.tsNode)?.declaration;
    if (!declaration || !ts.isArrowFunction(declaration)) return;
    target = declaration.irNode;
  }
  if (!isFunction(target)) return;
  if (target.type !== 'ArrowFunctionExpression' && returned(target)?.type !== 'CallExpression') return;
  let index = 0;
  for (const arg of args) {
    const spread = arg?.type === 'SpreadElement' ? localValue(arg.argument, true) : undefined;
    if (spread && spread.type !== 'ArrayExpression') return;
    for (const entry of spread?.type === 'ArrayExpression' ? spread.elements : [arg]) {
      if (entry?.type === 'SpreadElement') return;
      if (entry && reachesDefault(target, index, state) && knownNull(entry, state) &&
          !guardedByTruthiness(operand(entry), state.nodePath, true)) {
        addTranspileDiagnostic(DiagnosticMessages.nullArgumentToArrowDefault(), state, false,
          arg.type === 'SpreadElement' && arg.argument.type === 'Identifier' ? arg.tsNode : entry.tsNode);
      }
      index++;
    }
  }
}
