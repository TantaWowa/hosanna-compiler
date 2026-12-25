import { expect, it, vi } from 'vitest';
import ts from 'typescript';
import { lowerFile } from '../../ir/index.js';
import { SourceMapConsumer, SourceNode } from 'source-map';
import { EmissionCache, type Fragment, type BundleMap } from '../../emission-cache.js';
import { HsFile, HsTestFile } from '../../HsFile.js';
import { HsSourceNode } from '../../emitter/HsSourceNode.js';
import { PrivateMapIteration } from '../../emitter/PrivateMapIteration.js';
import { MappedSourceNode } from '../../lib/MappedSourceNode.js';
import { decodeSpans, encodeSpans } from '../../lib/span-cache.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

it('sanity: round trips source switches, backward line deltas and large source map coordinates', () => {
  const max = 0x7fffffff;
  const spans = Int32Array.from([
    0, 1, 0, 1,
    0, 1, 127, 128,
    132, 24576, 8192, 2,
    0, 0, -1, 7,
    max, max, max, max,
    0, 0, -1, 1,
  ]);
  expect(decodeSpans(encodeSpans(new Int32Array()))).toEqual(new Int32Array());
  const data = encodeSpans(spans);
  expect(decodeSpans(Buffer.concat([Buffer.alloc(3), data]).subarray(3))).toEqual(spans);
  expect(decodeSpans(encodeSpans(spans.subarray(16, 20)))).toEqual(spans.subarray(16, 20));
  expect(() => decodeSpans(data.subarray(0, -1))).toThrow();
  expect(() => decodeSpans(Buffer.from([4, 0, 0, 0, 128, 128, 128, 128, 16, 1, 1]))).toThrow();
  expect(() => decodeSpans(Buffer.from([255, 255, 255, 255]))).toThrow();
});

async function collectMapOwners(text: string) {
  const file = new HsTestFile('source/owners.ts', text);
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles([file], false);
    const program = builder.program.tsProgram.tsProgram;
    const source = program.getSourceFile('source/owners.ts');
    const checker = program.getTypeChecker();
    const maps = new PrivateMapIteration();
    maps.startFile(undefined, program);
    function visit(node: ts.Node) {
      maps.observe(node, checker);
      ts.forEachChild(node, visit);
    }
    visit(source);
    return maps.finishFile();
  } finally {
    builder.program?.cleanup();
  }
}

it('sanity: caches map owners in source order across nested call arguments', async () => {
  const owners = await collectMapOwners(`
    class First {}
    class Second {}
    function take(first: object, second?: object): object { return first; }
    export function use(a: First, b: Second) { return take(take(a), b); }
  `);
  expect(owners).toEqual([['source/owners.ts', 0], ['source/owners.ts', 1]]);
});

it('sanity: tracks class arguments and only records interface arguments that escape to dynamic contexts', async () => {
  const owners = await collectMapOwners(`
    interface Internal { value: number }
    interface External { value: number }
    class Owner { value = 1; }
    function send(input: Internal, item: Owner, label: string, external: unknown) {}
    export function use(a: Internal, b: External, owner: Owner, label: string) { send(a, owner, label, b); }
  `);
  expect(owners).toEqual([['source/owners.ts', 2], ['source/owners.ts', 1]]);
});

it('sanity: builds a bundled module map only on demand and preserves UTF-16 offsets across CRLF lines', async () => {
  const builder = new ProgramBuilder();
  const line = '  const icon = "🍎"; return icon + 42;';
  const file = new HsTestFile('source/icon.ts', ['export function title() {', line, '}'].join('\r\n'));
  const maps = vi.spyOn(SourceNode.prototype, 'toStringWithSourceMap');
  try {
    await builder.runTestFiles([file], false, {
      sourceGenerationOptions: { sourceMode: 'bundle' },
      transpileOptions: { generateIndividualSourceWhenBundling: true },
    });
    const part = file.hsFile;
    const calls = () => maps.mock.contexts.filter(node => node === part.sourceNode).length;
    const lines = part.transpiledCode.split('\n');
    const row = lines.findIndex(text => text.includes('42'));
    expect(row).toBeGreaterThan(-1);
    expect(calls()).toBe(0);
    const map = part.sourceMap;
    expect(part.sourceMap).toBe(map);
    expect(calls()).toBe(1);
    await SourceMapConsumer.with(map.toJSON(), null, consumer => {
      const location = consumer.originalPositionFor({ line: row + 1, column: lines[row].indexOf('42') });
      expect(location).toMatchObject({ line: 2, column: line.indexOf('42') });
    });
  } finally {
    maps.mockRestore();
    builder.program?.cleanup();
  }
});

