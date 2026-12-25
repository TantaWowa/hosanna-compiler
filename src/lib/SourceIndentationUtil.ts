import { LiteralLayout, LiteralList } from './LiteralLayout.js';
import { MappedSourceNode } from './MappedSourceNode.js';
import { Chunks, createSourceNode, HsIndent, HsOutdent } from '../babel/BabelUtils.js';
import { Node } from '@babel/types'
import { HsSourceNode } from '../babel/HsSourceNode.js';

export function applyIndentation(programChunks: Chunks[], source: string, indentWidth = 2) {
  const layout = new LiteralLayout();
  let output = new MappedSourceNode(null, null, source);
  let depth = 0;
  let indentation = '';

  function correctIndentation(items: Chunks[], location: HsSourceNode | MappedSourceNode) {
    for (const item of items) {
      if (item === HsIndent || item === HsOutdent) {
        depth = Math.max(0, depth + (item === HsIndent ? 1 : -1));
        indentation = ' '.repeat(depth * indentWidth);
      } else if (typeof item === 'string') {
        output.appendText(item, location);
      } else if (item instanceof LiteralList) {
        layout.write(item, () => output.toString().length, parts => correctIndentation(parts, location), indentation);
      } else if (item instanceof HsSourceNode) {
        if (item['isIndentedNode']) item.chunks[0][0] = indentation;
        correctIndentation(item.chunks, item);
      } else if (Array.isArray(item)) {
        correctIndentation(item, location);
      } else if (item == null) {
        console.warn('Null chunk');
      } else {
        console.error(`Unexpected chunk  ${(item as any)?.tsNode?.getText?.()}`);
      }
    }
  }

  correctIndentation(programChunks, output);
  if (layout.needsWrap(output.toString())) {
    output = new MappedSourceNode(null, null, source);
    depth = 0;
    indentation = '';
    correctIndentation(programChunks, output);
  }
  return output;
}

export function indentNode(node: Node, code: any): HsSourceNode {
  if (code?.['isIndentedNode'] !== undefined) {
    return createSourceNode(node, [code])
  }

  // Code injected before a statement must be indented independently from the
  // original statement. createSourceNode normally prepends that injected code,
  // which would move this node's indentation marker away from chunks[0][0] and
  // cause correctIndentation to overwrite the injected code itself. Build two
  // sibling source nodes instead: the injected statements, then the original
  // statement with its own indentation marker.
  const transpiledCodeBefore = node['transpiledCodeBefore'];
  if (transpiledCodeBefore?.length) {
    delete node['transpiledCodeBefore'];
    const indentedCodeNode = createSourceNode(node, ['\\INDENT\\', code]);
    indentedCodeNode['isIndentedNode'] = true;
    const sourceNode = createSourceNode(node, [...transpiledCodeBefore, indentedCodeNode]);
    node['transpiledCodeBefore'] = transpiledCodeBefore;
    node['isIndentedNode'] = true;
    return sourceNode;
  }

  const sourceNode = createSourceNode(node, ['\\INDENT\\', code]);
  node['isIndentedNode'] = true;
  sourceNode['isIndentedNode'] = true;
  return sourceNode;

}
