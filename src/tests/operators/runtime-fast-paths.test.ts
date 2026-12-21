import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('runtime fast paths for generated BrightScript', () => {
  it('keeps record key case, left-to-right evaluation and missing values across the size cutoff', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function observeValue(log: number[], v: number) {
  log.push(v);
  return v;
}
function _main() {
  const log: number[] = [];
  const one: Record<string, number> = { count: observeValue(log, 1) };
  one["Count"] = 2;
  const two: Record<string, number> = { a: observeValue(log, 2), A: observeValue(log, 3) };
  const three: Record<string, number> = { a: 1, b: 2, c: observeValue(log, 4) };
  const four: Record<string, number | undefined> = {
    "": 5, k: observeValue(log, 5), K: observeValue(log, 6), SetModeCaseSensitive: undefined
  };
  const five: Record<string, number> = { x: 1, X: 2, y: 3, z: 4, w: observeValue(log, 7) };
  ht_return([
    ht_testResult(log, [1, 2, 3, 4, 5, 6, 7], 'evaluation order'),
    ht_testResult([one["count"], one["Count"], two["a"], two["A"], three["c"]], [1, 2, 2, 3, 4], 'small'),
    ht_testResult([four[""], four["k"], four["K"], Object.keys(four).length], [5, 5, 6, 4], 'four'),
    ht_testResult([five["x"], five["X"], five["w"]], [1, 2, 7], 'large')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code.match(/hs_create_small_record\(/g)).toHaveLength(4);
    expect(code).toContain('five = hs_create_medium_record(');
  });

  it('preserves case, unusual keys and evaluation order for medium and large records', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function observe(log: number[], value: number) {
  log.push(value);
  return value;
}
function _main() {
  const log: number[] = [];
  const named = 7;
  const six: Record<string, number | undefined> = {
    x: observe(log, 1), X: observe(log, 2), count: 3, SetModeCaseSensitive: 4, named, "": undefined
  };
  const eight: Record<string, number | undefined> = {
    a: observe(log, 3), A: 4, b: 5, c: 6, d: 7, 12: 8, "": 9, "a-b": observe(log, 4)
  };
  const nine: Record<string, number | undefined> = {
    "": observe(log, 5), k: 2, K: 3, 42: 4, named, "a-b": 6, append: 7, z: undefined, Z: observe(log, 6)
  };
  ht_return([
    ht_testResult(log, [1, 2, 3, 4, 5, 6], 'evaluation order'),
    ht_testResult([six.x, six.X, six.count, six.SetModeCaseSensitive, six.named], [1, 2, 3, 4, 7], 'six'),
    ht_testResult(Object.keys(six).length, 6, 'all six keys'),
    ht_testResult(six[""] === undefined, true, 'empty key with undefined value'),
    ht_testResult([eight.a, eight.A, eight["12"], eight[""], eight["a-b"]], [3, 4, 8, 9, 4], 'eight'),
    ht_testResult([nine[""], nine.k, nine.K, nine["42"], nine.named, nine["a-b"], nine.append, nine.Z],
      [5, 2, 3, 4, 7, 6, 7, 6], 'nine'),
    ht_testResult(Object.keys(nine).length === 9 && nine.z === undefined, true, 'large undefined slot')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code).toContain('six = hs_create_medium_record(');
    expect(code).toContain('eight = hs_create_medium_record(');
    expect(code).toContain('nine = hs_create_static_record([');
  });

  it('keeps computed keys on the converting paths and applies overwrites in source order', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
enum Key { Numeric = 42 }
function key(log: number[]) {
  log.push(2);
  return "x";
}
function value(log: number[], n: number) {
  log.push(n);
  return n;
}
function _main() {
  const log: number[] = [];
  const dynamicRow: Record<string, number> = {
    x: value(log, 1), X: 9, a: 7, b: 6, c: 5, [key(log)]: value(log, 3), d: value(log, 4)
  };
  const enumRow: Record<string, number> = { x: 1, X: 2, a: 3, b: 4, [Key.Numeric]: 5 };
  ht_return([
    ht_testResult(log, [1, 2, 3, 4], 'key and value order'),
    ht_testResult([dynamicRow.x, dynamicRow.X, dynamicRow.d, Object.keys(dynamicRow).length], [3, 9, 4, 6], 'overwrite'),
    ht_testResult([enumRow.x, enumRow.X, enumRow["42"]], [1, 2, 5], 'enum key')
  ]);
}`),
    ]);
    const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
    expect(code).toContain('dynamicRow = hs_object_from_entries([');
    expect(code).toContain('enumRow = hs_create_record([');
  });

  it('preserves shallow copies, empty spreads, order and undefined slots', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const nested = [1];
  const a = [nested, undefined];
  const empty: number[][] = [];
  const b = [...empty, ...a, ...empty, ...a];
  b[0][0] = 7;
  b.push([8]);
  ht_return([
    ht_testResult([a.length, b.length, nested[0], b[2][0]], [2, 5, 7, 7], 'shallow copy'),
    ht_testResult(b[1] === undefined && b[3] === undefined, true, 'slots')
  ]);
}`),
    ]);
  });

  it('checks unlike types as well as matching types for two union operands', async () => {
    const values = [0, 1, false, true, '0', '1', 'false', '', undefined];
    const expected = values.flatMap(a => values.flatMap(b => [a === b, a !== b]));
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
type Scalar = number | boolean | string | undefined;
function pair(a: Scalar, b: Scalar, out: boolean[]) {
  out.push(a === b);
  out.push(a !== b);
}
function _main() {
  const values: Scalar[] = [0, 1, false, true, '0', '1', 'false', '', undefined];
  const out: boolean[] = [];
  for (let i = 0; i < values.length; i++) {
    for (let j = 0; j < values.length; j++) {
      pair(values[i], values[j], out);
    }
  }
  ht_return([ht_testResult(out, ${JSON.stringify(expected)}, 'union pair matrix')]);
}`),
    ]);
  });
});
