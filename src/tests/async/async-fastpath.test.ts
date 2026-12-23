import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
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

async function transpileToBrs(files: HsTestFile[]): Promise<Record<string, string>> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, ASYNC_ON);
    const out: Record<string, string> = {};
    for (const f of Object.values((builder.program as any).files) as any[]) {
      out[String(f.srcPath).split('/').pop() as string] = f.transpiledCode || '';
    }
    return out;
  } finally {
    builder.program?.cleanup?.();
  }
}

// Optimization #1: an async function with NO awaits emits as a plain sync
// function (plain locals, no state machine, no drive loop) wrapped in
// try/catch, returning hs_async_resolved / hs_async_rejected.
describe('async/await: no-await fast path', async () => {
  it('emits NO state machine for zero-await functions, and keeps it for awaiting ones', async () => {
    const brs = (await transpileToBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function sentinel(v: number) {
          return v + 1;
        }
        async function real(v: number) {
          const r = await sentinel(v);
          return r;
        }
        function _main() {
          sentinel(1);
          real(1);
        }
      `),
    ]))['main.ts'];
    expect(brs).toBeTruthy();
    const sentinelFn = brs.slice(brs.indexOf('function sentinel'), brs.indexOf('end function', brs.indexOf('function sentinel')));
    expect(sentinelFn, 'fast path uses resolved-return').toContain('hs_async_resolved');
    expect(sentinelFn, 'fast path has no state machine').not.toContain('hs_async_createState');
    expect(brs, 'awaiting function still uses the state machine').toContain('hs_async_createState');
    expect(brs, 'no step function for the fast-path fn').not.toContain('__hsAsync_sentinel_step');
  });

  it('tail-await functions use the state machine so settlement and reactions yield', async () => {
    const brs = (await transpileToBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function fetchIt(v: number) {
          return v * 2;
        }
        async function service(id: number) {
          const shaped = id + 1;
          return await fetchIt(shaped);
        }
        function _main() {
          service(1);
        }
      `),
    ]))['main.ts'];
    expect(brs).toBeTruthy();
    expect(brs, 'tail-await service uses the state machine').toContain('hs_async_createState');
    expect(brs, 'tail-await service emits a scheduled step').toContain('__hsAsync_service_step');
  });

  it('keeps a plain tail-await result pending until drain and runs its reaction after the caller', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function tailValue() {
          return await 1;
        }

        function _main() {
          const events: string[] = [];
          const result = tailValue();
          // hs:disable-next-line HS-1163
          const stateBeforeDrain = (result as any).state;
          result.then(() => { events.push('continuation'); });
          events.push('caller');
          const orderBeforeDrain = events.join(',');
          ht_asyncDrain();
          // hs:disable-next-line HS-1163
          const stateAfterDrain = (result as any).state;
          const orderAfterDrain = events.join(',');
          ht_return([
            ht_testResult(stateBeforeDrain, 'pending', 'return await keeps its public result pending before drain'),
            ht_testResult(stateAfterDrain, 'fulfilled', 'return await fulfills during drain'),
            ht_testResult(orderBeforeDrain, 'caller', 'return await reaction yields to the caller'),
            ht_testResult(orderAfterDrain, 'caller,continuation', 'return await reaction runs after the caller'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('tail awaits adopt pending/rejected promises and work in branches and mixed returns', async () => {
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

        async function lateOne(holder: Deferred) {
          const tag = 'pre';
          return await makeDeferred(holder);
        }

        async function cached(hit: boolean) {
          if (hit) {
            return 'from-cache';
          }
          return await makeName();
        }

        async function makeName() {
          return 'from-fetch';
        }

        function _main() {
          const out = { late: '', wasPending: false, afterResolve: '', rejected: '', afterReject: '', hit: '', miss: '' };
          const d1: Deferred = { resolve: undefined, reject: undefined };
          lateOne(d1).then((v) => { out.late = v; });
          out.wasPending = out.late === '';
          d1.resolve('late-ok');
          out.afterResolve = out.late === '' ? 'pending' : 'settled';
          const d2: Deferred = { resolve: undefined, reject: undefined };
          // hs:disable-next-line HS-1163
          lateOne(d2).catch((e) => { out.rejected = 'r:' + e; });
          d2.reject('late-bad');
          out.afterReject = out.rejected === '' ? 'pending' : 'settled';
          cached(true).then((v) => { out.hit = v; });
          cached(false).then((v) => { out.miss = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.wasPending, true, 'tail await of a pending promise stays pending'),
            ht_testResult(out.afterResolve, 'pending', 'tail-await resolve does not resume the caller inline'),
            ht_testResult(out.late, 'late-ok', 'late resolve reaches the caller through adoption'),
            ht_testResult(out.afterReject, 'pending', 'tail-await reject does not run the caller catch inline'),
            ht_testResult(out.rejected, 'r:late-bad', 'late reject reaches the caller'),
            ht_testResult(out.hit, 'from-cache', 'mixed plain return branch'),
            ht_testResult(out.miss, 'from-fetch', 'mixed tail-await branch'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('awaits NOT in tail position still use the state machine; tail await in try does too', async () => {
    const brs = (await transpileToBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function makeV(v: number) {
          return v;
        }
        async function sequential() {
          const a = await makeV(1);
          return a + 1;
        }
        async function guarded() {
          try {
            return await makeV(2);
          } catch (e) {
            return -1;
          }
        }
        function _main() {
          sequential();
          guarded();
        }
      `),
    ]))['main.ts'];
    expect(brs).toBeTruthy();
    expect(brs, 'sequential await keeps the state machine').toContain('__hsAsync_sequential_step');
    expect(brs, 'try-wrapped tail await keeps the state machine (catch must intercept)').toContain('__hsAsync_guarded_step');
  });

  it('fast-path functions resolve, reject on sync throw, and adopt returned promises', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function plain(v: number) {
          const doubled = v * 2;
          return doubled;
        }

        async function boom() {
          throw new Error('fast-fail');
          return 0;
        }

        async function passThrough() {
          return new HsPromise<string>((resolve) => resolve('adopted'));
        }

        async function fallsThrough(sink: { hit: boolean }) {
          sink.hit = true;
        }

        function _main() {
          const out = { plain: -1, caught: '', after: false, adopted: '', implicit: 'unset', hit: false };
          plain(21).then((v) => { out.plain = v; });
          boom().catch((e) => { out.caught = (e as Error).message; });
          out.after = true;
          passThrough().then((v) => { out.adopted = v; });
          const sink = { hit: false };
          fallsThrough(sink).then((v) => { out.implicit = v === undefined ? 'undefined' : 'value'; });
          out.hit = sink.hit;
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.plain, 42, 'resolves with returned value'),
            ht_testResult(out.caught, 'fast-fail', 'sync throw becomes rejection'),
            ht_testResult(out.after, true, 'caller not interrupted by the throw'),
            ht_testResult(out.adopted, 'adopted', 'returned promise is adopted'),
            ht_testResult(out.implicit, 'undefined', 'fall-through resolves undefined'),
            ht_testResult(out.hit, true, 'body side effects ran'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('fulfills fresh promises for plain data immediately and queues their reactions', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Data { then: string }
        type DataPromise = Promise<Data> & { _hid: string; state: string; __hsLocked: boolean; value: Data };

        async function read(data: Data) {
          return data;
        }

        async function observe(result: Promise<Data>, events: string[]) {
          await result;
          events.push('first await');
          await result;
          events.push('second await');
        }

        function _main() {
          const data = { then: 'plain' };
          const first = read(data) as DataPromise;
          const second = read(data) as DataPromise;
          const events: string[] = [];
          const state = first.state;
          const value = first.value.then;
          first.then(v => { events.push(v.then); });
          observe(first, events);
          second.then(() => { events.push('second'); });
          events.push('caller');
          data.then = 'updated';
          ht_asyncDrain();
          ht_return([
            ht_testResult(first._hid === second._hid, false, 'same data yields distinct promises'),
            ht_testResult(first.__hsLocked, true, 'settlement is locked'),
            ht_testResult(state, 'fulfilled', 'fulfilled before draining'),
            ht_testResult(value, 'plain', 'a non-callable then is data'),
            ht_testResult(events.join(','), 'caller,updated,first await,second,second await', 'each await yields to queued reactions'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('always returns a distinct promise while adopting fulfilled, pending, and rejected promises', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function adopt<T>(value: HsPromise<T>) {
          return value;
        }

        interface Deferred {
          resolve: ((v: string) => void) | undefined;
        }

        function _main() {
          const fulfilled = new HsPromise<string>((resolve) => resolve('done'));
          const outerFulfilled = adopt(fulfilled);
          const out = { fulfilledValue: '', pendingValue: '', pendingAfterResolve: '', rejectedReason: '' };
          outerFulfilled.then((v) => { out.fulfilledValue = v; });

          const deferred: Deferred = { resolve: undefined };
          const pending = new HsPromise<string>((resolve) => { deferred.resolve = resolve; });
          const outerPending = adopt(pending);
          outerPending.then((v) => { out.pendingValue = v; });
          deferred.resolve('later');
          out.pendingAfterResolve = out.pendingValue === '' ? 'pending' : 'settled';

          const rejected = new HsPromise<string>((resolve, reject) => reject('nope'));
          const outerRejected = adopt(rejected);
          outerRejected.catch((e) => { out.rejectedReason = e; });

          ht_asyncDrain();
          ht_return([
            // hs:disable-next-line HS-1163
            ht_testResult((outerFulfilled as any)._hid === (fulfilled as any)._hid, false, 'fulfilled adoption uses a fresh outer promise'),
            // hs:disable-next-line HS-1163
            ht_testResult((outerPending as any)._hid === (pending as any)._hid, false, 'pending adoption uses a fresh outer promise'),
            // hs:disable-next-line HS-1163
            ht_testResult((outerRejected as any)._hid === (rejected as any)._hid, false, 'rejected adoption uses a fresh outer promise'),
            ht_testResult(out.fulfilledValue, 'done', 'fulfilled value is adopted'),
            ht_testResult(out.pendingAfterResolve, 'pending', 'pending adoption does not run the outer reaction inline'),
            ht_testResult(out.pendingValue, 'later', 'pending value is adopted after settlement'),
            ht_testResult(out.rejectedReason, 'nope', 'rejection is adopted'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('turns throwing default initializers into promise rejections on both lowering paths', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function explode(): number {
          throw new Error('default-fail');
        }

        async function fast(value = explode()) {
          return value;
        }

        async function stateMachine(value = explode()) {
          const settled = await 1;
          return value + settled;
        }

        class Service {
          async read(value = explode()) {
            return value;
          }
        }

        function _main() {
          const out = { fastSync: false, stateSync: false, methodSync: false, fastRejected: false, stateRejected: false, methodRejected: false };
          try {
            // hs:disable-next-line HS-1163
            fast().catch((e) => { out.fastRejected = e.message === 'default-fail'; });
          } catch (e) {
            out.fastSync = true;
          }
          try {
            // hs:disable-next-line HS-1163
            stateMachine().catch((e) => { out.stateRejected = e.message === 'default-fail'; });
          } catch (e) {
            out.stateSync = true;
          }
          try {
            // hs:disable-next-line HS-1163
            new Service().read().catch((e) => { out.methodRejected = e.message === 'default-fail'; });
          } catch (e) {
            out.methodSync = true;
          }
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.fastSync, false, 'fast-path default does not throw synchronously'),
            ht_testResult(out.stateSync, false, 'state-machine default does not throw synchronously'),
            ht_testResult(out.methodSync, false, 'method default does not throw synchronously'),
            ht_testResult(out.fastRejected, true, 'fast-path default rejects'),
            ht_testResult(out.stateRejected, true, 'state-machine default rejects'),
            ht_testResult(out.methodRejected, true, 'method default rejects'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('fast-path class methods keep this, defaults, and interop with awaiting callers', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class Config {
          base = 100;

          async read(key: string, fallback = -1) {
            if (key === 'known') {
              return this.base;
            }
            return fallback;
          }

          async readBoth() {
            const a = await this.read('known');
            const b = await this.read('other', 7);
            return a + b;
          }
        }

        function _main() {
          const out = { both: -1, direct: -1 };
          const c = new Config();
          c.readBoth().then((v) => { out.both = v; });
          c.read('miss').then((v) => { out.direct = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.both, 107, 'state-machine caller awaits fast-path methods'),
            ht_testResult(out.direct, -1, 'default param applies on the fast path'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closures and sync try/catch inside fast-path bodies behave normally', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function withClosureAndTry(v: number) {
          const factor = v + 1;
          const scaled = [1, 2, 3].map((n) => n * factor);
          let note = '';
          try {
            throw new Error('inner');
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            note = 'caught:' + e.message;
          }
          return note + ':' + scaled[2];
        }

        function _main() {
          const out = { value: '' };
          withClosureAndTry(1).then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'caught:inner:6', 'plain-local closures and nested try/catch work in the fast path'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
