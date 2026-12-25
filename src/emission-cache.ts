import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { RawSourceMap, SourceNode } from 'source-map';
import { MappedSourceNode, type Span, walkSpans } from './lib/MappedSourceNode.js';
import { decodeSpans, encodeSpans } from './lib/span-cache.js';
import type { HsFile } from './HsFile.js';

type Block = [start: number, end: number];

export interface Fragment {
  sources: string[];
  code: Block;
  spans: Block;
  packed?: boolean;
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
      return { ...previous, code: this.copy(previous.code), spans: this.copy(previous.spans) };
    }
    const mapped = node instanceof MappedSourceNode ? node : MappedSourceNode.from(node);
    const code = this.append(pack(mapped.toString()));
    const packed = mapped.packedSpans;
    if (packed) {
      return { sources: mapped.sources, code, spans: this.append(encodeSpans(packed)), packed: true };
    }
    return { sources: mapped.sources, code, spans: this.append(pack(mapped.spans)) };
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
    const { sources, spans } = this.fragment;
    const input = this.bytes.subarray(...spans);
    const positions = this.fragment.packed ? decodeSpans(input) : unpack<Span[]>(input);
    walkSpans(this.toString(), sources, positions, visit);
  }
}