it('sanity: preserves individual and bundled map lookups after restoring code with multibyte characters', () => {
  const file = new HsFile('view.ts', 'export const icon = "🍎";');
  const node = new SourceNode();
  node.add(new SourceNode(1, 13, file.srcPath, 'icon', 'icon'));
  node.add(' = ');
  node.add(new SourceNode(1, 20, file.srcPath, '"🍎"'));
  node.add(new SourceNode(2, 0, 'other.ts', '\nprint icon\n'));
  file.sourceNode = node;
  const original = new HsFile('source.brs');
  original.addSubFile(file);
  original.bundleMap = original.sourceNode.toStringWithSourceMap().map.toJSON();

  const writer = new EmissionCache();
  const bytes = writer.write({ fragment: writer.capture(node), bundles: writer.saveBundles([original]) });
  const reader = new EmissionCache();
  const snapshot = reader.read<{ fragment: Fragment; bundles: [string, BundleMap][] }>(bytes);
  reader.loadBundles(snapshot.bundles);

  const part = new HsFile(file.srcPath, file.fileContents);
  part.resolvedSourcePath = file.srcPath;
  part.cachedSourceNode = reader.restore(snapshot.fragment);
  part.transpile({}, true);
  const bundle = new HsFile(original.srcPath);
  bundle.addSubFile(part);
  expect(reader.restoreBundle(bundle)).toBe(true);
  expect(bundle.transpiledCode).toBe(node.toString());
  expect(bundle.bundleMap).toEqual(original.bundleMap);
  expect(part.getSourceMap().toJSON()).toEqual(original.bundleMap);
  expect(part.sourceMap.toJSON()).toEqual(node.toStringWithSourceMap({ file: file.srcPath }).map.toJSON());
});

it('sanity: maps large generated statements across source boundaries without spreading their chunks', () => {
  const file = new HsFile('main.ts', 'export const value = 1;');
  file.resolvedSourcePath = file.srcPath;
  const text = new Array<string>(150000).fill('x');
  const first = new HsSourceNode(2, 4, 'main.ts', [text, '\r\n', '👋', '', '\n']);
  const second = new HsSourceNode(7, 8, 'base.ts', ['return ', '9', '\n']);
  file.ast = lowerFile(ts.createSourceFile(file.srcPath, file.fileContents, ts.ScriptTarget.Latest, true));
  file.ast.program['bs'] = [first, '  ', second, '\n'];
  const original = new SourceNode(null, null, file.srcPath, [
    new SourceNode(2, 4, 'main.ts', [text.join(''), '\r\n', '👋', '', '\n']),
    '  ', new SourceNode(7, 8, 'base.ts', 'return 9\n'), '\n'
  ]).toStringWithSourceMap({ file: file.srcPath });
  file.transpile({}, true);
  expect(file.transpiledCode).toBe(original.code);
  expect(file.sourceMap.toJSON()).toEqual(original.map.toJSON());
  const writer = new EmissionCache();
  const bytes = writer.write(writer.capture(file.sourceNode));
  const reader = new EmissionCache();
  const restored = reader.restore(reader.read<Fragment>(bytes));
  const result = restored.toStringWithSourceMap({ file: file.srcPath });
  expect(result.code).toBe(original.code);
  expect(result.map.toJSON()).toEqual(original.map.toJSON());
});

it('sanity: preserves packed spans through a cache copy and a JavaScript map read', () => {
  const words = Int32Array.from([88, 0, 3, 4, 2, 1, 0, -1, 1, 2, 6, 2, 4, 99]);
  const node = MappedSourceNode.fromPacked('🎬\nhi\r\n', ['a.ts', null, 'b.ts'], words.subarray(1, 13));
  const reference = new SourceNode(null, null, null, [
    new SourceNode(3, 4, 'a.ts', '🎬'),
    '\n',
    new SourceNode(6, 2, 'b.ts', 'hi\r\n'),
  ]).toStringWithSourceMap();
  const original = new EmissionCache();
  const snapshot = original.write(original.capture(node));
  const next = new EmissionCache();
  const previous = next.read<Fragment>(snapshot);
  const copy = next.write(next.capture(node, previous));
  const reader = new EmissionCache();
  const fragment = reader.read<Fragment>(copy);
  expect(fragment.packed).toBe(true);
  expect(node.packedSpans).toBeDefined();
  for (const source of [node, reader.restore(fragment)]) {
    const actual = source.toStringWithSourceMap();
    expect(actual.code).toBe(reference.code);
    expect(actual.map.toJSON()).toEqual(reference.map.toJSON());
  }
  expect(node.spans[1]).toEqual([1, null, null, 1, null]);
  expect(node.packedSpans).toBeUndefined();
});
