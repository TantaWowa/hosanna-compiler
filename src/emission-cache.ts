import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { RawSourceMap, SourceNode } from 'source-map';
import type { HsFile } from './HsFile.js';

type Block = [start: number, end: number];
type Span = [sourceIndex: number, line: number, column: number, length: number, name?: string];

export interface Fragment {
  sources: string[];
  code: Block;
  spans: Block;
}

export interface BundleMap {
  files: string[];
  map: Block;
}

function pack(value: unknown) {
  return deflateRawSync(JSON.stringify(value), { level: 1 });
}

function unpack<T>(bytes: Buffer): T {
  return JSON.parse(inflateRawSync(bytes).toString());
}

function bundleSources(file: HsFile, map: RawSourceMap) {
  const contents = new Map(file.subFiles.map(part => [part.srcPath, part.fileContents]));
  return map.sources.map(source => contents.get(source) ?? null);
}

export class EmissionCache {
  private previous: Buffer;
  private bundles = new Map<string, BundleMap>();
  private blocks: Buffer[] = [];
  private size = 0;
  private reusedMaps = new Map<HsFile, BundleMap>();

  read<T>(bytes: Buffer): T {
    const start = 4 + bytes.readUInt32LE(0);
    this.previous = bytes.subarray(start);
    return unpack<T>(bytes.subarray(4, start));
  }

  write(snapshot: unknown) {
    const header = pack(snapshot);
    const length = Buffer.alloc(4);
    length.writeUInt32LE(header.length);
    return Buffer.concat([length, header, ...this.blocks]);
  }

  private append(bytes: Buffer): Block {
    const start = this.size;
    this.size += bytes.length;
    this.blocks.push(bytes);
    return [start, this.size];
  }

  private copy(block: Block) {
    return this.append(this.previous.subarray(...block));
  }

  loadBundles(bundles: [string, BundleMap][]) {
    this.bundles = new Map(bundles);
  }

  restoreBundle(file: HsFile) {
    const cached = this.bundles.get(file.srcPath);
    if (!cached || cached.files.length !== file.subFiles.length ||
      !file.subFiles.every((part, i) => part.cachedSourceNode && cached.files[i] === part.srcPath)) return false;
    file.transpiledCode = file.subFiles.map(part => part.cachedSourceNode.toString()).join('');
    file.bundleMap = unpack<RawSourceMap>(this.previous.subarray(...cached.map));
    file.bundleMap.sourcesContent = bundleSources(file, file.bundleMap);
    this.reusedMaps.set(file, cached);
    return true;
  }

  saveBundles(files: HsFile[]): [string, BundleMap][] {
    const output: [string, BundleMap][] = [];
    for (const file of files) {
      if (!file.bundleMap?.sourcesContent) continue;
      const cached = this.reusedMaps.get(file);
      if (!cached && !bundleSources(file, file.bundleMap).every((text, i) => text === file.bundleMap.sourcesContent[i])) continue;
      const map = cached ? this.copy(cached.map) : this.append(pack({ ...file.bundleMap, sourcesContent: undefined }));
      output.push([file.srcPath, { files: file.subFiles.map(part => part.srcPath), map }]);
    }
    console.info(`Reused ${this.reusedMaps.size} bundle maps`);
    return output;
  }

  restore(fragment: Fragment) {
    return new CachedSourceNode(this.previous, fragment);
  }

  capture(node: SourceNode, previous?: Fragment): Fragment {
    if (previous) {
      return { sources: previous.sources, code: this.copy(previous.code), spans: this.copy(previous.spans) };
    }
    const sources: string[] = [];
    const spans: Span[] = [];
    let code = '';
    node.walk((text, { source, line, column, name }) => {
      let index = sources.indexOf(source);
      if (index < 0) index = sources.push(source) - 1;
      code += text;
      const last = spans[spans.length - 1];
      if (last && last[0] === index && last[1] === line && last[2] === column && last[4] === name) {
        last[3] += text.length;
      } else {
        spans.push([index, line, column, text.length, name]);
      }
    });
    return { sources, code: this.append(pack(code)), spans: this.append(pack(spans)) };
  }
}

class CachedSourceNode extends SourceNode {
  private code?: string;

  constructor(private bytes: Buffer, private fragment: Fragment) {
    super();
  }

  toString() {
    return this.code ??= unpack<string>(this.bytes.subarray(...this.fragment.code));
  }

  walk(visit: Parameters<SourceNode['walk']>[0]) {
    const code = this.toString();
    const { sources, spans } = this.fragment;
    let start = 0;
    for (const [index, line, column, length, name] of unpack<Span[]>(this.bytes.subarray(...spans))) {
      visit(code.slice(start, start + length), { source: sources[index], line, column, name });
      start += length;
    }
  }
}
