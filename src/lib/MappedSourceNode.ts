import { type MappedPosition, SourceNode } from 'source-map';

export type Span = [sourceIndex: number, line: number, column: number, length: number, name?: string];

export function walkSpans(code: string, sources: string[], spans: Span[], visit: Parameters<SourceNode['walk']>[0]) {
  let start = 0;
  for (const [index, line, column, length, name] of spans) {
    visit(code.slice(start, start + length), { source: sources[index], line, column, name });
    start += length;
  }
}

export class MappedSourceNode extends SourceNode {
  private code = '';
  readonly sources: string[] = [];
  readonly spans: Span[] = [];

  static from(node: SourceNode) {
    const mapped = new MappedSourceNode();
    node.walk((text, original) => mapped.appendText(text, original));
    return mapped;
  }

  appendText(text: string, original: MappedPosition) {
    if (!text) return;
    const source = original.source ?? null;
    const line = original.line ?? null;
    const column = original.column ?? null;
    const name = original.name ?? null;
    let index = this.sources.indexOf(source);
    if (index < 0) index = this.sources.push(source) - 1;
    this.code += text;
    const last = this.spans[this.spans.length - 1];
    if (last && last[0] === index && last[1] === line && last[2] === column && last[4] === name) {
      last[3] += text.length;
    } else {
      this.spans.push([index, line, column, text.length, name]);
    }
  }

  toString() {
    return this.code;
  }

  walk(visit: Parameters<SourceNode['walk']>[0]) {
    walkSpans(this.code, this.sources, this.spans, visit);
  }
}
