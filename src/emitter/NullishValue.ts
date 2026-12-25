import type { Expression, Node, NodePath } from '../ir/index.js';

export function isWrapper(node: Node) {
  return node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion' || node.type === 'TSNonNullExpression' ||
    node.type === 'TSSatisfiesExpression' || node.type === 'ParenthesizedExpression';
}

export function operand(node: Expression): Expression {
  while (isWrapper(node)) node = node.expression;
  return node;
}

export function guardedByTruthiness(value: Expression, path: NodePath, knownNull = false) {
  if (value.type !== 'Identifier' || !value.binding?.constant) return false;
  for (; path.parent && !path.isFunction(); path = path.parentPath) {
    const parent = path.parent;
    const test = (parent.type === 'IfStatement' || parent.type === 'ConditionalExpression') && parent.consequent === path.node
      ? parent.test
      : parent.type === 'LogicalExpression' && parent.operator === '&&' && parent.right === path.node ? parent.left : undefined;
    if (test?.type === 'Identifier' && test.binding === value.binding) return true;
    if (test?.type === 'BinaryExpression' && (test.operator === '!=' || (knownNull && test.operator === '!=='))) {
      const other = test.left.type === 'Identifier' && test.left.binding === value.binding ? test.right :
        test.right.type === 'Identifier' && test.right.binding === value.binding ? test.left : undefined;
      if (other?.type === 'NullLiteral' || (test.operator === '!=' && other?.type === 'Identifier' && other.name === 'undefined' && !other.binding)) return true;
    }
  }
  return false;
}
