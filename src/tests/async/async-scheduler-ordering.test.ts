import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  return new HsTestFile('source/promises.ts', fs.readFileSync(promisesStubPath, 'utf-8'));
}

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

describe('async/await: scheduler ordering', () => {
  it('queues a plain-value await until the caller reaches a drain checkpoint', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function perform(events: string[]) {
          events.push('before');
          await 0;
          events.push('after');
        }

        function _main() {
          const events: string[] = [];
          perform(events);
          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'before,caller', 'plain await yields to its caller'),
            ht_testResult(afterDrain, 'before,caller,after', 'plain await resumes during drain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('queues an already-fulfilled HsPromise await until the drain checkpoint', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function perform(events: string[], value: HsPromise<string>) {
          events.push('before');
          await value;
          events.push('after');
        }

        function _main() {
          const events: string[] = [];
          const fulfilled = new HsPromise<string>((resolve) => resolve('ready'));
          perform(events, fulfilled);
          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'before,caller', 'fulfilled HsPromise await yields to its caller'),
            ht_testResult(afterDrain, 'before,caller,after', 'fulfilled HsPromise await resumes during drain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('routes rejected awaits into catch only after the caller and drain checkpoint', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function perform(events: string[], value: HsPromise<string>) {
          events.push('before');
          try {
            await value;
          } catch (error) {
            events.push('caught:' + error);
          }
        }

        function _main() {
          const events: string[] = [];
          const rejected = new HsPromise<string>((resolve, reject) => reject('nope'));
          perform(events, rejected);
          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'before,caller', 'rejected await does not catch inline'),
            ht_testResult(afterDrain, 'before,caller,caught:nope', 'rejected await catches during drain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('does not resume a pending HsPromise from inside its resolver', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((value: string) => void) | undefined;
        }

        async function perform(events: string[], value: HsPromise<string>) {
          await value;
          events.push('continuation');
        }

        function _main() {
          const events: string[] = [];
          const deferred: Deferred = { resolve: undefined };
          const pending = new HsPromise<string>((resolve) => { deferred.resolve = resolve; });
          perform(events, pending);
          events.push('before-resolve');
          deferred.resolve('ready');
          events.push('after-resolve');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'before-resolve,after-resolve', 'resolver returns before awaiting continuation'),
            ht_testResult(afterDrain, 'before-resolve,after-resolve,continuation', 'pending await resumes during drain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('assimilates nested legacy HsPromise values before resuming the awaiting step', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((value: HsPromise<string>) => void) | undefined;
        }

        async function observe(events: string[], label: string, value: HsPromise<any>) {
          events.push(label + ':before');
          try {
            const result = await value;
            // hs:disable-next-line HS-1163
            events.push(label + ':value:' + result);
          } catch (error) {
            events.push(label + ':caught:' + error);
          }
        }

        function _main() {
          const events: string[] = [];
          const innerFulfilled = new HsPromise<string>((resolve) => resolve('deep-value'));
          const outerFulfilled = new HsPromise<any>((resolve) => resolve(innerFulfilled));
          observe(events, 'fulfilled', outerFulfilled);

          const deferred: Deferred = { resolve: undefined };
          const outerPending = new HsPromise<any>((resolve) => { deferred.resolve = resolve; });
          observe(events, 'pending', outerPending);

          events.push('caller');
          const innerRejected = new HsPromise<string>((resolve, reject) => reject('deep-error'));
          events.push('before-resolve');
          deferred.resolve(innerRejected);
          events.push('after-resolve');

          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'fulfilled:before,pending:before,caller,before-resolve,after-resolve', 'nested promises remain suspended before drain'),
            ht_testResult(afterDrain, 'fulfilled:before,pending:before,caller,before-resolve,after-resolve,fulfilled:value:deep-value,pending:caught:deep-error', 'nested fulfillment and rejection are recursively assimilated'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('rejects a self-resolved legacy HsPromise without blocking its caller or later jobs', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((value: any) => void) | undefined;
        }

        async function observeCycle(events: string[], value: HsPromise<any>) {
          events.push('cycle:before');
          try {
            await value;
            events.push('cycle:unexpected');
          } catch (error) {
            events.push('cycle:rejected:' + (error as Error).message);
          }
        }

        async function healthy(events: string[]) {
          events.push('healthy:before');
          await 0;
          events.push('healthy:after');
          return 'ok';
        }

        function _main() {
          const events: string[] = [];
          const deferred: Deferred = { resolve: undefined };
          const source = new HsPromise<any>((resolve) => { deferred.resolve = resolve; });
          deferred.resolve(source);

          healthy(events).then((value) => { events.push('healthy:then:' + value); });
          observeCycle(events, source);
          events.push('caller');

          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'healthy:before,cycle:before,caller', 'legacy self-cycle yields back to its caller'),
            ht_testResult(afterDrain, 'healthy:before,cycle:before,caller,healthy:after,cycle:rejected:TypeError: Promise cannot resolve itself,healthy:then:ok', 'legacy self-cycle rejects and later scheduler work still drains'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it.each([
    ['direct return', 'direct(source)'],
    ['return after suspension', 'suspended(source)'],
    ['callback result', 'healthy().then(() => source)'],
  ])('rejects cyclic legacy promises once and drains siblings for a %s', async (_, expression) => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function drainBounded(): number {
          let remaining = 0;
          hs_native_roku(\`
            scheduler = hs_async_getScheduler()
            scheduler.draining = true
            limit = scheduler.head + 40
            while scheduler.head < scheduler.queue.count() and scheduler.head < limit
              job = scheduler.queue[scheduler.head]
              scheduler.queue[scheduler.head] = invalid
              scheduler.head++
              hs_async_runJob(job)
            end while
            scheduler.draining = false
            remaining = scheduler.queue.count() - scheduler.head
          \`);
          return remaining;
        }

        async function direct(source: HsPromise<any>) {
          return source;
        }

        async function suspended(source: HsPromise<any>) {
          await 0;
          return source;
        }

        async function healthy() {
          return 'ok';
        }

        function observe(events: string[], label: string, source: HsPromise<any>) {
          const result = ${expression};
          result.then(
            (value: string) => { events.push(label + ':' + value); },
            (error: Error) => { events.push(label + ':' + error.message); }
          );
        }

        function _main() {
          const events: string[] = [];
          const self = new HsPromise<any>();
          self.resolve(self);
          observe(events, 'self', self);
          const first = new HsPromise<any>();
          const second = new HsPromise<any>();
          first.resolve(second);
          observe(events, 'pair', first);
          const shared = new HsPromise<any>();
          const outer = new HsPromise<any>();
          outer.resolve(shared);
          observe(events, 'outer', outer);
          observe(events, 'shared', shared);
          const rejected = new HsPromise<any>();
          observe(events, 'rejected', rejected);
          healthy().then(value => { events.push('healthy:' + value); });
          const before = events.join(',');
          const remaining = drainBounded();
          const pending = events.join(',');
          shared.resolve('done');
          rejected.reject(new Error('denied'));
          second.resolve(first);
          const afterResolve = events.join(',');
          const remainingAfterResolve = drainBounded();
          const expected = 'healthy:ok,self:TypeError: Promise cannot resolve itself';
          ht_return([
            ht_testResult(before, '', 'reactions stay queued'),
            ht_testResult(remaining, 0, 'self-cycle drains within 40 jobs'),
            ht_testResult(pending, expected, 'healthy sibling and self-cycle settle once while the second link waits'),
            ht_testResult(afterResolve, expected, 'closing the cycle does not run the rejection handler inline'),
            ht_testResult(remainingAfterResolve, 0, 'two-promise cycle drains within 40 jobs'),
            ht_testResult(events.join(','), expected + ',shared:done,outer:done,rejected:denied,pair:TypeError: Promise cannot resolve itself', 'late cycle rejects once and independent adoptions retain their order'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('drains mixed awaits and async-result then reactions in FIFO order', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function plainAwait(events: string[]) {
          events.push('plain:before');
          await 0;
          events.push('plain:after');
        }

        async function fulfilledAwait(events: string[], value: HsPromise<string>) {
          events.push('fulfilled:before');
          await value;
          events.push('fulfilled:after');
        }

        function _main() {
          const events: string[] = [];
          const fulfilled = new HsPromise<string>((resolve) => resolve('ready'));
          const first = plainAwait(events);
          first.then(() => { events.push('first:then-1'); });
          const second = fulfilledAwait(events, fulfilled);
          second.then(() => { events.push('second:then-1'); });
          first.then(() => { events.push('first:then-2'); });
          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'plain:before,fulfilled:before,caller', 'awaits and reactions are deferred before drain'),
            ht_testResult(afterDrain, 'plain:before,fulfilled:before,caller,plain:after,fulfilled:after,first:then-1,first:then-2,second:then-1', 'await and then jobs retain FIFO registration order'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('queues then reactions attached to no-await async results', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function immediate(events: string[]) {
          events.push('body');
          return 'ready';
        }

        function _main() {
          const events: string[] = [];
          const result = immediate(events);
          result.then((value) => { events.push('then:' + value); });
          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'body,caller', 'no-await result reaction yields to its caller'),
            ht_testResult(afterDrain, 'body,caller,then:ready', 'no-await result reaction runs during drain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('keeps reactions and direct awaiters on one pending async-result observer sequence', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((value: string) => void) | undefined;
        }

        async function produce(events: string[], source: HsPromise<string>) {
          events.push('producer:before');
          const value = await source;
          events.push('producer:value:' + value);
          return 'done';
        }

        async function observe(events: string[], value: any) {
          events.push('observer:before');
          const result = await value;
          // hs:disable-next-line HS-1163
          events.push('observer:value:' + result);
        }

        function _main() {
          const events: string[] = [];
          const deferred: Deferred = { resolve: undefined };
          const source = new HsPromise<string>((resolve) => { deferred.resolve = resolve; });
          const result = produce(events, source);
          result.then((value) => { events.push('then:A:' + value); });
          observe(events, result);
          result.then((value) => { events.push('then:B:' + value); });
          events.push('before-source-resolve');
          deferred.resolve('source');
          events.push('after-source-resolve');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'producer:before,observer:before,before-source-resolve,after-source-resolve', 'pending async-result observers remain deferred'),
            ht_testResult(afterDrain, 'producer:before,observer:before,before-source-resolve,after-source-resolve,producer:value:source,then:A:done,observer:value:done,then:B:done', 'pending async-result observers retain mixed registration order'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('queues chained fulfillment, rejection, throw, catch, and finally reactions in FIFO order', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function fulfilled() {
          return 'root';
        }

        async function rejected() {
          throw new Error('root-fail');
          return 'never';
        }

        function _main() {
          const events: string[] = [];
          const root = fulfilled();

          root
            .then((value) => {
              events.push('handler:' + value);
              return value + '-child';
            })
            .then((value) => { events.push('child:' + value); });

          root
            .then()
            .then((value) => { events.push('forward-value:' + value); });

          rejected()
            .then()
            // hs:disable-next-line HS-1163
            .catch((error) => { events.push('forward-reason:' + error.message); });

          root
            .then(() => {
              events.push('throwing');
              throw new Error('handler-fail');
              return 'never';
            })
            // hs:disable-next-line HS-1163
            .catch((error) => { events.push('caught:' + error.message); });

          root
            .finally(() => { events.push('finally'); })
            .then((value) => { events.push('finally-value:' + value); });

          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'caller', 'chained reactions never run inline'),
            ht_testResult(afterDrain, 'caller,handler:root,throwing,finally,child:root-child,forward-value:root,forward-reason:root-fail,caught:handler-fail,finally-value:root', 'chained reactions forward and settle children in FIFO order'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('rejects async-result self-resolution without wedging later scheduler jobs', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface ResultHolder {
          own: any;
        }

        async function selfResolving(events: string[], holder: ResultHolder) {
          events.push('self:before');
          await 0;
          events.push('self:return');
          return holder.own;
        }

        async function healthy(events: string[]) {
          events.push('healthy:before');
          await 0;
          events.push('healthy:return');
          return 'ok';
        }

        function _main() {
          const events: string[] = [];
          const holder: ResultHolder = { own: undefined };
          const result = selfResolving(events, holder);
          holder.own = result;
          // hs:disable-next-line HS-1163
          result.catch((error) => { events.push('self:rejected:' + error.message); });
          healthy(events).then((value) => { events.push('healthy:then:' + value); });
          events.push('caller');
          const beforeDrain = events.join(',');
          ht_asyncDrain();
          const afterDrain = events.join(',');
          ht_return([
            ht_testResult(beforeDrain, 'self:before,healthy:before,caller', 'self resolution remains pending before drain'),
            ht_testResult(afterDrain, 'self:before,healthy:before,caller,self:return,healthy:return,self:rejected:TypeError: Promise cannot resolve itself,healthy:then:ok', 'self resolution rejects and later jobs still drain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('registers the scheduler pump only when a pending source settles', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((value: string) => void) | undefined;
        }

        function installTimerPump(): any {
          hs_native_roku(\`
            tracker = { calls: 0, callback: invalid }
            timerService = {
              tracker: tracker
              setTimer: function(callback, delay, repeat)
                m.tracker.calls = m.tracker.calls + 1
                m.tracker.callback = callback
                return 91
              end function
            }
            GetGlobalAA().__hs_container = { timerService: timerService }
            return tracker
          \`);
        }

        function fireTimerPump(tracker: any) {
          hs_native_roku(\`
            if tracker.callback <> invalid
              hs_closure_call(tracker.callback, invalid, [])
            end if
          \`);
        }

        async function waitForSource(events: string[], source: HsPromise<string>) {
          events.push('waiting');
          const value = await source;
          events.push('continued:' + value);
        }

        function _main() {
          const tracker = installTimerPump();
          const events: string[] = [];
          const deferred: Deferred = { resolve: undefined };
          const source = new HsPromise<string>((resolve) => { deferred.resolve = resolve; });
          waitForSource(events, source);
          // hs:disable-next-line HS-1163
          const callsBeforeResolve = tracker.calls;
          deferred.resolve('ready');
          // hs:disable-next-line HS-1163
          const callsAfterResolve = tracker.calls;
          const beforeTimer = events.join(',');
          fireTimerPump(tracker);
          const afterTimer = events.join(',');
          ht_return([
            ht_testResult(callsBeforeResolve, 0, 'waiting for a pending source needs no idle timer'),
            ht_testResult(callsAfterResolve, 1, 'settlement schedules one drain'),
            ht_testResult(beforeTimer, 'waiting', 'legacy resolver only queues the continuation'),
            ht_testResult(afterTimer, 'waiting,continued:ready', 'captured zero-delay timer callback drains immediately'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('re-registers the scheduler pump after TimerService clears its timers', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function installResettableTimerPump(): any {
          hs_native_roku(\`
            tracker = { calls: 0, callback: invalid, service: invalid }
            timerService = {
              tracker: tracker
              timers: {}
              setTimer: function(callback, delay, repeat)
                m.tracker.calls = m.tracker.calls + 1
                id = m.tracker.calls
                m.timers[id.toStr().trim()] = { callback: callback }
                m.tracker.callback = callback
                return id
              end function
              clearTimers: function()
                m.timers = {}
                m.tracker.callback = invalid
              end function
            }
            tracker.service = timerService
            GetGlobalAA().__hs_container = { timerService: timerService }
            return tracker
          \`);
        }

        function clearTimerPump(tracker: any) {
          hs_native_roku(\`tracker.service.clearTimers()\`);
        }

        function fireTimerPump(tracker: any) {
          hs_native_roku(\`
            if tracker.callback <> invalid
              hs_closure_call(tracker.callback, invalid, [])
            end if
          \`);
        }

        async function checkpoint(events: string[], label: string) {
          await 0;
          events.push(label);
        }

        function _main() {
          const tracker = installResettableTimerPump();
          const events: string[] = [];
          checkpoint(events, 'first');
          // hs:disable-next-line HS-1163
          const initialRegistrations = tracker.calls;

          clearTimerPump(tracker);
          checkpoint(events, 'second');
          // hs:disable-next-line HS-1163
          const registrationsAfterClear = tracker.calls;
          events.push('caller');
          fireTimerPump(tracker);

          ht_return([
            ht_testResult(initialRegistrations, 1, 'first async result installs one scheduler pump'),
            ht_testResult(registrationsAfterClear, 2, 'next async enqueue restores a cleared scheduler pump'),
            ht_testResult(events.join(','), 'caller,first,second', 'restored pump drains work queued before and after the clear'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('observes immediate, pending and forwarded rejections without running catch inline', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function failNow(message: string) {
          throw new Error(message);
        }

        async function failLater() {
          await 0;
          throw new Error('later');
        }

        async function observe(result: Promise<void>, events: string[]) {
          try {
            await result;
          } catch (error) {
            events.push((error as Error).message);
          }
        }

        function _main() {
          hs_native_roku(\`GetGlobalAA().__hsAsyncDebug = true\`);
          const events: string[] = [];
          const immediate = failNow('immediate') as Promise<void> & { __hsObserved: boolean };
          observe(immediate, events);
          observe(failLater(), events);
          observe(failNow('forwarded').then(), events);
          events.push('caller');
          const observed = immediate.__hsObserved;
          ht_asyncDrain();
          ht_return([
            ht_testResult(events.join(','), 'caller,immediate,later,forwarded', 'catch receives each reason in FIFO order after the caller'),
            ht_testResult(observed, true, 'await observes an already rejected result before the debug check'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expect(suite.result.output).not.toContain('possible unhandled rejection');
    expectAllPass(suite);
  });

  it('tracks forwarded rejection observers and leaves reporting off by default', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        async function fails() {
          await 0;
          throw new Error('handled');
        }

        function _main() {
          const events: string[] = [];
          const root: any = fails();
          // hs:disable-next-line HS-1163
          const rootBeforeThen = root.__hsObserved;
          // hs:disable-next-line HS-1163
          const forwarded: any = root.then();
          // hs:disable-next-line HS-1163
          const rootAfterThen = root.__hsObserved;
          // hs:disable-next-line HS-1163
          const childBeforeCatch = forwarded.__hsObserved;
          // hs:disable-next-line HS-1163
          forwarded.catch((error) => { events.push(error.message); });
          // hs:disable-next-line HS-1163
          const childAfterCatch = forwarded.__hsObserved;
          const unobserved = fails() as Promise<void> & { __hsUnhandledCheckQueued: boolean };
          ht_asyncDrain();
          ht_return([
            ht_testResult(unobserved.__hsUnhandledCheckQueued, false, 'debug checks are off by default'),
            ht_testResult(rootBeforeThen, false, 'async result starts unobserved'),
            ht_testResult(rootAfterThen, true, 'then observes the parent rejection through forwarding'),
            ht_testResult(childBeforeCatch, false, 'forwarding child remains responsible for the rejection'),
            ht_testResult(childAfterCatch, true, 'catch observes the forwarding child'),
            ht_testResult(events.join(','), 'handled', 'forwarded catch receives the queued rejection'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expect(suite.result.output).not.toContain('possible unhandled rejection');
    expectAllPass(suite);
  });

  it('transfers debug-mode unhandled rejection checks to unobserved children', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function enableAsyncDebug() {
          hs_native_roku(\`GetGlobalAA().__hsAsyncDebug = true\`);
        }

        async function failsAfterAwait(message: string) {
          await 0;
          throw new Error(message);
        }

        async function failsWithoutAwait() {
          throw new Error('fast');
          return 'never';
        }

        function _main() {
          enableAsyncDebug();
          const events: string[] = [];

          const forwardingRoot: any = failsAfterAwait('forwarded');
          // hs:disable-next-line HS-1163
          const unobservedChild: any = forwardingRoot.then();

          const observedRoot: any = failsAfterAwait('caught');
          // hs:disable-next-line HS-1163
          const observedChild: any = observedRoot.then();
          // hs:disable-next-line HS-1163
          observedChild.catch((error) => { events.push(error.message); });

          const fastRoot: any = failsWithoutAwait();
          // hs:disable-next-line HS-1163
          fastRoot.catch((error) => { events.push(error.message); });

          ht_asyncDrain();
          ht_asyncDrain();
          ht_return([
            // hs:disable-next-line HS-1163
            ht_testResult(forwardingRoot.__hsUnhandledReported, false, 'observed parent does not report its forwarded rejection'),
            // hs:disable-next-line HS-1163
            ht_testResult(unobservedChild.__hsUnhandledReported, true, 'unobserved forwarding child reports at the checkpoint'),
            // hs:disable-next-line HS-1163
            ht_testResult(observedRoot.__hsUnhandledReported, false, 'observed chained parent is not reported'),
            // hs:disable-next-line HS-1163
            ht_testResult(observedChild.__hsUnhandledReported, false, 'caught forwarding child is not reported'),
            // hs:disable-next-line HS-1163
            ht_testResult(fastRoot.__hsUnhandledReported, false, 'synchronous catch suppresses no-await rejection reporting'),
            ht_testResult(events.join(','), 'fast,caught', 'observed catches receive queued rejections'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expect(String(suite.result.output).match(/possible unhandled rejection/g)).toHaveLength(1);
    expectAllPass(suite);
  });
});
