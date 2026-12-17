import { Chunks } from './BabelUtils.js';

export class HsSourceNode {
  line: number | null;
  column: number | null;
  source: string | null;
  chunks: Chunks[];

  constructor(line: number | null, column: number | null, source: string | null, chunks: Chunks[]) {
    this.line = line;
    this.column = column;
    this.source = source;
    this.chunks = chunks;
  }

  getText() {
    const getTextRecursive = (chunk: Chunks): string => {
      if (typeof chunk === 'string') {
        return chunk;
      } else if (chunk instanceof HsSourceNode) {
        return chunk.getText();
      } else if (Array.isArray(chunk)) {
        return chunk.map(getTextRecursive).join('');
      }
      return '';
    };

    return this.chunks.map(getTextRecursive).join('');
  }

}
