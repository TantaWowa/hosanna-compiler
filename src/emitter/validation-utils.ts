import { isFunction, traverseFast, type LogicalExpression, type Node } from '../ir/index.js';

export const LOGICAL_EXPRESSION_COMPLEXITY_LIMIT = 32;

// Keep the existing branch estimate (two child nodes per logical operator).
// Include literal entries inside arguments and the helpers emitted when
// a chain must return the selected JavaScript value.
export function estimateLogicalExpressionComplexity(root: LogicalExpression, isValueChain: boolean): number {
  const operands: Node[] = [root.left, root.right];
  let score = isValueChain ? 1 : 0; // hs_logical_chain
  while (operands.length) {
    const operand = operands.pop()!;
    score++;
    if (operand.type === 'LogicalExpression') {
      operands.push(operand.left, operand.right);
    } else {
      if (isValueChain) score++; // hs_logical_value_and / hs_logical_value_or
      score += countArgumentAndLiteralSlots(operand);
    }
  }
  return score;
}

function countArgumentAndLiteralSlots(node: Node): number {
  if (node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression' || node.type === 'TSNonNullExpression' ||
      node.type === 'TSTypeAssertion' || node.type === 'ParenthesizedExpression') {
    return countArgumentAndLiteralSlots(node.expression);
  }
  // A comparison produces one scalar operand. A call used as the operand
  // itself also has to supply its arguments. Literal contents contribute in
  // either case, even under a cast, a comparison, or a computed property.
  const isCallOperand = node.type === 'CallExpression' || node.type === 'OptionalCallExpression';
  let slots = 0;
  traverseFast(node, child => {
    if (isFunction(child)) return traverseFast.skip; // Its body is a separate expression scope.
    if (child.type === 'ArrayExpression') slots += child.elements.length;
    if (child.type === 'ObjectExpression') slots += child.properties.length;
    if (isCallOperand && (child.type === 'CallExpression' || child.type === 'OptionalCallExpression')) {
      slots += child.arguments.length;
    }
  });
  return slots;
}

export function isRecursionPossibleForLogicalExpression(node: LogicalExpression): boolean {
  const queue = [node.left, node.right];
  while (queue.length) {
    const current = queue.shift();
    if (current.type === 'CallExpression') {
      return true;
    }
    if (current.type === 'LogicalExpression') {
      queue.push(current.left, current.right);
    }
  }
  return false;
}
