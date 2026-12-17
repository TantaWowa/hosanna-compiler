import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

// Spreading into a FIXED-ARITY call previously bundled everything into a single
// hs_spread_array argument, silently mis-calling the function. JS semantics
// fill parameters positionally, so when the callee's arity is statically known
// the spread is unbundled into indexed reads; unsupported shapes now get
// HS-1157 instead of bad emission.
describe('spread into fixed-arity calls', async () => {
  it.each([false, true])('preserves variadic Array.splice semantics with async=%s', async (enableAsyncAwait) => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const values = [1, 4];
          const items = [2, 3];
          const removed = values.splice(1, 0, ...items);
          ht_return([
            ht_testResult(values, [1, 2, 3, 4], 'spread items are flattened into splice inserts'),
            ht_testResult(removed, [], 'zero-delete splice returns no removed items'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait } });
    expectAllPass(suite);
  });

  it.each([false, true])('splices empty and populated row spreads with async=%s', async (enableAsyncAwait) => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Row { id: string; }
        function apply(rows: Row[], continueRows: Row[], previousIndex: number): Row[] {
          rows.splice(previousIndex < 0 ? rows.length : previousIndex, 0, ...continueRows);
          return rows;
        }
        function _main() {
          ht_return([
            ht_testResult(apply([{ id: 'featured' }], [], -1), [{ id: 'featured' }], 'empty spread inserts no row'),
            ht_testResult(apply([{ id: 'featured' }], [{ id: 'continue' }], -1), [{ id: 'featured' }, { id: 'continue' }], 'append row object'),
            ht_testResult(apply([{ id: 'featured' }], [{ id: 'continue' }], 0), [{ id: 'continue' }, { id: 'featured' }], 'insert row at previous index'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait } });
    expectAllPass(suite);
  });

  it.each([false, true])('preserves mixed splice items and evaluates a spread once with async=%s', async (enableAsyncAwait) => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function makeItems(state: { calls: number }): number[] {
          state.calls++;
          return [2, 3];
        }
        function _main() {
          const state = { calls: 0 };
          const values: (number | number[])[] = [1, 4];
          const empty: number[] = [];
          const removed = values.splice(1, 1, 99, ...makeItems(state), [7, 8], ...empty, 100);
          ht_return([
            ht_testResult(values, [1, 99, 2, 3, [7, 8], 100], 'mixed rest items preserve order and nested array'),
            ht_testResult(removed, [4], 'removed items returned'),
            ht_testResult(state.calls, 1, 'spread source evaluated once'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait } });
    expectAllPass(suite);
  });

  it('unbundles a trailing spread of a tuple variable by callee arity', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function sum3(a: number, b: number, c: number) {
          return a + b + c;
        }
        function _main() {
          const args: [number, number, number] = [1, 2, 3];
          const total = sum3(...args);
          const mixedPair: [number, number] = [20, 30];
          const mixed = sum3(10, ...mixedPair);
          ht_return([
            ht_testResult(total, 6, 'plain spread of tuple variable'),
            ht_testResult(mixed, 60, 'fixed arg followed by spread'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('unbundles array-literal spreads and pads missing optionals with invalid', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function sum2(a: number, b: number) {
          return a + b;
        }
        function greet(name: string, punct?: string) {
          if (punct === undefined) {
            return name + '.';
          }
          return name + punct;
        }
        function _main() {
          ht_return([
            ht_testResult(sum2(...[4, 5] as [number, number]), 9, 'tuple-cast literal spread unbundles'),
            ht_testResult(greet(...['hi'] as [string]), 'hi.', 'missing optional pads to invalid/undefined'),
            ht_testResult(greet(...['hi', '!'] as [string, string]), 'hi!', 'optional filled from spread'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('unbundles spreads into method calls', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class Calc {
          base = 100;
          add(a: number, b: number) {
            return this.base + a + b;
          }
        }
        function _main() {
          const pair: [number, number] = [7, 8];
          const c = new Calc();
          ht_return([
            ht_testResult(c.add(...pair), 115, 'method-call spread unbundles'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('rejects a call-expression spread source with HS-1157', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function sum3(a: number, b: number, c: number) {
          return a + b + c;
        }
        function make(): [number, number, number] {
          return [1, 2, 3];
        }
        function _main() {
          const total = sum3(...make());
          ht_return([ht_testResult(total, 6)]);
        }
      `),
    ], /.*SpreadCallArgumentNotSupported.*/, false, ASYNC_ON);
  });

  it('rejects a fixed argument AFTER the spread with HS-1157', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function sum3(a: number, b: number, c: number) {
          return a + b + c;
        }
        function _main() {
          const pair: [number, number] = [1, 2];
          const total = sum3(...pair, 3);
          ht_return([ht_testResult(total, 6)]);
        }
      `),
    ], /.*SpreadCallArgumentNotSupported.*/, false, ASYNC_ON);
  });
});
