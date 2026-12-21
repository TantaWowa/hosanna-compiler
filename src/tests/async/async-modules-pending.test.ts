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

describe('async/await: modules and pending promises', async () => {
  it('async module functions are homed on the module AA and awaitable cross-module', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/service.ts', `
        import { HsPromise } from './promises';

        export async function loadConfig(name: string) {
          const stamp = await 'cfg';
          return stamp + ':' + name;
        }

        export async function loadBoth() {
          const a = await loadConfig('a');
          const b = await loadConfig('b');
          return a + '|' + b;
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { loadBoth } from './service';

        function _main() {
          const out = { value: '' };
          loadBoth().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'cfg:a|cfg:b', 'module async functions work incl. intra-module calls'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('genuinely pending promises suspend and resume when resolved later', async () => {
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

        async function waitFor(holder: Deferred) {
          const before = 'started';
          const v = await makeDeferred(holder);
          return before + ':' + v;
        }

        async function waitForFailure(holder: Deferred) {
          try {
            const v = await makeDeferred(holder);
            return 'unexpected:' + v;
          } catch (e) {
            return 'rejected:' + e;
          }
        }

        function _main() {
          const out = { resolved: '', afterCall: '', afterResolve: '', rejected: '', afterReject: '' };
          const d1: Deferred = { resolve: undefined, reject: undefined };
          const d2: Deferred = { resolve: undefined, reject: undefined };
          waitFor(d1).then((v) => { out.resolved = v; });
          waitForFailure(d2).then((v) => { out.rejected = v; });
          out.afterCall = out.resolved === '' ? 'suspended' : 'not-suspended';
          d1.resolve('late-value');
          out.afterResolve = out.resolved === '' ? 'pending' : 'settled';
          d2.reject('late-error');
          out.afterReject = out.rejected === '' ? 'pending' : 'settled';
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.afterCall, 'suspended', 'pending await suspends the async function'),
            ht_testResult(out.afterResolve, 'pending', 'resolving a pending await does not resume its continuation inline'),
            ht_testResult(out.afterReject, 'pending', 'rejecting a pending await does not run its catch continuation inline'),
            ht_testResult(out.resolved, 'started:late-value', 'late resolve drives the continuation'),
            ht_testResult(out.rejected, 'rejected:late-error', 'late reject routes through catch region'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('resolves member-assignment receivers and computed keys before suspension', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((v: number) => void) | undefined;
        }

        function makeDeferred(holder: Deferred) {
          return new HsPromise<number>((resolve) => { holder.resolve = resolve; });
        }

        async function writeMember(holder: any, deferred: Deferred) {
          // hs:disable-next-line HS-1163
          holder.current.value = await makeDeferred(deferred);
        }

        async function writeComputed(holder: any, keyHolder: any, deferred: Deferred) {
          // hs:disable-next-line HS-1163
          holder.current[keyHolder.current] = await makeDeferred(deferred);
        }

        function _main() {
          const original = { value: 0, first: 0, second: 0 };
          const replacement = { value: 0, first: 0, second: 0 };
          const holder = { current: original };

          const d1: Deferred = { resolve: undefined };
          writeMember(holder, d1);
          holder.current = replacement;
          d1.resolve(7);
          const memberAfterResolve = original.value;

          holder.current = original;
          const keyHolder = { current: 'first' };
          const d2: Deferred = { resolve: undefined };
          writeComputed(holder, keyHolder, d2);
          holder.current = replacement;
          keyHolder.current = 'second';
          d2.resolve(9);
          const computedAfterResolve = original.first;

          ht_asyncDrain();
          ht_return([
            ht_testResult(memberAfterResolve, 0, 'member assignment continuation does not run inline from resolve'),
            ht_testResult(computedAfterResolve, 0, 'computed assignment continuation does not run inline from resolve'),
            ht_testResult(original.value, 7, 'member receiver is captured before await'),
            ht_testResult(replacement.value, 0, 'replacement receiver is untouched'),
            ht_testResult(original.first, 9, 'computed receiver and key are captured before await'),
            ht_testResult(original.second, 0, 'mutated key is not used'),
            ht_testResult(replacement.second, 0, 'mutated receiver and key are not used'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('long sequential await chains use scheduled non-recursive continuations', async () => {
    const chain = Array.from({ length: 80 }, (_, i) => `total = (await addOne(total));`).join('\n          ');
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function addOne(v: number) {
          return v + 1;
        }

        async function longChain() {
          let total = 0;
          ${chain}
          return total;
        }

        function _main() {
          const out = { value: -1 };
          longChain().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 80, '80 settled awaits complete through scheduled non-recursive continuations'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
