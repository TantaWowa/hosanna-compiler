import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

// TypeScript lets an implementation declare FEWER parameters than the
// interface/base method it satisfies (JS ignores extra call arguments), but
// BrightScript enforces exact arity - so emitted methods are padded with
// `__hsArityPadN = invalid` params up to the widest signature they implement.
// The motivating production shape: ITickable._tick(delta) implemented by
// PortPromise._tick() and called by TimerService as tickable._tick(delta).
describe('interface/override method arity padding', async () => {
  it('a zero-param implementation of a one-param interface method survives interface dispatch', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface ITickable {
          _tick(delta: number): void;
        }

        class Poller implements ITickable {
          ticks = 0;
          _tick() {
            this.ticks = this.ticks + 1;
          }
        }

        function driveAll(tickables: ITickable[], delta: number) {
          for (const t of tickables) {
            t._tick(delta);
          }
        }

        function _main() {
          const p = new Poller();
          driveAll([p], 16);
          driveAll([p], 16);
          p._tick();
          ht_return([
            ht_testResult(p.ticks, 3, 'interface-arity calls AND narrow direct calls both work'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('an implementation using SOME of the interface params ignores the rest', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IHandler {
          handle(name: string, payload: number, source: string): string;
        }

        class NameOnlyHandler implements IHandler {
          handle(name: string) {
            return 'n:' + name;
          }
        }

        function dispatch(h: IHandler) {
          return h.handle('evt', 42, 'remote');
        }

        function _main() {
          ht_return([
            ht_testResult(dispatch(new NameOnlyHandler()), 'n:evt', 'one-of-three param implementation'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('a subclass override narrower than the base method survives base-typed dispatch', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class Base {
          fire(a: number, b: number) {
            return a + b;
          }
        }

        class Narrow extends Base {
          fire(a: number) {
            return a * 10;
          }
        }

        function runThroughBase(x: Base) {
          return x.fire(3, 4);
        }

        function _main() {
          ht_return([
            ht_testResult(runThroughBase(new Base()), 7, 'base behavior unchanged'),
            ht_testResult(runThroughBase(new Narrow()), 30, 'narrow override called with base arity'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('inherited interface members (extends chains) are considered for padding', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface INamed {
          describe(prefix: string, verbose: boolean): string;
        }
        interface IWidget extends INamed {
          id: string;
        }

        class Widget implements IWidget {
          id = 'w1';
          describe() {
            return 'widget:' + this.id;
          }
        }

        function describeIt(w: IWidget) {
          return w.describe('x', true);
        }

        function _main() {
          ht_return([
            ht_testResult(describeIt(new Widget()), 'widget:w1', 'padding resolved through interface extends'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
