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

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

// Tier-1 hardening: each test guards a plausible silent miscompile through an
// emission path that composes its own chunks (spread/variadic machinery,
// conditional-assignment lifting, promise adoption) rather than the plain
// statement path the core suite already covers.
describe('async/await: tier-1 hardening', async () => {
  it('spread of a HOISTED tuple into a fixed-arity call after an await', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function sum3(a: number, b: number, c: number) {
          return a + b + c;
        }

        async function f() {
          const args: [number, number, number] = [1, 2, 3];
          const boost = await 100;
          const total = sum3(...args);
          return total + boost;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 106, 'spread source read from __hsAsyncState in a resume block'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('array spread and object spread of hoisted locals in resume blocks', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          const nums = [1, 2];
          const cfg = { a: 10, b: 20 };
          const mid = await 1;
          const widened = [...nums, 3];
          const merged = { ...cfg, c: 30 };
          return widened[0] + widened[2] + merged.a + merged.c + mid;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 45, 'array/object spread of state-hoisted sources (1+3+10+30+1)'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('spread inside the AWAITED expression itself', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function pick3(a: number, b: number, c: number) {
          return a * 100 + b * 10 + c;
        }

        async function f() {
          const args: [number, number, number] = [4, 5, 6];
          const first = await 1;
          const picked = await pick3(...args);
          return picked + first;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 457, 'spread unbundles inside a suspend-block awaited call'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('lifted conditional assignments (ternary and nullish) write the state AA field', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f(flag: boolean) {
          let x: any = 0;
          let y: any = 0;
          const a: any = flag ? undefined : 'A';
          const first = await 1;
          x = flag ? 'T' : 'F';
          y = a ?? 'fallback';
          const second = await 2;
          // hs:disable-next-line HS-1163
          return '' + x + ':' + y + ':' + first + second;
        }

        function _main() {
          const out = { t: '', f: '' };
          f(true).then((v) => { out.t = v; });
          f(false).then((v) => { out.f = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.t, 'T:fallback:12', 'lifted ternary + nullish write __hsAsyncState fields (flag on)'),
            ht_testResult(out.f, 'F:A:12', 'lifted assignments read pre-await values correctly (flag off)'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('return of an unawaited PENDING promise adopts it: late resolve settles the caller', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((v: string) => void) | undefined;
          reject: ((e: any) => void) | undefined;
        }

        function makeDeferred(holder: Deferred) {
          return new HsPromise<string>((resolve, reject) => {
            holder.resolve = resolve;
            holder.reject = reject;
          });
        }

        async function passThrough(holder: Deferred) {
          const tag = await 'T';
          return makeDeferred(holder);
        }

        function _main() {
          const out = { value: '', early: '', afterResolve: '' };
          const d: Deferred = { resolve: undefined, reject: undefined };
          passThrough(d).then((v) => { out.value = v; });
          ht_asyncDrain();
          out.early = out.value === '' ? 'pending' : 'settled';
          d.resolve('adopted');
          out.afterResolve = out.value === '' ? 'pending' : 'settled';
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.early, 'pending', 'returned pending promise keeps the result pending'),
            ht_testResult(out.afterResolve, 'pending', 'resolving the adopted promise does not resume the caller inline'),
            ht_testResult(out.value, 'adopted', 'late resolve of the returned promise settles the async result'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('return of a REJECTED promise rejects the caller; late reject also propagates', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((v: string) => void) | undefined;
          reject: ((e: any) => void) | undefined;
        }

        function makeDeferred(holder: Deferred) {
          return new HsPromise<string>((resolve, reject) => {
            holder.resolve = resolve;
            holder.reject = reject;
          });
        }

        function alreadyRejected() {
          return new HsPromise<string>((resolve, reject) => {
            reject('already');
          });
        }

        async function returnsRejected() {
          return alreadyRejected();
        }

        async function returnsLateRejected(holder: Deferred) {
          return makeDeferred(holder);
        }

        function _main() {
          const out = { sync: '', late: '', afterReject: '' };
          // hs:disable-next-line HS-1163
          returnsRejected().catch((e) => { out.sync = 'r:' + e; });
          const d: Deferred = { resolve: undefined, reject: undefined };
          // hs:disable-next-line HS-1163
          returnsLateRejected(d).catch((e) => { out.late = 'r:' + e; });
          d.reject('late-reason');
          out.afterReject = out.late === '' ? 'pending' : 'settled';
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.sync, 'r:already', 'returning an already-rejected promise rejects the result'),
            ht_testResult(out.afterReject, 'pending', 'rejecting an adopted pending promise does not run caller catch inline'),
            ht_testResult(out.late, 'r:late-reason', 'late rejection of an adopted promise propagates'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('return of a promise RESOLVED WITH another promise unwraps the chain', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function resolvedWith(v: any) {
          return new HsPromise<any>((resolve) => resolve(v));
        }

        async function doubleWrapped() {
          const inner = resolvedWith('core');
          const outer = resolvedWith(inner);
          return outer;
        }

        function _main() {
          const out = { value: '' };
          // hs:disable-next-line HS-1163
          doubleWrapped().then((v) => { out.value = '' + v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'core', 'adoption unwraps promise-resolved-with-promise'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
