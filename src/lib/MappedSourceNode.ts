import { type MappedPosition, SourceNode } from 'source-map';

export type Span = [sourceIndex: number, line: number, column: number, length: number, name?: string];

export function walkSpans(
  code: string,
  sources: string[],
  spans: Span[] | Int32Array,
  visit: Parameters<SourceNode['walk']>[0]
) {
  let start = 0;
  if (spans instanceof Int32Array) {
    for (let i = 0; i < spans.length; i += 4) {
      const end = start + spans[i + 3];
      visit(code.slice(start, end), {
        source: sources[spans[i]],
        line: spans[i + 1] || null,
        column: spans[i + 2] < 0 ? null : spans[i + 2],
        name: null,
      });
      start = end;
    }
    return;
  }
  for (const [index, line, column, length, name] of spans) {
    visit(code.slice(start, start + length), { source: sources[index], line, column, name });
    start += length;
  }
}

export class MappedSourceNode extends SourceNode {
  private code = '';
  readonly sources: string[] = [];
  private rows: Span[] = [];
  private packed?: Int32Array;

  get packedSpans() {
    return this.packed;
  }

  get spans(): Span[] {
    if (this.packed) {
      const spans = this.packed;
      for (let i = 0; i < spans.length; i += 4) {
        this.rows.push([spans[i], spans[i + 1] || null, spans[i + 2] < 0 ? null : spans[i + 2], spans[i + 3], null]);
      }
      this.packed = undefined;
    }
    return this.rows;
  }

  static fromPacked(code: string, sources: string[], spans: Int32Array) {
    const mapped = new MappedSourceNode();
    mapped.code = code;
    for (const source of sources) mapped.sources.push(source);
    mapped.packed = spans;
    return mapped;
  }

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
    walkSpans(this.code, this.sources, this.packed ?? this.rows, visit);
  }
}
