import { LiteralLayout, LiteralList } from './LiteralLayout.js';
import { Op, renderToken } from '../ir/instructions.js';
import { MappedSourceNode } from './MappedSourceNode.js';
import { Chunks, createSourceNode, HsIndent, HsOutdent } from '../emitter/EmitUtils.js';
import type { Node } from '../ir/index.js';
import { HsSourceNode, type ResolvedStatement, statementChunks } from '../emitter/HsSourceNode.js';

export function applyIndentation(chunks: Chunks[], source: string, indentWidth = 2) {
  const root = new HsSourceNode(null, null, source, []);
  const sources = [source ?? null];
  const indents = [''];
  let sourceIndex = 0;
  let depth = 0;
  const parts: string[] = [];
  const layout = new LiteralLayout();
  let offset = 0;
  let spans = new Int32Array(1024);
  let size = 0;

  function append(text: string, location: HsSourceNode) {
    if (!text) return;
    parts.push(text);
    offset += text.length;
    const path = location.source ?? null;
    if (path !== sources[sourceIndex]) {
      sourceIndex = sources.indexOf(path);
      if (sourceIndex === -1) sourceIndex = sources.push(path) - 1;
    }
    const line = location.line ?? 0;
    const column = location.column ?? -1;
    if (size && spans[size - 4] === sourceIndex && spans[size - 3] === line && spans[size - 2] === column) {
      spans[size - 1] += text.length;
      return;
    }
    if (size === spans.length) {
      const larger = new Int32Array(size * 2);
      larger.set(spans);
      spans = larger;
    }
    spans[size++] = sourceIndex;
    spans[size++] = line;
    spans[size++] = column;
    spans[size++] = text.length;
  }

  function padding() {
    return (indents[depth] ??= ' '.repeat(depth * indentWidth));
  }

  function write(items: Chunks[], location: HsSourceNode) {
    for (let i = 0; i < items.length; i++) {
      let item = items[i];
      while (Array.isArray(item) && item.length === 1) item = item[0];
      if (Array.isArray(item)) {
        write(item, location);
      } else if (item === HsIndent) {
        depth++;
      } else if (item === HsOutdent) {
        depth = Math.max(depth - 1, 0);
      } else if (typeof item === 'string') {
        append(item, location);
      } else if (item instanceof LiteralList) {
        layout.write(item, () => offset, parts => write(parts, location), padding());
      } else if (item instanceof HsSourceNode) {
        if (item.instruction) {
          const expr = item.instruction;
          switch (expr.op) {
            case Op.ReadField:
            case Op.WriteField:
            case Op.WriteObservable:
            case Op.WriteLayout:
              write(expr.receiver, item);
              append(renderToken(expr.op, expr.optional ? '?' : ''), item);
              write(expr.property, item);
              append(expr.op === Op.ReadField ? '")' : '", ', item);
              break;
            case Op.Infix:
            case Op.BinaryCall:
            case Op.StrictComparison:
              if (expr.grouped) append('(', item);
              if (expr.op === Op.Infix) {
                write(expr.left, item);
                append(renderToken(expr.op, expr.operator), item);
                write(expr.right, item);
              } else {
                append(renderToken(expr.op, expr.operator), item);
                write(expr.left, item);
                append(', ', item);
                write(expr.right, item);
                append(')', item);
              }
              if (expr.grouped) append(')', item);
              break;
            case Op.Property:
              append(padding(), item);
              append(renderToken(expr.op, expr.key), item);
              write(expr.value, item);
              break;
            case Op.ReturnLine:
              append(padding(), item);
              append(renderToken(expr.op, ''), item);
              if (expr.value === undefined) append('invalid', item);
              else write(expr.value, item);
              append('\n', item);
              break;
            case Op.Member:
            case Op.OptionalMember:
              write(expr.receiver, item);
              append(renderToken(expr.op, ''), item);
              write(expr.property, item);
              break;
            case Op.Key:
            case Op.OptionalKey:
              write(expr.receiver, item);
              append(renderToken(expr.op, expr.key), item);
              break;
            case Op.Call:
            case Op.OptionalCall:
              write(expr.callee, item);
              append(renderToken(expr.op, ''), item);
              for (let a = 0; a < expr.args.length; a++) {
                if (!expr.args[a]) continue;
                write(expr.args[a], item);
                if (a + 1 < expr.args.length) append(', ', item);
              }
              append(')', item);
              break;
          }
        } else if (item.operation !== Op.Sequence) {
          append(renderToken(item.operation, item.operand), item);
        } else if (item.isIndentedNode) {
          item.chunks[0][0] = padding();
          write(item.chunks, item);
        } else {
          write(item.chunks, item);
        }
      } else if (item == null) {
        console.warn('Null chunk');
      } else {
        console.error('Unexpected chunk  ' + (item as any)?.tsNode?.getText?.());
      }
    }
  }

  write(chunks, root);
  let code = parts.join('');
  if (layout.needsWrap(code)) {
    depth = 0;
    size = 0;
    offset = 0;
    parts.length = 0;
    write(chunks, root);
    code = parts.join('');
  }
  return MappedSourceNode.fromPacked(code, sources, spans.slice(0, size));
}

export function emitStatement(node: Node, statement: ResolvedStatement) {
  if (node['transpiledCodeBefore']?.length) return indentNode(node, statementChunks(statement));
  const source = new HsSourceNode(node.loc.start.line, node.loc.start.column, node.loc.filename, undefined);
  source.instruction = statement;
  source.isIndentedNode = true;
  node['isIndentedNode'] = true;
  return source;
}

export function indentNode(node: Node, code: any): HsSourceNode {
  if (code?.['isIndentedNode'] !== undefined) {
    return createSourceNode(node, [code]);
  }

  const transpiledCodeBefore = node['transpiledCodeBefore'];
  if (transpiledCodeBefore?.length) {
    delete node['transpiledCodeBefore'];
    const indentedCodeNode = createSourceNode(node, ['\\INDENT\\', code]);
    indentedCodeNode.isIndentedNode = true;
    const sourceNode = createSourceNode(node, [...transpiledCodeBefore, indentedCodeNode]);
    node['transpiledCodeBefore'] = transpiledCodeBefore;
    node['isIndentedNode'] = true;
    return sourceNode;
  }

  const sourceNode = createSourceNode(node, ['\\INDENT\\', code]);
  node['isIndentedNode'] = true;
  sourceNode.isIndentedNode = true;
  return sourceNode;
}
