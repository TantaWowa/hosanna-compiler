import type { RawSourceMap, SourceNode } from 'source-map';
import type { HsFile } from '../HsFile.js';
import { MappedSourceNode } from '../lib/MappedSourceNode.js';

export function writeBundle(bundle: HsFile) {
  const result = writeMapped(
    bundle.subFiles.map(file => file.sourceNode),
    bundle.sourceNode
  );
  if (!result) return false;
  bundle.transpiledCode = result.code;
  bundle.bundleMap = result.map;
  return true;
}

export function writeIndividual(node: SourceNode, file: string) {
  return writeMapped([node], node, file);
}

const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function writeMapped(nodes: SourceNode[], root: SourceNode, fileName?: string) {
  const files: MappedSourceNode[] = [];
  let spanCount = 0;
  for (const node of nodes) {
    if (!(node instanceof MappedSourceNode)) return;
    files.push(node);
    spanCount += node.packedSpans ? node.packedSpans.length / 4 : node.spans.length;
  }

  const code = files.map(file => file.toString()).join('');
  const sources: string[] = [];
  const sourceIndices = new Map<string, number>();
  let bytes = Buffer.allocUnsafe(Math.max(64, spanCount * 6));
  let size = 0;
  let offset = 0;
  let lineStart = 0;
  let newline = code.indexOf('\n');
  let pendingLines = 0;
  let lastGenerated = 0;
  let lastFile = 0;
  let lastLine = 0;
  let lastColumn = 0;
  let mapped = false;

  function delta(n: number) {
    let value = n < 0 ? -n * 2 + 1 : n * 2;
    while (value >= 32) {
      bytes[size++] = base64.charCodeAt((value & 31) | 32);
      value >>>= 5;
    }
    bytes[size++] = base64.charCodeAt(value);
  }

  function segment(source: number, line: number, column: number) {
    if (size + pendingLines + 32 > bytes.length) {
      const larger = Buffer.allocUnsafe(Math.max(bytes.length * 2, size + pendingLines + 32));
      bytes.copy(larger, 0, 0, size);
      bytes = larger;
    }
    if (pendingLines) {
      bytes.fill(';', size, size + pendingLines);
      size += pendingLines;
      pendingLines = 0;
      lastGenerated = 0;
    } else if (size) {
      bytes[size++] = 44;
    }
    const generated = offset - lineStart;
    delta(generated - lastGenerated);
    lastGenerated = generated;
    mapped = source >= 0;
    if (mapped) {
      delta(source - lastFile);
      delta(line - lastLine);
      delta(column - lastColumn);
      lastFile = source;
      lastLine = line;
      lastColumn = column;
    }
  }

  for (const file of files) {
    const local: number[] = [];
    function append(key: number, line: number, column: number, length: number) {
      if (length <= 0 || length > 0x7fffffff) return false;
      const path = file.sources[key];
      let source = -1;
      if (path != null && line != null && column != null) {
        if (line < 1 || column < 0 || line > 0x7fffffff || column > 0x7fffffff) return false;
        source = local[key];
        if (source === undefined) {
          source = sourceIndices.get(path);
          if (source === undefined) {
            source = sources.push(path) - 1;
            sourceIndices.set(path, source);
          }
          local[key] = source;
        }
        line--;
        if (!mapped || lastFile !== source || lastLine !== line || lastColumn !== column) segment(source, line, column);
      } else if (mapped) {
        segment(-1, 0, 0);
      }
      const end = offset + length;
      while (newline >= 0 && newline < end) {
        offset = lineStart = newline + 1;
        pendingLines++;
        if (offset === end) mapped = false;
        else if (mapped) segment(source, line, column);
        newline = code.indexOf('\n', offset);
      }
      offset = end;
      return true;
    }

    const packed = file.packedSpans;
    if (packed) {
      for (let i = 0; i < packed.length; i += 4) {
        if (!append(packed[i], packed[i + 1] || null, packed[i + 2] < 0 ? null : packed[i + 2], packed[i + 3])) return;
      }
    } else {
      for (const span of file.spans) {
        if (span[4] != null || !append(span[0], span[1], span[2], span[3])) return;
      }
    }
  }
  if (offset !== code.length) return;

  const contents = new Map<string, string>();
  root.walkSourceContents((path, text) => contents.set(path, text));
  const mappings = bytes.toString('ascii', 0, size);
  const map = { version: 3, sources, names: [], mappings } as RawSourceMap;
  if (fileName != null) map.file = fileName;
  if (contents.size) map.sourcesContent = sources.map(source => contents.get(source) ?? null);
  return { code, map };
}
