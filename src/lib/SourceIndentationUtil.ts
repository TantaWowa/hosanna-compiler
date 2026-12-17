import { SourceNode } from 'source-map';
import { Chunks, createSourceNode, HsIndent, HsOutdent } from '../babel/BabelUtils.js';
import { Node } from '@babel/types'
import { HsSourceNode } from '../babel/HsSourceNode.js';

let indentationText = '';
let depth = 0;

export function resetIndentation() {
  indentationText = '';
  depth = 0;
}

export function applyIndentation(programChunks: Chunks[], indentWidth = 2) {
  return correctIndentation(programChunks, indentWidth);
}


export function correctIndentation(chunks: Chunks[], indentWidth = 2): (string | SourceNode)[] {
  const correctedChunks: (string | SourceNode)[] = [];

  for (const chunk of chunks) {
    if (chunk === HsIndent) {
      depth++;
      // console.warn(`HsIndent detected, depth: ${depth}`);
      indentationText = ' '.repeat(depth * indentWidth);
    } else if (chunk === HsOutdent) {
      depth--;
      if (depth < 0) {
        // console.error('Depth is negative');
        depth = 0;
      }
      // console.warn(`HsOutdent detected, depth: ${depth}`);
      indentationText = ' '.repeat(depth * indentWidth);
    } else if (typeof chunk === 'string') {
      // console.info('got text', chunk);
      correctedChunks.push(chunk);
    } else if (chunk instanceof HsSourceNode) {
      if (chunk['isIndentedNode']) {
        chunk.chunks[0][0] = indentationText;
      }
      const correctedChildren = correctIndentation(chunk.chunks, indentWidth);
      correctedChunks.push(new SourceNode(chunk.line, chunk.column, chunk.source, correctedChildren));
    } else if (Array.isArray(chunk)) {
      if (chunk['isIndentedNode']) {
        (chunk as any).chunks[0][0] = indentationText;
      }
      const correctedChildren = correctIndentation(chunk, indentWidth);
      correctedChunks.push(...correctedChildren);

    } else if (chunk === null || chunk === undefined) {
      console.warn('Null chunk');
    } else {
      console.error(`Unexpected chunk  ${(chunk as any)?.tsNode?.getText?.()}`);
      // throw new Error('Unexpected chunk type');
    }
  }

  return correctedChunks;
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
