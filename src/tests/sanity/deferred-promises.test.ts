import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const deferredOptions = { transpileOptions: { deferPromiseCallbacks: true, enableAsyncAwait: false } };

function promises() {
  return new HsTestFile('source/promises.ts', readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8'));
}

async function runCase(body: string) {
  const suite = await transpileAndRunBrs([
    promises(),
    new HsTestFile('source/main.ts', `
      // hs:no-module
      import { HsPromise } from './promises';
      function _main() { ${body} }
    `),
  ], undefined, true, undefined, false, deferredOptions);
  expect(suite.result.returnValue.length).toBeGreaterThan(0);
}

describe('deferred promises', () => {
  it('sanity: runs the executor immediately and fulfillment handlers after the caller', async () => {
    const suite = await transpileAndRunBrs([
      promises(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function _main() {
          const events: string[] = [];
          const state = { ready: false };
          const promise = new Promise<void>((resolve) => {
            events.push('executor');
            resolve();
            events.push('resolved');
          });
          promise.then(() => {
            state.ready = true;
            events.push('then');
          });
          const before = state.ready;
          events.push('caller');
          const beforeEvents = events.join(',');
          ht_asyncDrain();
          ht_return([
            ht_testResult(before, false, 'fulfilled callback never runs inline'),
            ht_testResult(beforeEvents, 'executor,resolved,caller', 'executor remains synchronous'),
            ht_testResult(state.ready, true, 'callback runs at the deferred checkpoint'),
            ht_testResult(events.join(','), 'executor,resolved,caller,then', 'caller precedes fulfillment'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, deferredOptions);
    expect(suite.result.returnValue).toHaveLength(4);
  });

  it('sanity: drains a long chain with one non-repeating timer and leaves no idle timer', async () => {
    await runCase(`
      hs_native_roku(\`
        tracker = { calls: 0, callback: invalid, repeat: invalid }
        timerService = {
          tracker: tracker
          timers: {}
          setTimer: function(callback, delay, repeat)
            m.tracker.calls++
            m.tracker.callback = callback
            m.tracker.repeat = repeat
            id = m.tracker.calls
            m.timers[id.toStr().trim()] = callback
            return id
          end function
        }
        GetGlobalAA().__hs_container = { timerService: timerService }
      \`);
      const state = { total: 0 };
      let chain = Promise.resolve(0);
      for (let i = 0; i < 2000; i++) {
        chain = chain.then(value => value + 1);
      }
      chain.then(value => { state.total = value; });
      const before = state.total;
      hs_native_roku(\`
        callback = tracker.callback
        tracker.callback = invalid
        timerService.timers = {}
        hs_closure_call(callback, invalid, [])
        firstCalls = tracker.calls
        firstRepeat = tracker.repeat
      \`);
      const after = state.total;
      Promise.resolve(4).then(value => { state.total = value; });
      hs_native_roku(\`
        secondCalls = tracker.calls
        callback = tracker.callback
        tracker.callback = invalid
        timerService.timers = {}
        hs_closure_call(callback, invalid, [])
      \`);
      ht_return([
        ht_testResult(before, 0, 'long chain is deferred'),
        ht_testResult(after, 2000, 'long chain completes without recursive settlement'),
        ht_testResult(firstCalls, 1, 'one timer services all chained reactions'),
        ht_testResult(firstRepeat, false, 'drain has no repeating idle timer'),
        ht_testResult(secondCalls, 2, 'a later burst schedules one new wake-up'),
        ht_testResult(state.total, 4, 'later burst also completes'),
      ]);
    `);
  });

  it('sanity: prints foo before a b c and preserves FIFO for sibling and nested handlers', async () => {
    await runCase(`
      const events: string[] = [];
      Promise.resolve().then(() => { events.push('a'); })
        .then(() => { events.push('b'); })
        .then(() => { events.push('c'); });
      events.push('foo');
      const before = events.join(',');
      ht_asyncDrain();
      const chain = events.join(',');
      const nested: string[] = [];
      const root = HsPromise.resolve();
      root.then(() => {
        nested.push('first');
        root.then(() => { nested.push('nested'); });
        ht_asyncDrain();
        nested.push('first-end');
      }).then(() => { nested.push('child'); });
      root.then(() => { nested.push('sibling'); });
      ht_asyncDrain();
      ht_return([
        ht_testResult(before, 'foo', 'all then callbacks are deferred'),
        ht_testResult(chain, 'foo,a,b,c', 'chain matches JavaScript ordering'),
        ht_testResult(nested.join(','), 'first,first-end,sibling,nested,child', 'nested enqueue is FIFO and cannot reenter the drain'),
      ]);
    `);
  });

  it('sanity: defers pending resolution, rejects once, and continues after a thrown handler', async () => {
    await runCase(`
      const events: string[] = [];
      const pending = new HsPromise<number>();
      pending.then(value => { events.push('value:' + value); });
      pending.resolve(7);
      events.push('after-resolve');
      pending.reject('ignored');
      pending.resolve(9);
      const before = events.join(',');
      Promise.reject('failure').catch(reason => {
        // hs:disable-next-line HS-1163
        events.push('caught:' + reason);
        return 12;
      }).then(value => { events.push('recovered:' + value); });
      Promise.resolve().then(() => { throw new Error('thrown'); })
        // hs:disable-next-line HS-1163
        .catch(error => { events.push('caught:' + error.message); });
      HsPromise.resolve('kept').finally(() => { events.push('finally'); })
        .then(value => { events.push(value); });
      ht_asyncDrain();
      ht_return([
        ht_testResult(before, 'after-resolve', 'resolving a pending promise does not call its listeners'),
        ht_testResult(events.join(','), 'after-resolve,value:7,caught:failure,finally,recovered:12,caught:thrown,kept', 'first settlement wins and failures do not interrupt other jobs'),
      ]);
    `);
  });

  it('sanity: adopts returned pending promises and rejects self-resolution without blocking siblings', async () => {
    await runCase(`
      const events: string[] = [];
      const pending = new HsPromise<number>();
      const adopted = HsPromise.resolve().then(() => pending);
      adopted.then(value => { events.push('adopted:' + value); });
      const root = new HsPromise<any>();
      root.catch((error: Error) => { events.push(error.message); });
      root.resolve(root);
      Promise.resolve(5).then(value => { events.push('healthy:' + value); });
      ht_asyncDrain();
      const before = events.join(',');
      pending.resolve(42);
      const beforeSecondDrain = events.join(',');
      ht_asyncDrain();
      ht_return([
        ht_testResult(before, 'TypeError: Promise cannot resolve itself,healthy:5', 'self-resolution rejects while unrelated jobs continue'),
        ht_testResult(beforeSecondDrain, before, 'adoption does not resume inline'),
        ht_testResult(events.join(','), 'TypeError: Promise cannot resolve itself,healthy:5,adopted:42', 'returned pending promise controls the child result'),
        ht_testResult(adopted instanceof HsPromise, true, 'queued promises preserve framework class identity'),
      ]);
    `);
  });

  it('sanity: defers subclass settlement and keeps callbacks attached after settlement queued', async () => {
    const suite = await transpileAndRunBrs([
      promises(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        class DevicePromise extends HsPromise<number> {
          deliver(value: number) { this.resolve(value); }
        }
        function _main() {
          const events: string[] = [];
          const source = new DevicePromise();
          source.then(value => { events.push('early:' + value); });
          source.deliver(3);
          source.then(value => { events.push('late:' + value); });
          events.push('caller');
          const before = events.join(',');
          ht_asyncDrain();
          ht_return([
            ht_testResult(before, 'caller', 'subclass and late handlers are deferred'),
            ht_testResult(events.join(','), 'caller,early:3,late:3', 'subclasses preserve ordered settlement'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, deferredOptions);
    expect(suite.result.returnValue).toHaveLength(2);
  });

  it('sanity: leaves ordinary promises synchronous when the option is disabled', async () => {
    const suite = await transpileAndRunBrs([
      promises(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        function _main() {
          const state = { ready: false };
          HsPromise.resolve().then(() => { state.ready = true; });
          ht_return([ht_testResult(state.ready, true, 'legacy timing remains opt-in compatible')]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { deferPromiseCallbacks: false, enableAsyncAwait: false } });
    expect(suite.result.returnValue).toHaveLength(1);
  });

  it('sanity: queues adoption of returned fulfilled promises behind sibling reactions', async () => {
    await runCase(`
      const events: string[] = [];
      HsPromise.resolve().then(() => HsPromise.resolve()).then(() => { events.push('outer'); });
      HsPromise.resolve().then(() => { events.push('1'); })
        .then(() => { events.push('2'); })
        .then(() => { events.push('3'); });
      ht_asyncDrain();
      ht_return([ht_testResult(events.join(','), '1,2,3,outer', 'promise adoption retains JavaScript queue ordering')]);
    `);
  });

  it('sanity: releases bound resolver and late-handler contexts after settlement', async () => {
    await runCase(`
      const pending = new HsPromise<number>();
      const resolve = pending.resolve.bind(pending);
      resolve(7);
      // Inspect private fields on the generated Roku promise shells.
      // hs:disable HS-1163
      const first = (pending as any).__hsClosureInstance === undefined;
      resolve(9);
      const repeated = (pending as any).__hsClosureInstance === undefined;
      const reject = pending.reject.bind(pending);
      reject('ignored');
      const ignored = (pending as any).__hsClosureInstance === undefined;
      const lateThen = pending.then.bind(pending);
      lateThen(() => undefined);
      const late = (pending as any).__hsClosureInstance === undefined;
      const rejected = new HsPromise<number>();
      const rejectFirst = rejected.reject.bind(rejected);
      rejectFirst('error');
      const rejectedReleased = (rejected as any).__hsClosureInstance === undefined;
      // hs:enable HS-1163
      ht_asyncDrain();
      ht_return([
        ht_testResult(first, true, 'fulfilled promise releases bound resolver'),
        ht_testResult(repeated, true, 'ignored repeated resolve releases bound resolver'),
        ht_testResult(ignored, true, 'ignored rejection releases bound resolver'),
        ht_testResult(late, true, 'settled then releases its bound closure'),
        ht_testResult(rejectedReleased, true, 'rejected promise releases bound resolver'),
      ]);
    `);
  });

  it('sanity: defers foreign thenable adoption and settles at its resolver call', async () => {
    await runCase(`
      const events: string[] = [];
      hs_native_roku(\`
        thenable = {
          events: events
          then: function(resolve, reject)
            m.events.push("thenable")
            hs_closure_call(resolve, invalid, [7])
            hs_closure_call(reject, invalid, ["ignored"])
          end function
        }
      \`);
      const adopted = new HsPromise<number>();
      adopted.resolve(thenable);
      adopted.then(value => { events.push('value:' + value); });
      Promise.resolve().then(() => { events.push('sibling'); })
        .then(() => { events.push('child'); });
      events.push('caller');
      const before = events.join(',');
      ht_asyncDrain();
      ht_return([
        ht_testResult(before, 'caller', 'thenable subscription never runs inline'),
        ht_testResult(events.join(','), 'caller,thenable,sibling,value:7,child', 'thenable resolver queues reactions without another settlement job'),
      ]);
    `);
  });

  it('sanity: captures a thenable method before callers replace or delete it', async () => {
    await runCase(`
      hs_native_roku(\`
        thenable = {
          value: 1
          then: function(resolve, reject)
            hs_closure_call(resolve, invalid, [m.value])
          end function
        }
      \`);
      const state = { first: 0, second: 0 };
      const first = new HsPromise<number>();
      first.resolve(thenable);
      first.then(value => { state.first = value; });
      hs_native_roku(\`
        thenable.then = function(resolve, reject)
          hs_closure_call(resolve, invalid, [2])
        end function
      \`);
      const second = new HsPromise<number>();
      second.resolve(thenable);
      second.then(value => { state.second = value; });
      hs_native_roku(\`thenable.Delete("then")\`);
      ht_asyncDrain();
      ht_return([
        ht_testResult(state.first, 1, 'original method and receiver survive replacement'),
        ht_testResult(state.second, 2, 'selected method survives deletion'),
      ]);
    `);
  });
});
