import { expect, it, vi } from 'vitest';
import { SourceMapConsumer, SourceNode } from 'source-map';
import { EmissionCache, type Fragment, type BundleMap } from '../../emission-cache.js';
import { HsFile, HsTestFile } from '../../HsFile.js';
import { HsSourceNode } from '../../babel/HsSourceNode.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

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
  file.ast = { program: { bs: { sourceNode: [first, '  ', second, '\n'] } } };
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
