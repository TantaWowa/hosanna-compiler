import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

// Test-local promise module. The shared stub (src/tests/closures/promises-stub.ts)
// intentionally lacks static methods, and the global `Promise` identifier is remapped
// by the transpiler to the HsPromise class via reflection
// (hs_getStaticMemberByClassName("HsPromise", ...)), so this copy of the stub ADDS
// static resolve/reject/all/race modeled on hosanna-ui Promises.ts. Do not fold these
// back into the shared stub; other suites rely on it as-is.
const PROMISES_WITH_STATICS = `
// Define the ITickable interface for any object that needs ticking
export interface ITickable extends IHsIdentifiable {
  _tick(delta: number): void;
}
export interface IHsIdentifiable {
  id: string;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ISGROMessagePort extends ISGIMessagePort { }

export interface ISGIMessagePort {
  GetMessage(): any;
  PeekMessage(): any;
  WaitMessage(timeout: number): any;
}

export class TimerService implements ITickable {
  id: string;
  private tickables: ITickable[] = [];

  registerTickable(tickable: ITickable) {
    this.tickables.push(tickable);
  }

  unregisterTickable(tickable: ITickable) {
    this.tickables = this.tickables.filter((t) => t !== tickable);
  }

  _tick(delta: number) {
    for (const tickable of this.tickables) {
      tickable._tick(delta);
    }
  }
}

enum PromiseState {
  Pending = 'pending',
  Fulfilled = 'fulfilled',
  Rejected = 'rejected',
}

let promiseId = 0;

export class HsPromise<T> {
  protected state: PromiseState = PromiseState.Pending;
  protected value: T | null = null;
  protected reason: any = null;
  protected onFulfilledCallbacks: Array<(value: T) => void> = [];
  protected onRejectedCallbacks: Array<(reason: any) => void> = [];

  constructor(
    executor?: (
      resolve: (value: T) => void,
      reject: (reason: any) => void
    ) => void
  ) {
    if (executor) {
      try {
        const resolve = this.resolve.bind(this);
        const reject = this.reject.bind(this);
        executor(resolve, reject);
      } catch (error) {
        this.reject(error);
      }
    }
  }

  resolve(value: T): void {
    if (this.state !== PromiseState.Pending) return;
    this.state = PromiseState.Fulfilled;
    this.value = value;
    for (const callback of this.onFulfilledCallbacks) {
      callback(value);
    }
  }

  reject(reason: any) {
    if (this.state !== PromiseState.Pending) return;
    this.state = PromiseState.Rejected;
    this.reason = reason;
    for (const callback of this.onRejectedCallbacks) {
      callback(reason);
    }
  }

  then<TResult>(
    onFulfilled?: (value: T) => TResult | HsPromise<TResult>,
    onRejected?: (reason: any) => TResult | HsPromise<TResult>
  ): HsPromise<TResult> {
    return new HsPromise<TResult>((resolve, reject) => {
      const handleFulfilled = (value: T) => {
        try {
          const result = onFulfilled
            ? onFulfilled(value)
            : (value as unknown as TResult);
          if (result instanceof HsPromise) {
            result.then(resolve, reject);
          } else {
            resolve(result);
          }
        } catch (error) {
          reject(error);
        }
      };

      const handleRejected = (reason: any) => {
        try {
          if (onRejected) {
            const result = onRejected(reason);
            if (result instanceof HsPromise) {
              result.then(resolve, reject);
            } else {
              resolve(result);
            }
          } else {
            reject(reason);
          }
        } catch (error) {
          reject(error);
        }
      };

      if (this.state === PromiseState.Fulfilled) {
        handleFulfilled(this.value!);
      } else if (this.state === PromiseState.Rejected) {
        handleRejected(this.reason);
      } else {
        this.onFulfilledCallbacks.push(handleFulfilled);
        this.onRejectedCallbacks.push(handleRejected);
      }
    });
  }

  catch(onRejected?: (reason: any) => T | HsPromise<T>): HsPromise<T> {
    return this.then(undefined, onRejected);
  }

  finally(callback: () => void) {
    return this.then(
      (value) => {
        callback();
        return value;
      },
      (reason) => {
        callback();
        throw reason;
      }
    );
  }

  static resolve(value?: any): HsPromise<any> {
    if (value instanceof HsPromise) {
      return value;
    }
    return new HsPromise<any>((resolve) => {
      resolve(value);
    });
  }

  static reject(reason?: any): HsPromise<any> {
    return new HsPromise<any>((resolveUnused, reject) => {
      reject(reason);
    });
  }

  static all(values: any[]): HsPromise<any[]> {
    return new HsPromise<any[]>((resolve, reject) => {
      if (values.length === 0) {
        resolve([]);
        return;
      }
      const results: any[] = [];
      const counter = { completed: 0 };
      const total = values.length;
      for (const [index, item] of values.entries()) {
        const promise = HsPromise.resolve(item);
        promise.then(
          (v: any) => {
            results[index] = v;
            counter.completed += 1;
            if (counter.completed === total) {
              resolve(results);
            }
          },
          (reason: any) => {
            reject(reason);
          }
        );
      }
    });
  }

  static race(values: any[]): HsPromise<any> {
    return new HsPromise<any>((resolve, reject) => {
      for (const item of values) {
        const promise = HsPromise.resolve(item);
        promise.then(
          (v: any) => {
            resolve(v);
          },
          (reason: any) => {
            reject(reason);
          }
        );
      }
    });
  }
}

export class PortPromise<T> extends HsPromise<T> implements ITickable {
  protected port: ISGROMessagePort;

  id = '';

  timerService = new TimerService();

  constructor(port: ISGROMessagePort) {
    // Call super with an executor that does not use \`this\`
    super();
    promiseId++;
    this.id = 'PortPromise-' + promiseId;
    this.port = port;
    this.timerService.registerTickable(this);
  }

  // Use \`internalResolve\` to resolve the promise when needed
  _tick() {
    const message = this.port.GetMessage();
    if (message) {
      this.timerService.unregisterTickable(this); // Stop ticking once resolved
      this.resolve(message);
    }
  }
}

// Helper function for creating a PortPromise
export function createPortPromise<T>(port: ISGROMessagePort): PortPromise<T> {
  return new PortPromise(port);
}
`;

