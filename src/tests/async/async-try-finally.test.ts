import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };
const ASYNC_OFF: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: false } };
const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');

async function compareTrace(source: string, expected: string[]) {
  const events: string[] = [];
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  runInNewContext(js + '\ndriveCase(events);', { events });
  await new Promise(resolve => setImmediate(resolve));
  expect(events).toEqual(expected);

  const suite = await transpileAndRunBrs([
    new HsTestFile('source/promises.ts', promises),
    new HsTestFile('source/main.ts', `
      // hs:no-module
      import { HsPromise } from './promises';
      ${source}
      function _main() {
        const events: string[] = [];
        driveCase(events);
        ht_asyncDrain();
        ht_return(events);
      }
    `),
  ], events, true, undefined, false, ASYNC_ON);
  expect(suite.result.returnValue).toEqual(events);
}

describe('async/await: preserve synchronous finally around awaited operations', () => {
  it('runs cleanup once before settlement for immediate, delayed, throwing and rejected results', async () => {
    await compareTrace(`
      function load(input: any, events: string[], label: string, throwBefore: boolean, throwAfter: boolean) {
        const exec = async () => {
          events.push('enter:' + label);
          try {
            if (throwBefore) {
              throw new Error('sync-before');
            }
            const v = await input;
            if (throwAfter) {
              throw new Error('sync-after');
            }
            return v;
          } finally {
            events.push('finally:' + label);
          }
        };
        return exec();
      }
      function driveCase(events: string[]) {
        let resolveDelayed!: (value: number) => void;
        let rejectDelayed!: (reason: any) => void;
        const delayedOk = new Promise<number>(resolve => { resolveDelayed = resolve; });
        const delayedFail = new Promise<number>((_, reject) => { rejectDelayed = reject; });

        load(7, events, 'imm', false, false).then(
          // hs:disable-next-line HS-1163
          v => { events.push('ok:imm:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:imm:' + e); },
        );
        load(Promise.resolve(11), events, 'resolved', false, false).then(
          // hs:disable-next-line HS-1163
          v => { events.push('ok:resolved:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:resolved:' + e); },
        );
        load(delayedOk, events, 'delayed-ok', false, false).then(
          // hs:disable-next-line HS-1163
          v => { events.push('ok:delayed-ok:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:delayed-ok:' + e); },
        );
        load(delayedFail, events, 'delayed-fail', false, false).then(
          // hs:disable-next-line HS-1163
          v => { events.push('ok:delayed-fail:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:delayed-fail:' + e.message); },
        );
        load(1, events, 'throw-before', true, false).then(
          // hs:disable-next-line HS-1163
          v => { events.push('ok:throw-before:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:throw-before:' + e.message); },
        );
        load(1, events, 'throw-after', false, true).then(
          // hs:disable-next-line HS-1163
          v => { events.push('ok:throw-after:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:throw-after:' + e.message); },
        );

        const settle = async () => {
          await 0;
          await 0;
          events.push('before-settle-delayed');
          resolveDelayed(23);
          rejectDelayed(new Error('late-boom'));
        };
        settle();
        events.push('caller');
      }
    `, [
      'enter:imm',
      'enter:resolved',
      'enter:delayed-ok',
      'enter:delayed-fail',
      'enter:throw-before',
      'finally:throw-before',
      'enter:throw-after',
      'caller',
      'finally:imm',
      'finally:resolved',
      'err:throw-before:sync-before',
      'finally:throw-after',
      'ok:imm:7',
      'ok:resolved:11',
      'err:throw-after:sync-after',
      'before-settle-delayed',
      'finally:delayed-ok',
      'finally:delayed-fail',
      'ok:delayed-ok:23',
      'err:delayed-fail:late-boom',
    ]);
  });

  it('compiles the exact return-await try/finally reproducer and matches TypeScript', async () => {
    await compareTrace(`
      async function load(n: any, events: string[]) {
        try {
          return await n;
        } finally {
          events.push('end');
        }
      }
      function driveCase(events: string[]) {
        let resolveGate!: (value: number) => void;
        const pending = new Promise<number>(resolve => { resolveGate = resolve; });
        // hs:disable-next-line HS-1163
        load(42, events).then(v => { events.push('v1:' + v); });
        // hs:disable-next-line HS-1163
        load(pending, events).then(v => { events.push('v2:' + v); });
        const driver = async () => {
          await 0;
          await 0;
          events.push('releasing');
          resolveGate(99);
        };
        driver();
        events.push('sync');
      }
    `, [
      'sync',
      'end',
      'v1:42',
      'releasing',
      'end',
      'v2:99',
    ]);
  });

  it('preserves non-Error rejection reasons (string, number, boolean, undefined) through finally', async () => {
    await compareTrace(`
      async function load(p: Promise<any>, events: string[], label: string) {
        try {
          return await p;
        } finally {
          events.push('fin:' + label);
        }
      }
      function driveCase(events: string[]) {
        load(Promise.reject('str-err'), events, 'str').then(
          () => { events.push('bad:str'); },
          // hs:disable-next-line HS-1163
          r => { events.push('rej:str:' + r); },
        );
        load(Promise.reject(404), events, 'num').then(
          () => { events.push('bad:num'); },
          // hs:disable-next-line HS-1163
          r => { events.push('rej:num:' + r); },
        );
        load(Promise.reject(false), events, 'bool').then(
          () => { events.push('bad:bool'); },
          // hs:disable-next-line HS-1163
          r => { events.push('rej:bool:' + r); },
        );
        load(Promise.reject(undefined), events, 'undef').then(
          () => { events.push('bad:undef'); },
          r => { events.push('rej:undef:' + (r === undefined)); },
        );
      }
    `, [
      'fin:str',
      'fin:num',
      'fin:bool',
      'fin:undef',
      'rej:str:str-err',
      'rej:num:404',
      'rej:bool:false',
      'rej:undef:true',
    ]);
  });

  it('replaces original result or error when finally throws or returns', async () => {
    await compareTrace(`
      async function finallyThrowsOnReturn(n: number, events: string[]) {
        try {
          return await n;
        } finally {
          events.push('fin:throw-on-ret');
          throw new Error('cleanup-override-ret');
        }
      }
      async function finallyThrowsOnReject(events: string[]) {
        try {
          return await Promise.reject(new Error('orig-err'));
        } finally {
          events.push('fin:throw-on-rej');
          throw new Error('cleanup-override-rej');
        }
      }
      async function finallyReturnsOnReturn(n: number, events: string[]) {
        try {
          return await n;
        } finally {
          events.push('fin:ret-on-ret');
          return 999;
        }
      }
      async function finallyReturnsOnReject(events: string[]) {
        try {
          return await Promise.reject(new Error('orig-err'));
        } finally {
          events.push('fin:ret-on-rej');
          return 777;
        }
      }
      function driveCase(events: string[]) {
        finallyThrowsOnReturn(5, events).then(
          v => { events.push('ok1:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err1:' + e.message); },
        );
        finallyThrowsOnReject(events).then(
          v => { events.push('ok2:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err2:' + e.message); },
        );
        finallyReturnsOnReturn(5, events).then(
          v => { events.push('ok3:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err3:' + e.message); },
        );
        finallyReturnsOnReject(events).then(
          v => { events.push('ok4:' + v); },
          // hs:disable-next-line HS-1163
          e => { events.push('err4:' + e.message); },
        );
      }
    `, [
      'fin:throw-on-ret',
      'fin:throw-on-rej',
      'fin:ret-on-ret',
      'fin:ret-on-rej',
      'err1:cleanup-override-ret',
      'err2:cleanup-override-rej',
      'ok3:999',
      'ok4:777',
    ]);
  });

  it('handles try/catch/finally with awaits in try and catch, normal fallthrough, return and rethrow', async () => {
    await compareTrace(`
      async function tcf(p1: any, p2: any, mode: string, events: string[]) {
        let out = 'init';
        try {
          const v = await p1;
          // hs:disable-next-line HS-1163
          events.push('try:' + mode + ':' + v);
          if (mode === 'try-ret') {
            // hs:disable-next-line HS-1163
            return 'from-try:' + v;
          }
          // hs:disable-next-line HS-1163
          out = 'fall:' + v;
        } catch (e: any) {
          // hs:disable-next-line HS-1163
          events.push('catch:' + mode + ':' + e.message);
          if (mode === 'catch-rethrow') {
            // hs:disable-next-line HS-1163
            throw new Error('rethrown:' + e.message);
          }
          const recovered = await p2;
          // hs:disable-next-line HS-1163
          events.push('catch-resumed:' + mode + ':' + recovered);
          if (mode === 'catch-ret') {
            // hs:disable-next-line HS-1163
            return 'from-catch:' + recovered;
          }
          // hs:disable-next-line HS-1163
          out = 'recovered:' + recovered;
        } finally {
          events.push('finally:' + mode);
        }
        events.push('after:' + mode + ':' + out);
        return out;
      }
      function driveCase(events: string[]) {
        let resolveP2!: (v: string) => void;
        const delayedP2 = new Promise<string>(resolve => { resolveP2 = resolve; });

        tcf(10, 0, 'try-ret', events).then(v => { events.push('done:try-ret:' + v); });
        tcf(20, 0, 'try-fall', events).then(v => { events.push('done:try-fall:' + v); });
        tcf(Promise.reject(new Error('e1')), delayedP2, 'catch-ret', events).then(
          v => { events.push('done:catch-ret:' + v); },
        );
        tcf(Promise.reject(new Error('e2')), Promise.resolve('r2'), 'catch-fall', events).then(
          v => { events.push('done:catch-fall:' + v); },
        );
        tcf(Promise.reject(new Error('e3')), 0, 'catch-rethrow', events).then(
          () => { events.push('bad:catch-rethrow'); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:catch-rethrow:' + e.message); },
        );
        tcf(Promise.reject(new Error('e4')), Promise.reject(new Error('e4-inner')), 'catch-reject', events).then(
          () => { events.push('bad:catch-reject'); },
          // hs:disable-next-line HS-1163
          e => { events.push('err:catch-reject:' + e.message); },
        );

        const release = async () => {
          await 0;
          await 0;
          await 0;
          events.push('release-p2');
          resolveP2('late-r1');
        };
        release();
      }
    `, [
      'try:try-ret:10',
      'finally:try-ret',
      'try:try-fall:20',
      'finally:try-fall',
      'after:try-fall:fall:20',
      'catch:catch-ret:e1',
      'catch:catch-fall:e2',
      'catch:catch-rethrow:e3',
      'finally:catch-rethrow',
      'catch:catch-reject:e4',
      'done:try-ret:from-try:10',
      'done:try-fall:fall:20',
      'catch-resumed:catch-fall:r2',
      'finally:catch-fall',
      'after:catch-fall:recovered:r2',
      'err:catch-rethrow:rethrown:e3',
      'finally:catch-reject',
      'done:catch-fall:recovered:r2',
      'err:catch-reject:e4-inner',
      'release-p2',
      'catch-resumed:catch-ret:late-r1',
      'finally:catch-ret',
      'done:catch-ret:from-catch:late-r1',
    ]);
  });

  it('handles nested try/finally, atomic early returns, class methods and for-of break/continue', async () => {
    await compareTrace(`
      class Runner {
        prefix: string;
        constructor(prefix: string) {
          this.prefix = prefix;
        }
        async run(n: number, events: string[]) {
          try {
            const v = await n;
            let i = 0;
            while (i < 3) {
              if (i === 1) {
                return this.prefix + ':' + (v + i);
              }
              i = i + 1;
            }
            return 'unreachable';
          } finally {
            events.push('method-fin:' + this.prefix);
          }
        }
      }

      async function nested(events: string[]) {
        try {
          try {
            try {
              const v = await 5;
              return v + 1;
            } catch (e) {
              events.push('inner-catch-should-skip');
              return -1;
            }
          } finally {
            events.push('inner-fin');
          }
        } catch (e) {
          events.push('outer-catch-should-skip');
          return -2;
        } finally {
          events.push('outer-fin');
        }
      }

      async function innerSyncFinally(events: string[]) {
        try {
          const base = await 10;
          try {
            return base + 2;
          } finally {
            events.push('sync-inner-fin');
          }
        } finally {
          events.push('async-outer-fin');
        }
      }

      async function loopFinally(items: number[], events: string[]) {
        for (const item of items) {
          try {
            const v = await item;
            events.push('item:' + v);
            if (v === 2) {
              continue;
            }
            if (v === 3) {
              break;
            }
          } finally {
            events.push('loop-fin:' + item);
          }
          events.push('after-item:' + item);
        }
        events.push('loop-done');
      }

      function driveCase(events: string[]) {
        const runner = new Runner('cls');
        runner.run(40, events).then(v => { events.push('method:' + v); });
        nested(events).then(v => { events.push('nested:' + v); });
        innerSyncFinally(events).then(v => { events.push('sync-in-async:' + v); });
        loopFinally([1, 2, 3, 4], events).then(() => { events.push('loop-resolved'); });
      }
    `, [
      'method-fin:cls',
      'inner-fin',
      'outer-fin',
      'sync-inner-fin',
      'async-outer-fin',
      'item:1',
      'loop-fin:1',
      'after-item:1',
      'method:cls:41',
      'nested:6',
      'sync-in-async:12',
      'item:2',
      'loop-fin:2',
      'item:3',
      'loop-fin:3',
      'loop-done',
      'loop-resolved',
    ]);
  });

  it('runs finally before adopting an unawaited returned promise and supports bare return', async () => {
    await compareTrace(`
      async function returnUnawaited(delayed: Promise<string>, events: string[]) {
        try {
          await 0;
          events.push('returning-promise');
          return delayed;
        } finally {
          events.push('finally-unawaited');
        }
      }
      async function bareReturn(events: string[]) {
        try {
          await 0;
          return;
        } finally {
          events.push('finally-bare');
        }
      }
      function driveCase(events: string[]) {
        const gates: Array<(v: string) => void> = [];
        const delayed = new Promise<string>(resolve => { gates.push(resolve); });
        returnUnawaited(delayed, events).then(v => { events.push('adopted:' + v); });
        bareReturn(events).then(v => { events.push('bare:' + (v === undefined)); });
        const settle = async () => {
          await 0;
          await 0;
          events.push('settling-returned-promise');
          gates[0]('adopted-ok');
        };
        settle();
      }
    `, [
      'returning-promise',
      'finally-unawaited',
      'finally-bare',
      'bare:true',
      'settling-returned-promise',
      'adopted:adopted-ok',
    ]);
  });

  it('retains HS-1032 when enableAsyncAwait is off', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        export async function load(n: number) {
          try {
            return await n;
          } finally {
            console.info('end');
          }
        }
        function _main() {
          load(1);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*HS-1032|AwaitExpressionNotSupported.*/, false, ASYNC_OFF);
  });
});

