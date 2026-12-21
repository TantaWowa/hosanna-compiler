import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

async function run(source: string) {
  const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', '// hs:no-module\n' + source)]);
  return result.files.find(file => file.path === 'source/main.brs')?.contents ?? '';
}

describe('typed array spreads', () => {
  it('sanity: copies each source before evaluating the next element and preserves shallow identity', async () => {
    const code = await run(`
function appendAndReturn(values: number[], n: number): number[] {
  values.push(n);
  return values;
}
function _main() {
  const source = [1];
  const built = [0, ...source, appendAndReturn(source, 2)[1], ...appendAndReturn(source, 3), ...source, 4, 5];
  built[1] = 99;
  const child = { id: 1 };
  const nested = [child];
  const copy = [...nested];
  copy[0].id = 7;
  copy.push({ id: 8 });
  const suffix = ['a', 'b'] as const;
  const marked = ['§H1', ...suffix, '§H1', ...suffix];
  ht_return([
    ht_testResult(built, [0, 99, 2, 1, 2, 3, 1, 2, 3, 4, 5], 'copy in source order'),
    ht_testResult(source, [1, 2, 3], 'source unaffected by writes to result'),
    ht_testResult([child.id, nested.length, copy.length], [7, 1, 2], 'shallow identity'),
    ht_testResult(marked, ['§H1', 'a', 'b', '§H1', 'a', 'b'], 'marker as ordinary data')
  ]);
}`);
    expect(code).toContain('copy = hs_copy_array(nested)');
    expect(code).not.toContain('hs_spread_array(');
  });

  it('sanity: keeps sparse slots in spread sources and between spreads', async () => {
    await run(`
function _main() {
  const sparse: (number | undefined)[] = [];
  sparse[2] = 3;
  const holes = [, ...sparse, , ...[4, , 6], ,];
  const copy = [...sparse];
  const flags: boolean[] = [true, , false];
  const flagsCopy = [...flags];
  const mixed = [, ...'é', ...sparse, ,];
  ht_return([
    ht_testResult(copy, [undefined, undefined, 3], 'first spread'),
    ht_testResult(flagsCopy.length === 3 && flagsCopy[0] && flagsCopy[1] === undefined && !flagsCopy[2], true, 'boolean array holes'),
    ht_testResult(mixed, [undefined, 'é', undefined, undefined, 3, undefined], 'generic spread holes'),
    ht_testResult(holes.length, 9, 'leading, middle and trailing holes'),
    ht_testResult([holes[3], holes[5], holes[7]], [3, 4, 6], 'positions'),
    ht_testResult([holes[0], holes[1], holes[2], holes[4], holes[6], holes[8]],
      [undefined, undefined, undefined, undefined, undefined, undefined], 'holes')
  ]);
}`);
  });

  it('sanity: takes a fresh snapshot before iteration and before a later inline callback mutates its source', async () => {
    const code = await run(`
function _main() {
  const items = [1, 2, 3];
  const visited: number[] = [];
  [...items].forEach(item => {
    visited.push(item);
    items.shift();
  });
  const calls: number[] = [];
  const callbacks: (() => void)[] = [];
  callbacks.push(() => { callbacks.shift(); calls.push(1); });
  callbacks.push(() => { calls.push(2); });
  for (const callback of [...callbacks]) callback();
  const values = [1, 2];
  const copy = [...values, ...values.map(item => {
    values.push(9);
    return item + 3;
  })];
  ht_return([
    ht_testResult(visited, [1, 2, 3], 'iterate snapshot'),
    ht_testResult(calls, [1, 2], 'detach does not skip a callback'),
    ht_testResult(callbacks.length, 1, 'detached from original'),
    ht_testResult(items.length, 0, 'mutate original'),
    ht_testResult(copy, [1, 2, 4, 5], 'map follows first spread'),
    ht_testResult(values, [1, 2, 9, 9], 'callback runs once per original item')
  ]);
}`);
    expect(code).toContain('hs_append_array(hs_copy_array(values), hs_array_map(values,');
    expect(code).toContain('hs_closure_call(');
  });

  it('sanity: uses a flat call for many interleaved spreads without delaying the copies', async () => {
    const pairs = Array.from({ length: 40 }, (_, i) => `...source, change(source, ${i + 1})`);
    const expected = pairs.flatMap((_, i) => [i, i + 1]);
    const code = await run(`
function change(values: number[], next: number) {
  values[0] = next;
  return next;
}
function _main() {
  const source = [0];
  const wide = [${pairs.join(', ')}];
  ht_return([ht_testResult(wide, ${JSON.stringify(expected)}, 'wide spreads')]);
}`);
    expect(code).toContain('wide = hs_spread_array(["§H1", hs_copy_array(source)');
    expect(code).not.toContain('hs_append_array(');
  });

  it('sanity: keeps generic iteration for strings, Sets, unions and any, including unexpected runtime values', async () => {
    const code = await run(`
// hs:disable-next-line HS-1163
function dynamicCopy(input: any) { return [...input]; }
function mixedCopy(input: string[] | string) { return [...input, ...new Set(['x', 'x', 'y'])]; }
function typedCopy(input: readonly string[]) { return [...input]; }
function typedAppend(input: string[]) { return ['start', ...input, 'end']; }
function _main() {
  const raw: any = new Set(['a', 'b', 'a']);
  ht_return([
    ht_testResult(dynamicCopy('é😀'), ['é', '😀'], 'dynamic Unicode'),
    ht_testResult(mixedCopy('€'), ['€', 'x', 'y'], 'string and Set'),
    ht_testResult(mixedCopy(['z']), ['z', 'x', 'y'], 'array and Set'),
    ht_testResult(typedCopy(raw), ['a', 'b'], 'unexpected Set'),
    ht_testResult(typedAppend(raw), ['start', 'a', 'b', 'end'], 'unexpected Set append'),
    ht_testResult(typedCopy('a😀' as any), ['a', '😀'], 'unexpected string')
  ]);
}`);
    expect(code).toContain('return hs_spread_array(["§H1", input])');
    expect(code).toContain('return hs_spread_array(["§H1", input, "§H1", hs_Set(');
    expect(code).toContain('return hs_copy_array(input)');
  });
});
