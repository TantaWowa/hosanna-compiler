import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('object spread with named overrides', () => {
  it('sanity: copies before evaluating overrides and preserves case, identity and missing values', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function readSource(source: { count: number }, log: number[]) {
  log.push(1);
  return source;
}
function updateSource(source: { count: number }, log: number[], value: number) {
  log.push(value);
  source.count = value;
  return value;
}
function _main() {
  const log: number[] = [];
  const source = { count: 1 };
  const snapshot = {
    ...readSource(source, log),
    first: updateSource(source, log, 2),
    second: updateSource(source, log, 3)
  };
  const original = { append: 1, nested: [2], KeepCase: 3 };
  const MixedCase = 4;
  const copy = { ...original, append: 5, MixedCase };
  copy.nested[0] = 6;
  const next = { ...copy, "KeepCase": undefined };
  ht_return([
    ht_testResult(log, [1, 2, 3], 'evaluate once, in order'),
    ht_testResult([snapshot.count, snapshot.first, snapshot.second, source.count], [1, 2, 3, 3], 'copy before mutation'),
    ht_testResult([original.append, copy.append, original.nested[0], copy.KeepCase], [1, 5, 6, 3], 'shallow copy'),
    ht_testResult(Object.keys(next).sort(), ['KeepCase', 'MixedCase', 'append', 'nested'], 'preserve spelling and undefined field'),
    ht_testResult([next.KeepCase === undefined, next.MixedCase], [true, 4], 'override with undefined')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code.match(/hs_override_object\(/g)).toHaveLength(3);
    expect(code).not.toContain('hs_ordered_spread_object(');
  });

  it('copies two typed sources in order even when append is shadowed', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function getPatch(source: { x: number }) {
  source.x = 9;
  return { y: 4, append: 5 };
}
function combine(source: { x: number }, patch?: { y?: number }) {
  return { ...source, ...patch, z: 7 };
}
function _main() {
  const source = { x: 1, y: 2, append: 3 };
  const copy = { ...source, ...getPatch(source), append: 6 };
  ht_return([
    ht_testResult([copy.x, copy.y, copy.append], [1, 4, 6], 'copy, merge, override'),
    ht_testResult([source.x, source.y, source.append], [9, 2, 3], 'only explicit mutation'),
    ht_testResult(combine({ x: 8 }), { x: 8, z: 7 }, 'missing second input')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code.match(/hs_override_object\(hs_shallow_merge\(hs_copy_spread_object\(/g)).toHaveLength(2);
  });

  it('applies the same contextual conversions as ordinary named, quoted and shorthand properties', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
interface Flags { active: boolean }
function _main() {
  const source = { active: false };
  const active: any = 2;
  const named: Flags = { ...source, active: active };
  const quoted: Flags = { ...source, "active": active };
  const shorthand: Flags = { ...source, active };
  const plainNamed: Flags = { active: active };
  const plainQuoted: Flags = { "active": active };
  const plainShorthand: Flags = { active };
  ht_return([
    ht_testResult(named, plainNamed, 'named'),
    ht_testResult(quoted, plainQuoted, 'quoted'),
    ht_testResult(shorthand, plainShorthand, 'shorthand')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code.match(/hs_override_object\(/g)).toHaveLength(3);
  });

  it('handles missing and unexpected typed sources and keeps ordered spreads for uncertain shapes', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function extend(input?: { x?: number }) {
  return { ...input, extra: 9 };
}
function _main() {
  const source = { append: 1, x: 2 };
  const patch = { x: 3 };
  const many = { ...source, x: 4, ...patch, append: 5 };
  const key = "x";
  const computed = { ...source, [key]: 6 };
  const collision = { ...source, X: 7 };
  const dynamic: any = "ab";
  // hs:disable-next-line HS-1163
  const text = { ...dynamic, last: 8 };
  const array = [1, 2];
  const indexed = { ...array, extra: 3 };
  ht_return([
    ht_testResult(extend(), { extra: 9 }, 'missing'),
    ht_testResult(extend(dynamic), { "0": "a", "1": "b", extra: 9 }, 'runtime fallback'),
    ht_testResult([many.x, many.append, source.x, source.append, patch.x], [3, 5, 2, 1, 3], 'last write wins'),
    ht_testResult([computed.x, collision.x, collision.X], [6, 2, 7], 'computed and case-sensitive'),
    ht_testResult(text, { "0": "a", "1": "b", last: 8 }, 'dynamic'),
    ht_testResult(indexed, { "0": 1, "1": 2, extra: 3 }, 'array')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code.match(/hs_override_object\(/g)).toHaveLength(1);
    expect(code.match(/hs_ordered_spread_object\(/g)).toHaveLength(5);
  });
});
