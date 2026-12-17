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
    expect(code).toContain('five = hs_create_record([');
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
