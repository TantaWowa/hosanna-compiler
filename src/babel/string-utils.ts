import { TemplateElement, TemplateLiteral } from '@babel/types';
import { TranspileState } from './TranspileState';
import { Chunks, chunks, createSourceNode } from './BabelUtils';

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
      parts.push('hs_toString(');
      parts.push(chunks(node.expressions[i]));
      parts.push(')');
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