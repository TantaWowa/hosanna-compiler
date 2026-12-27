import { describe, it, expect } from 'vitest';
import { SourceMapConsumer } from 'source-map';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

describe('async/await: branches and classes', async () => {
  it('if/else with awaits in branches joins correctly; locals mutate across awaits', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function one() {
          return 1;
        }

        async function two() {
          return 2;
        }

        async function branchy(flag: boolean) {
          let msg = 'start';
          if (flag) {
            const a = await one();
            msg = msg + '-a' + a;
          } else {
            msg = msg + '-b';
          }
          const tail = await two();
          return msg + '-' + tail;
        }

        async function earlyReturn(hit: boolean) {
          if (hit) {
            return 'cached';
          }
          const v = await one();
          return 'fetched:' + v;
        }

        function _main() {
          const out = { t: '', f: '', hit: '', miss: '' };
          branchy(true).then((v) => { out.t = v; });
          branchy(false).then((v) => { out.f = v; });
          earlyReturn(true).then((v) => { out.hit = v; });
          earlyReturn(false).then((v) => { out.miss = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.t, 'start-a1-2', 'then-branch await joins'),
            ht_testResult(out.f, 'start-b-2', 'sync else-branch joins to same continuation'),
            ht_testResult(out.hit, 'cached', 'early return skips awaits'),
            ht_testResult(out.miss, 'fetched:1', 'fall-through awaits after early-return check'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('class methods with this access, assignment-form awaits, and inheritance with super', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class Fetcher {
          offset = 100;
          lastResult = -1;

          async fetchValue(v: number) {
            const raw = await (v * 2);
            return raw + this.offset;
          }

          async run(v: number) {
            this.lastResult = await this.fetchValue(v);
            let x = -1;
            x = await this.fetchValue(v + 1);
            await this.fetchValue(0);
            return this.lastResult + x;
          }
        }

        class SubFetcher extends Fetcher {
          async fetchValue(v: number) {
            const base = await super.fetchValue(v);
            return base + 1000;
          }
        }

        function _main() {
          const out = { base: -1, baseLast: -1, sub: -1 };
          const f = new Fetcher();
          f.run(5).then((v) => { out.base = v; });
          const s = new SubFetcher();
          s.fetchValue(5).then((v) => { out.sub = v; });
          ht_asyncDrain();
          out.baseLast = f.lastResult;
          ht_return([
            ht_testResult(out.base, 222, 'member-assign await + reassign await + bare await'),
            ht_testResult(out.baseLast, 110, 'this.field = await e writes the instance'),
            ht_testResult(out.sub, 1110, 'subclass override awaits super method without clobbering step fns'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('maps a required async method signature back to its method and parameter', async () => {
    const source = new HsTestFile('source/main.ts', `
      // hs:no-module
      import { HsPromise } from './promises';
      class Task { async loadValue(n: number) { return await n; } }
      function _main() {
        const output: number[] = [];
        new Task().loadValue(7).then(n => { output.push(n); });
        ht_asyncDrain();
        ht_return(output);
      }
    `);
    await transpileAndRunBrs([getPromisesCode(), source], [7], true, undefined, false, ASYNC_ON);

    const signature = 'instance.loadValue = function(n)';
    const lines = source.hsFile.transpiledCode.split('\n');
    const row = lines.findIndex(line => line.includes(signature));
    const original = source.contents.split('\n');
    const method = original.findIndex(line => line.includes('async loadValue'));
    expect(row).toBeGreaterThanOrEqual(0);
    await SourceMapConsumer.with(source.hsFile.sourceMap.toJSON(), null, map => {
      const start = lines[row].indexOf(signature);
      const location = (offset: number) => map.originalPositionFor({ line: row + 1, column: start + offset });
      const owner = { line: method + 1, column: original[method].indexOf('async') };
      expect(location(0)).toMatchObject(owner);
      expect(location(signature.length - 2)).toMatchObject({ line: method + 1, column: original[method].indexOf('n: number') });
      expect(location(signature.length - 1)).toMatchObject(owner);
    });
  });

  it('retains the private step and the borrowed receiver across an await', async () => {
    await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class Counter {
          value = 1;
          async read() { const n = await 3; this.value += n; return this.value; }
          async add(amount = 4) { const n = await amount; this.value += n; return this.value; }
        }
        function _main() {
          const owner = new Counter();
          const methods = owner as unknown as Record<string, unknown>;
          const read = methods["read"] as () => Promise<number>;
          const add = methods["add"] as (amount?: number) => Promise<number>;
          const target = { value: 9 };
          const output: number[] = [];
          read.call(target).then((n: number) => { output.push(n); });
          ht_asyncDrain();
          add.call(target).then((n: number) => { output.push(n); });
          ht_asyncDrain();
          owner.read().then((n) => { output.push(n); });
          ht_asyncDrain();
          ht_return([output, owner.value, target.value, Object.keys(target)]);
        }
      `),
    ], [[12, 16, 4], 4, 16, ['value']], true, undefined, false, ASYNC_ON);
  });

  it('captures both bound completion handlers before replacement and maps their method names', async () => {
    const source = new HsTestFile('source/main.ts', `
      // hs:no-module
      import { HsPromise } from './promises';

      class Resource {
        done = false;
        calls = 0;
        complete() { this.done = true; this.finish(); }
        finish() { this.calls++; }
      }
      function settle(reject: boolean) {
        const completion = new HsPromise<number>();
        const retained = new Resource();
        completion.then(retained.complete.bind(retained), retained.complete.bind(retained));
        const methods = retained as unknown as Record<string, unknown>;
        methods['complete'] = 37;
        if (reject) completion.reject('cancel');
        else completion.resolve(5);
        ht_asyncDrain();
        return [retained.done, retained.calls, methods['complete']];
      }
      function _main() {
        ht_return([settle(false), settle(true)]);
      }
    `);
    await transpileAndRunBrs([getPromisesCode(), source], [[true, 1, 37], [true, 1, 37]], true, undefined, false, ASYNC_ON);
    const lines = source.contents.split('\n');
    const row = lines.findIndex(line => line.includes('completion.then'));
    const expected = [...lines[row].matchAll(/complete\.bind/g)].map(match => ({ line: row + 1, column: match.index }));
    expect(expected).toHaveLength(2);
    await SourceMapConsumer.with(source.hsFile.sourceMap.toJSON(), null, map => {
      const actual = source.hsFile.transpiledCode.split('\n').flatMap((line, index) =>
        [...line.matchAll(/hs_closure_pool_acquire\(retained\["complete"\], retained, invalid, "complete", true, 9\)/g)].map(match =>
          map.originalPositionFor({ line: index + 1, column: match.index + match[0].indexOf('complete') })));
      expect(actual).toMatchObject(expected);
    });
  });

  it('closures inside async bodies snapshot hoisted locals at creation', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function withClosure(v: number) {
          const factor = v + 1;
          const nums = [1, 2, 3];
          const scaled = nums.map((n) => n * factor);
          const tail = await 10;
          const scaledAfterAwait = nums.map((n) => n * factor);
          return scaled[2] + scaledAfterAwait[0] + tail;
        }

        function _main() {
          const out = { value: -1 };
          withClosure(1).then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 18, 'closures read hoisted locals before and after awaits'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