describe('async/await: await inside finally', () => {
  it('waits once for pending cleanup on fallthrough, return, throw and rejection', async () => {
    await compareTrace(`
      async function processInput(mode: string, gate: Promise<string>, events: string[]) {
        try {
          if (mode === 'return') return 'value';
          if (mode === 'throw') throw new Error('thrown');
          if (mode === 'reject') return await Promise.reject(new Error('rejected'));
        } finally {
          events.push('start:' + mode);
          const label = await gate;
          await 0;
          events.push(label + ':' + mode);
        }
        events.push('after');
        return 'fallthrough';
      }
      function driveCase(events: string[]) {
        let release!: (value: string) => void;
        const gate = new Promise<string>(resolve => { release = resolve; });
        for (const mode of ['fall', 'return', 'throw', 'reject']) {
          processInput(mode, gate, events).then(
            value => { events.push('ok:' + value); },
            (error: Error) => { events.push('error:' + error.message); },
          );
        }
        const settle = async () => {
          await 0;
          await 0;
          events.push('release');
          release('clean');
          events.push('released');
        };
        settle();
        events.push('caller');
      }
    `, [
      'start:fall', 'start:return', 'start:throw', 'caller', 'start:reject',
      'release', 'released', 'clean:fall', 'after', 'clean:return', 'clean:throw', 'clean:reject',
      'ok:fallthrough', 'ok:value', 'error:thrown', 'error:rejected',
    ]);
  });

  it('rejects with a pending cleanup failure after a return from try or catch', async () => {
    await compareTrace(`
      async function load(input: Promise<number>, gate: Promise<void>, events: string[]) {
        try {
          return await input;
        } catch (e) {
          events.push('recover');
          return await 5;
        } finally {
          events.push('cleanup');
          await gate;
          events.push('unexpected resume');
        }
      }
      function driveCase(events: string[]) {
        let fail!: (reason: Error) => void;
        const gate = new Promise<void>((_, reject) => { fail = reject; });
        const onError = (error: Error) => { events.push(error.message); };
        load(Promise.resolve(1), gate, events).catch(onError);
        load(Promise.reject(new Error('input')), gate, events).catch(onError);
        const release = async () => {
          await 0;
          await 0;
          events.push('reject');
          fail(new Error('cleanup failed'));
          events.push('rejected');
        };
        release();
      }
    `, ['cleanup', 'recover', 'cleanup', 'reject', 'rejected', 'cleanup failed', 'cleanup failed']);
  });

  it('routes nested cleanup errors to outer catches and lets cleanup replace a pending result', async () => {
    await compareTrace(`
      class Runner {
        label = 'method';
        async run(input: Promise<number>, cleanup: Promise<number>, events: string[]) {
          try {
            try {
              return await input;
            } finally {
              events.push('inner');
              const code = await cleanup;
              events.push(this.label + ':' + code);
              if (code === 1) throw new Error('cleanup');
              if (code === 2) return await 42;
            }
          } catch (e) {
            events.push('caught:' + (e as Error).message);
            return await -1;
          } finally {
            await 0;
            events.push('outer');
          }
        }
      }
      function driveCase(events: string[]) {
        const runner = new Runner();
        const drive = async () => {
          for (const code of [0, 1, 2, 3]) {
            const input = code < 2 ? Promise.resolve(7) : Promise.reject(new Error('original'));
            const cleanup = code < 3 ? Promise.resolve(code) : Promise.reject(new Error('replacement'));
            const value = await runner.run(input, cleanup, events);
            events.push('result:' + value);
          }
        };
        drive();
      }
    `, [
      'inner', 'method:0', 'outer', 'result:7',
      'inner', 'method:1', 'caught:cleanup', 'outer', 'result:-1',
      'inner', 'method:2', 'outer', 'result:42',
      'inner', 'caught:replacement', 'outer', 'result:-1',
    ]);
  });

  it('preserves the original rejection across caught errors and sibling finalizers in an arrow', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const run = async () => {
          try {
            return await Promise.reject(undefined);
          } finally {
            try {
              await Promise.reject('first');
            } catch (e) {
              events.push(e as string);
            } finally {
              await 0;
              events.push('first cleanup');
            }
            try {
              await Promise.reject('second');
            } catch (e) {
              events.push(e as string);
            } finally {
              await 0;
              events.push('second cleanup');
            }
          }
        };
        run().then(
          () => { events.push('unexpected'); },
          reason => { events.push('rejected:' + (reason === undefined)); },
        );
      }
    `, ['first', 'first cleanup', 'second', 'second cleanup', 'rejected:true']);
  });

  it('runs each crossed finalizer before continuing or breaking a loop', async () => {
    await compareTrace(`
      async function processItems(items: number[], events: string[]) {
        for (const item of items) {
          try {
            try {
              if (item === 1) continue;
              if (item === 2) return 'discarded';
              break;
            } finally {
              await 0;
              events.push('inner:' + item);
              if (item === 2) continue;
            }
          } finally {
            await 0;
            events.push('outer:' + item);
            try {
              if (item === 3) continue;
            } finally {
              events.push('last:' + item);
            }
            if (item === 4) {
              try {
                continue;
              } catch (e) {
                events.push('unexpected catch');
              }
            }
          }
        }
        return 'done';
      }
      function driveCase(events: string[]) {
        processItems([1, 2, 3, 4, 5, 6], events).then(value => { events.push(value); });
      }
    `, [
      'inner:1', 'outer:1', 'last:1', 'inner:2', 'outer:2', 'last:2',
      'inner:3', 'outer:3', 'last:3', 'inner:4', 'outer:4', 'last:4',
      'inner:5', 'outer:5', 'last:5', 'done',
    ]);
  });

  it('awaits generator cleanup when a consumer closes the iterator early', async () => {
    await compareTrace(`
      async function* pages(events: string[]) {
        try {
          yield 1;
          yield 2;
          yield 3;
        } finally {
          events.push('closing');
          await 0;
          events.push('closed');
        }
      }
      async function consume(events: string[]) {
        for await (const page of pages(events)) {
          try {
            if (page === 1) continue;
            break;
          } finally {
            await 0;
            events.push('page:' + page);
          }
        }
        events.push('done');
      }
      function driveCase(events: string[]) {
        consume(events);
      }
    `, ['page:1', 'page:2', 'closing', 'closed', 'done']);
  });
});
