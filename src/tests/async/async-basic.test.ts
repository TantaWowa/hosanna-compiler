import { describe, it, expect } from 'vitest';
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

describe('async/await: basics', async () => {
  it('awaiting or returning a data object with a non-function "then" key resolves with the object', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function awaitData() {
          const data: any = { then: 'noon', tag: 'ok' };
          const r = await data;
          // hs:disable-next-line HS-1163
          return r.tag;
        }

        async function returnData() {
          const data: any = { then: 1, tag: 'ret' };
          return data;
        }

        function _main() {
          const out = { awaited: '', returned: '' };
          awaitData().then((v) => { out.awaited = v; });
          // hs:disable-next-line HS-1163
          returnData().then((v) => { out.returned = v.tag; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.awaited, 'ok', 'awaiting {then: string} resolves with the object'),
            ht_testResult(out.returned, 'ret', 'returning {then: number} settles with the object'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    const items = suite.result.returnValue as any[];
    expect(Array.isArray(items)).toBe(true);
    for (const item of items) {
      expect(item.v, item.d).toEqual(item.e);
    }
  });

  it('sequential awaits over async functions, real promises and plain values', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function addOne(v: number) {
          return v + 1;
        }

        async function doubleIt(v: number) {
          const p = new HsPromise<number>((resolve) => resolve(v * 2));
          const r = await p;
          return r;
        }

        async function compute(start: number) {
          const a = await addOne(start);
          const b = await doubleIt(a);
          const c = await 5;
          return a + b + c;
        }

        function _main() {
          const out = { value: -1, direct: -1 };
          compute(1).then((v) => {
            out.value = v;
          });
          addOne(10).then((v) => {
            out.direct = v;
          });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 11, 'sequential awaits compute 2+4+5'),
            ht_testResult(out.direct, 11, 'async function with no awaits still returns a promise'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    const items = suite.result.returnValue as any[];
    expect(Array.isArray(items)).toBe(true);
    for (const item of items) {
      expect(item.v, item.d).toEqual(item.e);
    }
  });
});
