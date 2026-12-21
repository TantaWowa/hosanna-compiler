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

// Tier-1 flow semantics (items 5-7):
//  (5) `return await e` vs `return e` inside try when e rejects: only the
//      awaited form routes the rejection into the local catch.
//  (6) Stacked suspended state machines: a late settle at the bottom of a
//      2- and 3-deep async call chain must drive every suspended frame.
//  (7) Two concurrent in-flight invocations of the SAME method on the SAME
//      instance, resolved in reverse order, must not share per-call state.
describe('async/await: tier-1 flow semantics', async () => {
  it('return await rejected -> local catch runs; plain return rejected -> catch skipped, caller rejects', async () => {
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
            reject('boom');
          });
        }

        async function returnAwaitRejected() {
          try {
            return await alreadyRejected();
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'caught:' + e;
          }
        }

        async function returnAwaitLateRejected(holder: Deferred) {
          try {
            return await makeDeferred(holder);
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'late-caught:' + e;
          }
        }

        async function returnPlainRejected() {
          try {
            return alreadyRejected();
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'wrong-caught:' + e;
          }
        }

        async function returnPlainLateRejected(holder: Deferred) {
          try {
            return makeDeferred(holder);
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'wrong-late-caught:' + e;
          }
        }

        function _main() {
          const out = {
            ra: '',
            raLateBefore: '',
            raLateAfterReject: '',
            raLate: '',
            plainThen: '-',
            plainCatch: '',
            plainLateThen: '-',
            plainLateAfterReject: '',
            plainLateCatch: '',
          };

          returnAwaitRejected().then((v) => { out.ra = '' + v; });

          const d1: Deferred = { resolve: undefined, reject: undefined };
          returnAwaitLateRejected(d1).then((v) => { out.raLate = '' + v; });
          out.raLateBefore = out.raLate === '' ? 'pending' : 'settled';
          d1.reject('late-boom');
          out.raLateAfterReject = out.raLate === '' ? 'pending' : 'settled';

          returnPlainRejected()
            .then((v) => { out.plainThen = '' + v; })
            // hs:disable-next-line HS-1163
            .catch((e) => { out.plainCatch = '' + e; });

          const d2: Deferred = { resolve: undefined, reject: undefined };
          returnPlainLateRejected(d2)
            .then((v) => { out.plainLateThen = '' + v; })
            // hs:disable-next-line HS-1163
            .catch((e) => { out.plainLateCatch = '' + e; });
          d2.reject('late-plain-boom');
          out.plainLateAfterReject = out.plainLateCatch === '' ? 'pending' : 'settled';

          ht_asyncDrain();
          ht_return([
            ht_testResult(out.ra, 'caught:boom', 'return await of a rejected promise resumes into the try catch'),
            ht_testResult(out.raLateBefore, 'pending', 'return await of a pending promise genuinely suspends'),
            ht_testResult(out.raLateAfterReject, 'pending', 'late rejection does not resume return-await inline'),
            ht_testResult(out.raLate, 'late-caught:late-boom', 'late rejection resumes into the catch of the enclosing try'),
            ht_testResult(out.plainThen, '-', 'plain return of rejected promise never resolves'),
            ht_testResult(out.plainCatch, 'boom', 'plain return skips the local catch, caller sees the rejection'),
            ht_testResult(out.plainLateThen, '-', 'plain return of late-rejected promise never resolves'),
            ht_testResult(out.plainLateAfterReject, 'pending', 'late rejection does not run the adopted caller catch inline'),
            ht_testResult(out.plainLateCatch, 'late-plain-boom', 'late rejection of a plainly returned promise skips the local catch'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('stacked suspended state machines: one late resolve drives 2-deep and 3-deep chains', async () => {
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

        async function innerWait(holder: Deferred) {
          const v = await makeDeferred(holder);
          return 'i(' + v + ')';
        }

        async function outerWait(holder: Deferred) {
          const pre = 'o';
          const r = await innerWait(holder);
          return pre + '[' + r + ']';
        }

        async function level1(holder: Deferred) {
          const v = await makeDeferred(holder);
          return v + '/1';
        }

        async function level2(holder: Deferred) {
          const r = await level1(holder);
          return r + '/2';
        }

        async function level3(holder: Deferred) {
          const r = await level2(holder);
          return r + '/3';
        }

        function _main() {
          const out = { two: '', twoBefore: '', twoAfterResolve: '', three: '', threeBefore: '', threeAfterResolve: '' };

          const dA: Deferred = { resolve: undefined, reject: undefined };
          outerWait(dA).then((v) => { out.two = v; });
          out.twoBefore = out.two === '' ? 'pending' : 'settled';
          dA.resolve('x');
          out.twoAfterResolve = out.two === '' ? 'pending' : 'settled';

          const dB: Deferred = { resolve: undefined, reject: undefined };
          level3(dB).then((v) => { out.three = v; });
          out.threeBefore = out.three === '' ? 'pending' : 'settled';
          dB.resolve('base');
          out.threeAfterResolve = out.three === '' ? 'pending' : 'settled';

          ht_asyncDrain();
          ht_return([
            ht_testResult(out.twoBefore, 'pending', 'outer+inner are both suspended before the resolve'),
            ht_testResult(out.twoAfterResolve, 'pending', '2-deep stack does not unwind inline from resolve'),
            ht_testResult(out.two, 'o[i(x)]', 'late resolve drives inner resumption then outer resumption'),
            ht_testResult(out.threeBefore, 'pending', '3-deep chain suspended before the resolve'),
            ht_testResult(out.threeAfterResolve, 'pending', '3-deep stack does not unwind inline from resolve'),
            ht_testResult(out.three, 'base/1/2/3', 'one resolve unwinds all three stacked machines in order'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('late rejection at the bottom of a stack with no try reaches the caller catch with the original reason', async () => {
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

        async function innerLateFail(holder: Deferred) {
          const v = await makeDeferred(holder);
          return 'never:' + v;
        }

        async function outerNoTry(holder: Deferred) {
          const r = await innerLateFail(holder);
          return 'o:' + r;
        }

        async function middleNoTry(holder: Deferred) {
          const r = await outerNoTry(holder);
          return 'm:' + r;
        }

        function _main() {
          const out = { twoThen: '-', twoReason: '', twoBefore: '', twoAfterReject: '', threeThen: '-', threeReason: '', threeAfterReject: '' };

          const d1: Deferred = { resolve: undefined, reject: undefined };
          outerNoTry(d1)
            .then((v) => { out.twoThen = '' + v; })
            // hs:disable-next-line HS-1163
            .catch((e) => { out.twoReason = '' + e; });
          out.twoBefore = out.twoReason === '' ? 'pending' : 'settled';
          d1.reject('root-cause');
          out.twoAfterReject = out.twoReason === '' ? 'pending' : 'settled';

          const d2: Deferred = { resolve: undefined, reject: undefined };
          middleNoTry(d2)
            .then((v) => { out.threeThen = '' + v; })
            // hs:disable-next-line HS-1163
            .catch((e) => { out.threeReason = '' + e; });
          d2.reject('deep-root');
          out.threeAfterReject = out.threeReason === '' ? 'pending' : 'settled';

          ht_asyncDrain();
          ht_return([
            ht_testResult(out.twoBefore, 'pending', 'chain suspended before the late reject'),
            ht_testResult(out.twoAfterReject, 'pending', '2-deep rejection does not propagate inline'),
            ht_testResult(out.twoThen, '-', '2-deep: no then fires on rejection'),
            ht_testResult(out.twoReason, 'root-cause', '2-deep: original reason propagates through the try-less outer frame'),
            ht_testResult(out.threeThen, '-', '3-deep: no then fires on rejection'),
            ht_testResult(out.threeAfterReject, 'pending', '3-deep rejection does not propagate inline'),
            ht_testResult(out.threeReason, 'deep-root', '3-deep: original reason propagates through two try-less frames'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('two concurrent in-flight calls to the same method on the same instance, resolved in reverse order', async () => {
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

        class Repo {
          hits = 0;

          async fetchItem(tag: string, base: number, holder: Deferred) {
            this.hits = this.hits + 1;
            const label = tag + '#' + base;
            const startHits = this.hits;
            const v = await makeDeferred(holder);
            const scaled = base * 10;
            return label + ':' + scaled + ':' + v + ':' + startHits;
          }
        }

        function _main() {
          const out = { a: '', b: '', bothPending: '', afterBResolve: '', afterAResolve: '', seq: '' };
          const repo = new Repo();
          const dA: Deferred = { resolve: undefined, reject: undefined };
          const dB: Deferred = { resolve: undefined, reject: undefined };

          repo.fetchItem('A', 1, dA).then((v) => {
            out.a = v;
            out.seq = out.seq + 'A';
          });
          repo.fetchItem('B', 5, dB).then((v) => {
            out.b = v;
            out.seq = out.seq + 'B';
          });
          out.bothPending = (out.a === '' && out.b === '') ? 'pending' : 'settled';

          // reverse-order resolution: second call settles first
          dB.resolve('rb');
          out.afterBResolve = (out.a === '' && out.b === '') ? 'pending' : 'settled';
          dA.resolve('ra');
          out.afterAResolve = (out.a === '' && out.b === '') ? 'pending' : 'settled';

          ht_asyncDrain();
          ht_return([
            ht_testResult(out.bothPending, 'pending', 'both invocations are suspended simultaneously'),
            ht_testResult(out.afterBResolve, 'pending', 'reverse-order first resolve does not complete either invocation inline'),
            ht_testResult(out.afterAResolve, 'pending', 'reverse-order second resolve does not complete either invocation inline'),
            ht_testResult(out.b, 'B#5:50:rb:2', 'second invocation keeps its own params/locals (base=5, entry hits=2)'),
            ht_testResult(out.a, 'A#1:10:ra:1', 'first invocation resumes later with untouched params/locals (base=1, entry hits=1)'),
            ht_testResult(out.seq, 'BA', 'completion order follows resolve order, not call order'),
            ht_testResult(repo.hits, 2, 'shared instance state saw both entries exactly once'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