function getPromisesWithStaticsCode() {
  return new HsTestFile('source/promises.ts', PROMISES_WITH_STATICS);
}

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

describe('async/await: Promise statics, PortPromise ticking and caller-side chains', async () => {
  it('await Promise.all / Promise.race / Promise.resolve over mixed sources (tier-1 item 8, resolve paths)', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesWithStaticsCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function addOne(v: number) {
          const bump = await 1;
          return v + bump;
        }

        function plain(v: number) {
          return new HsPromise<number>((resolve) => resolve(v));
        }

        async function gather() {
          const all = await Promise.all([addOne(1), plain(10), 7]);
          return '' + all[0] + ':' + all[1] + ':' + all[2];
        }

        async function fastest() {
          const winner = await Promise.race([plain(42), addOne(100)]);
          return winner;
        }

        async function direct() {
          const v = await Promise.resolve('solo');
          const unwrapped = await Promise.resolve(plain(5));
          return v + ':' + unwrapped;
        }

        function _main() {
          const out = { all: '', race: -1, direct: '' };
          gather().then((v) => { out.all = v; });
          fastest().then((v) => { out.race = v; });
          direct().then((v) => { out.direct = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.all, '2:10:7', 'Promise.all preserves order across async results, plain promises and raw values'),
            ht_testResult(out.race, 42, 'Promise.race settles with the first resolved entry'),
            ht_testResult(out.direct, 'solo:5', 'Promise.resolve wraps values and passes existing promises through'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('awaited Promise.reject and rejecting Promise.all/race entries route to catch', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesWithStaticsCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function plainResolved(v: number) {
          return new HsPromise<number>((resolve) => resolve(v));
        }

        async function failSoon(msg: string) {
          const pre = await 'x';
          throw new Error(msg);
          return 0;
        }

        async function rejectsDirect() {
          try {
            const v = await Promise.reject(new Error('nope'));
            return 'bad:' + v;
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'caught:' + e.message;
          }
        }

        async function allRejects() {
          try {
            const [first] = await Promise.all([plainResolved(1), failSoon('all-fail')]);
            return 'bad:' + first;
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'caught:' + e.message;
          }
        }

        async function raceRejects() {
          try {
            const r = await Promise.race([Promise.reject(new Error('race-fail')), plainResolved(9)]);
            return 'bad:' + r;
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return 'caught:' + e.message;
          }
        }

        function _main() {
          const out = { direct: '', all: '', race: '' };
          rejectsDirect().then((v) => { out.direct = v; });
          allRejects().then((v) => { out.all = v; });
          raceRejects().then((v) => { out.race = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.direct, 'caught:nope', 'awaited Promise.reject routes to the catch region'),
            ht_testResult(out.all, 'caught:all-fail', 'Promise.all rejects with the first failing entry reason'),
            ht_testResult(out.race, 'caught:race-fail', 'Promise.race adopts the first rejection'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('Promise.all / Promise.race over genuinely PENDING deferreds suspend and resume', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesWithStaticsCode(),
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

        async function waitAll(holder: Deferred) {
          const [late, immediate] = await Promise.all([makeDeferred(holder), 'now']);
          const capture = () => late + '|' + immediate;
          await 0;
          return capture();
        }

        async function waitRace(holder: Deferred) {
          const r = await Promise.race([makeDeferred(holder)]);
          return 'first:' + r;
        }

        function _main() {
          const out = { all: '', allEarly: '', allAfterResolve: '', race: '', raceEarly: '', raceAfterResolve: '' };
          const d1: Deferred = { resolve: undefined, reject: undefined };
          const d2: Deferred = { resolve: undefined, reject: undefined };
          waitAll(d1).then((v) => { out.all = v; });
          waitRace(d2).then((v) => { out.race = v; });
          out.allEarly = out.all === '' ? 'pending' : 'settled';
          out.raceEarly = out.race === '' ? 'pending' : 'settled';
          d1.resolve('late-all');
          out.allAfterResolve = out.all === '' ? 'pending' : 'settled';
          d2.resolve('late-race');
          out.raceAfterResolve = out.race === '' ? 'pending' : 'settled';
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.allEarly, 'pending', 'Promise.all with a pending entry suspends the async function'),
            ht_testResult(out.allAfterResolve, 'pending', 'resolving a Promise.all entry does not resume the result inline'),
            ht_testResult(out.all, 'late-all|now', 'late resolve completes Promise.all with ordered results'),
            ht_testResult(out.raceEarly, 'pending', 'Promise.race with only pending entries suspends'),
            ht_testResult(out.raceAfterResolve, 'pending', 'resolving a Promise.race entry does not resume the result inline'),
            ht_testResult(out.race, 'first:late-race', 'late resolve settles the awaited Promise.race'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // KNOWN PRODUCT BUG (left failing intentionally): PortPromise._tick() declares ZERO
  // params (verbatim from promises-stub.ts and production hosanna-ui Promises.ts), but
  // TimerService._tick(delta) invokes tickable._tick(delta) with ONE argument. That is
  // legal TypeScript/JavaScript (extra call arguments are ignored), but the transpiler
  // emits the method with its exact declared arity and the call site with the call-site
  // arity, so BrightScript crashes with:
  //   "Type Mismatch: $anon accepts at most 0 argument(s), but received 1"
  // See src/emitter/FunctionManager.ts:37 (param emission) - there is neither arity
  // padding nor a diagnostic for implementations narrower than their interface method.
  it('awaited PortPromise is resolved by TimerService._tick draining a fake port (tier-3 item 29)', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesWithStaticsCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise, PortPromise, createPortPromise, ISGROMessagePort } from './promises';

        // ISGROMessagePort declares METHODS, so the fake port must be a class
        // instance (arrow-function properties on an object literal are rejected
        // by design with ArrowAssignedToMethodSignatureMember).
        class FakePort implements ISGROMessagePort {
          msg = '';

          GetMessage(): any {
            const current = this.msg;
            this.msg = '';
            if (current === '') {
              return undefined;
            }
            return current;
          }

          PeekMessage(): any {
            if (this.msg === '') {
              return undefined;
            }
            return this.msg;
          }

          WaitMessage(timeout: number): any {
            return undefined;
          }
        }

        async function waitForPort(pp: PortPromise<string>) {
          const msg = await pp;
          return 'got:' + msg;
        }

        function _main() {
          const out = { value: '', beforeTick: '', afterEmptyTick: '', afterMessageTick: '' };
          const port = new FakePort();
          const pp = createPortPromise<string>(port);
          waitForPort(pp).then((v) => { out.value = v; });
          out.beforeTick = out.value === '' ? 'pending' : 'settled';
          pp.timerService._tick(0);
          out.afterEmptyTick = out.value === '' ? 'pending' : 'settled';
          port.msg = 'port-message';
          pp.timerService._tick(0);
          out.afterMessageTick = out.value === '' ? 'pending' : 'settled';
          port.msg = 'second-message';
          pp.timerService._tick(0);
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.beforeTick, 'pending', 'awaiting a PortPromise with no message suspends'),
            ht_testResult(out.afterEmptyTick, 'pending', 'a tick with an empty port keeps it pending'),
            ht_testResult(out.afterMessageTick, 'pending', 'a resolving timer tick does not resume the awaiter inline'),
            ht_testResult(out.value, 'got:port-message', 'TimerService tick delivers the port message to the awaiter'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Companion to the failing test above: drives PortPromise._tick() DIRECTLY (matching
  // its declared zero-arg signature) so the port-polling deferral mechanics of item 29
  // are still verified independently of the TimerService arity miscompile.
  it('awaited PortPromise resolves when _tick() is driven directly with matching arity', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesWithStaticsCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise, PortPromise, createPortPromise, ISGROMessagePort } from './promises';

        class FakePort implements ISGROMessagePort {
          msg = '';

          GetMessage(): any {
            const current = this.msg;
            this.msg = '';
            if (current === '') {
              return undefined;
            }
            return current;
          }

          PeekMessage(): any {
            if (this.msg === '') {
              return undefined;
            }
            return this.msg;
          }

          WaitMessage(timeout: number): any {
            return undefined;
          }
        }

        async function waitForPort(pp: PortPromise<string>) {
          const msg = await pp;
          return 'got:' + msg;
        }

        function _main() {
          const out = { value: '', beforeTick: '', afterEmptyTick: '', afterMessageTick: '' };
          const port = new FakePort();
          const pp = createPortPromise<string>(port);
          waitForPort(pp).then((v) => { out.value = v; });
          out.beforeTick = out.value === '' ? 'pending' : 'settled';
          pp._tick();
          out.afterEmptyTick = out.value === '' ? 'pending' : 'settled';
          port.msg = 'port-message';
          pp._tick();
          out.afterMessageTick = out.value === '' ? 'pending' : 'settled';
          port.msg = 'second-message';
          pp._tick();
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.beforeTick, 'pending', 'awaiting a PortPromise with no message suspends'),
            ht_testResult(out.afterEmptyTick, 'pending', 'a tick with an empty port keeps it pending'),
            ht_testResult(out.afterMessageTick, 'pending', 'a resolving direct tick does not resume the awaiter inline'),
            ht_testResult(out.value, 'got:port-message', 'a tick that drains a message resolves the awaited PortPromise once; later messages are ignored'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('caller-side .then().catch().finally() chains on async results, resolve and reject outcomes (tier-3 item 30)', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesWithStaticsCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function succeeds() {
          const v = await 'ok';
          return v;
        }

        async function fails() {
          const v = await 'x';
          throw new Error('boom');
          return v;
        }

        function _main() {
          const out = {
            okChain: '', okOrder: '', okFinallyRan: false,
            failChain: '', failOrder: '', failFinallyRan: false
          };

          succeeds()
            .then((v) => { out.okOrder = out.okOrder + 't'; return v + '!'; })
            .catch((e: any) => { out.okOrder = out.okOrder + 'c'; return 'recovered'; })
            .finally(() => { out.okOrder = out.okOrder + 'f'; out.okFinallyRan = true; })
            .then((v) => { out.okChain = v; });

          fails()
            .then((v) => { out.failOrder = out.failOrder + 't'; return v; })
            .finally(() => { out.failOrder = out.failOrder + 'f'; out.failFinallyRan = true; })
            // hs:disable-next-line HS-1163
            .catch((e: any) => { out.failOrder = out.failOrder + 'c'; return 'r:' + e.message; })
            .then((v) => { out.failChain = v; });

          ht_asyncDrain();
          ht_return([
            ht_testResult(out.okChain, 'ok!', 'then transforms the resolved value and finally passes it through'),
            ht_testResult(out.okOrder, 'tf', 'resolve outcome runs then and finally, skipping catch'),
            ht_testResult(out.okFinallyRan, true, 'finally runs on the resolve path'),
            ht_testResult(out.failChain, 'r:boom', 'catch after finally still receives the original rejection reason'),
            ht_testResult(out.failOrder, 'fc', 'reject outcome skips then, runs finally then catch'),
            ht_testResult(out.failFinallyRan, true, 'finally runs on the reject path'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
