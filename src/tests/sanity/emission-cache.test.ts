import { expect, it } from 'vitest';
import { SourceNode } from 'source-map';
import { EmissionCache, type Fragment, type BundleMap } from '../../emission-cache.js';
import { HsFile } from '../../HsFile.js';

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
