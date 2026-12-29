import ts from 'typescript';
import { getCachedType, getCachedTypeSymbol } from '../TypeUtils.js';
import type { Call, Node, TemplateElement, TemplateLiteral } from '../ir/index.js';
import { renderNullishConversion } from './TypeofExpression.js';
import { TranspileState } from './TranspileState';
import { Chunks, chunks, createSourceNode } from './EmitUtils';

// A call used as a statement (including under void) must remain a call.
// Only elide a string conversion where the enclosing expression consumes it.
function consumesResult(state: TranspileState): boolean {
  const parent = state.nodePath.parent;
  return parent.type === 'VariableDeclarator' || parent.type === 'ReturnStatement' ||
    parent.type === 'AssignmentExpression' || parent.type === 'BinaryExpression' ||
    parent.type === 'ArrayExpression' || parent.type === 'CallExpression' ||
    parent.type === 'MemberExpression' || parent.type === 'ObjectProperty';
}

export function stringConstructor(node: Call, state: TranspileState): Chunks {
  const arg = node.arguments[0];
  if (!arg) return consumesResult(state) ? '""' : ['hs_toString("")'];
  if (node.type === 'CallExpression' && !node.optional && node.arguments.length === 1 &&
      (arg.type === 'StringLiteral' || arg.type === 'NumericLiteral' || arg.type === 'ArrayExpression' ||
       arg.type === 'ObjectExpression' || (arg.type === 'UnaryExpression' && arg.operator === '-' && arg.argument.type === 'NumericLiteral'))) {
    return stringConversion(arg, state);
  }
  const converted = arg.type === 'SpreadElement' ? undefined : renderNullishConversion(arg, state, 'String');
  const value = converted ?? chunks(arg);
  if (state.config.libraryMode === 'code' || state.nodePath.getFunctionParent()?.getData('unsafeStringConversion')) {
    return ['hs_toString(hs_coalesce(', value, ', "undefined"))'];
  }
  return ['hs_jsString(', value, ')'];
}

// Only for existing ordinary decimal conversions. Never trust an identifier's
// initializer alone: a cast write or a shadowed local can change its Roku value.
export function stringConversion(node: Node, state: TranspileState, value: Chunks = chunks(node)): Chunks {
  const source = node.tsNode;
  const fallback: Chunks = ['hs_toString(', value, ')'];
  if (!source || state.nodePath.getFunctionParent()?.getData('unsafeStringConversion')) return fallback;
  if (ts.isNumericLiteral(source) || (ts.isPrefixUnaryExpression(source) &&
      source.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(source.operand))) {
    return ['hs_numberToString(', value, ')'];
  }
  // A literal can expand to a concatenation with chr(10). Preserve grouping.
  if (ts.isStringLiteralLike(source) && consumesResult(state)) return ['(', value, ')'];

  // Code libraries share a host bridge that can omit either optional helper.
  if (!ts.isIdentifier(source) || state.config.libraryMode === 'code') return fallback;
  const checker = state.file.typeChecker;
  const decl = getCachedTypeSymbol(checker, source)?.valueDeclaration;
  if (!decl || !(ts.isParameter(decl) || ts.isVariableDeclaration(decl))) return fallback;
  if (ts.isVariableDeclaration(decl) && !decl.initializer && !ts.isForInStatement(decl.parent.parent)) return fallback;
  const flags = getCachedType(checker, source)?.flags ?? 0;
  if (flags & ts.TypeFlags.NumberLike) return ['hs_toStringNumeric(', value, ')'];
  if (flags & ts.TypeFlags.StringLike) return ['hs_toStringText(', value, ')'];
  return fallback;
}

export function handleTemplateLiteral(node: TemplateLiteral, state: TranspileState) {
  const parts: Chunks = [];

  node.quasis.forEach((quasi: TemplateElement, i: number) => {
    // Add the static part
    if (quasi.value.raw !== '') {
      parts.push(chunks(quasi));
      parts.push(' + ');
    }
    // Add the expression if there is one at this position
    if (i < node.expressions.length) {
      parts.push(stringConversion(node.expressions[i], state));
      parts.push(' + ');
    }
  });

  // Remove the last ' + ' if it exists
  const lastPart = parts[parts.length - 1]
  if (lastPart === ' + ') {
    parts.pop();
  }

  if (parts.length === 0) {
    return createSourceNode(node, '""');
  }
  // Join parts with concatenation and ensure proper newlines
  return createSourceNode(node, parts);
}