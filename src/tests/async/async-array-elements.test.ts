import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };
const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');

// Run the exact same TypeScript fixture in Node (native Promises) and in
// brs-engine (emitted BrightScript) and require identical execution traces.
async function compareTrace(source: string, expected: string[], config: Partial<HsConfig> = ASYNC_ON) {
  const events: string[] = [];
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  runInNewContext(js + '\ndriveCase(events);', { events });
  await new Promise(resolve => setImmediate(resolve));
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
  ], events, true, undefined, false, config);
  expect(suite.result.returnValue).toEqual(events);
  return suite;
}

describe('async/await: awaits in ordinary array elements', () => {
  it('passes [1, 2, 3] to done once when load resolves to 2 and matches TS vs BRS', async () => {
    const suite = await compareTrace(`
      async function present(load: () => Promise<number>, done: (values: number[]) => number) {
        return done([1, await load(), 3]);
      }

      function driveCase(events: string[]) {
        const calls = { count: 0 };
        present(
          () => {
            events.push('load:start');
            return Promise.resolve(2);
          },
          (values: number[]) => {
            calls.count = calls.count + 1;
            events.push('done:' + calls.count + ':' + values.join(','));
            return values[0] + values[1] + values[2];
          },
        ).then(total => {
          events.push('result:' + total + ':calls=' + calls.count);
        });

        const pending: { resolve?: (v: number) => void } = {};
        const deferredCalls = { count: 0 };
        present(
          () => {
            events.push('deferred:start');
            return new Promise<number>(resolve => {
              pending.resolve = resolve;
            });
          },
          (values: number[]) => {
            deferredCalls.count = deferredCalls.count + 1;
            events.push('deferred-done:' + deferredCalls.count + ':' + values.join(','));
            return values[0] + values[1] + values[2];
          },
        ).then(total => {
          events.push('deferred-result:' + total + ':calls=' + deferredCalls.count);
        });

        events.push('caller-done');
        if (pending.resolve) {
          pending.resolve(2);
        }
        events.push('after-resolve');
      }
    `, [
      'load:start',
      'deferred:start',
      'caller-done',
      'after-resolve',
      'done:1:1,2,3',
      'deferred-done:1:1,2,3',
      'result:6:calls=1',
      'deferred-result:6:calls=1',
    ]);

    const mainBrs = suite.files.find(f => f.path.endsWith('main.brs'))?.getDebugContents() ?? '';
    expect(mainBrs).toContain('__hsAsync_present_step');
  });

  it('evaluates elements left to right with side effects before and after one and two awaits', async () => {
    await compareTrace(`
      function mark(events: string[], label: string, value: number) {
        events.push('eval:' + label);
        return value;
      }

      async function oneAwait(
        events: string[],
        load: () => Promise<number>,
        done: (values: number[]) => string,
      ) {
        return done([
          mark(events, 'one-before', 1),
          await load(),
          mark(events, 'one-after', 3),
        ]);
      }

      async function twoAwaits(
        events: string[],
        first: () => Promise<number>,
        second: () => Promise<number>,
        done: (values: number[]) => string,
      ) {
        return done([
          mark(events, 'two-0', 10),
          await first(),
          mark(events, 'two-2', 30),
          await second(),
          mark(events, 'two-4', 50),
        ]);
      }

      async function snapshotBeforeMutation(events: string[]) {
        const holder = { v: 1 };
        const mutate = () => {
          events.push('mutate');
          holder.v = 9;
          return Promise.resolve(2);
        };
        const arr = [holder.v, await mutate(), holder.v];
        return arr.join(',');
      }

      function driveCase(events: string[]) {
        oneAwait(
          events,
          () => { events.push('one-load'); return Promise.resolve(2); },
          values => { events.push('one-done:' + values.join(',')); return 'ok1'; },
        ).then(r => { events.push('one-res:' + r); });

        twoAwaits(
          events,
          () => { events.push('two-load1'); return Promise.resolve(20); },
          () => { events.push('two-load2'); return Promise.resolve(40); },
          values => { events.push('two-done:' + values.join(',')); return 'ok2'; },
        ).then(r => { events.push('two-res:' + r); });

        snapshotBeforeMutation(events).then(s => { events.push('snap:' + s); });

        events.push('caller-done');
      }
    `, [
      'eval:one-before',
      'one-load',
      'eval:two-0',
      'two-load1',
      'mutate',
      'caller-done',
      'eval:one-after',
      'one-done:1,2,3',
      'eval:two-2',
      'two-load2',
      'one-res:ok1',
      'eval:two-4',
      'two-done:10,20,30,40,50',
      'snap:1,2,9',
      'two-res:ok2',
    ]);
  });

  it('skips later elements and the call when an awaited element rejects', async () => {
    await compareTrace(`
      function mark(events: string[], label: string, value: number) {
        events.push('eval:' + label);
        return value;
      }

      async function failFirst(
        events: string[],
        first: () => Promise<number>,
        second: () => Promise<number>,
        done: (values: number[]) => number,
      ) {
        try {
          return done([
            mark(events, 'f1-before', 1),
            await first(),
            mark(events, 'f1-mid', 2),
            await second(),
            mark(events, 'f1-after', 3),
          ]);
        } catch (err) {
          events.push('f1-caught:' + err);
          return -1;
        }
      }

      async function failSecond(
        events: string[],
        first: () => Promise<number>,
        second: () => Promise<number>,
        done: (values: number[]) => number,
      ) {
        return done([
          mark(events, 'f2-before', 1),
          await first(),
          mark(events, 'f2-mid', 2),
          await second(),
          mark(events, 'f2-after', 3),
        ]);
      }

      async function scheduleReject(events: string[], pending: { reject?: (e: string) => void }) {
        await 0;
        events.push('trigger-reject');
        if (pending.reject) {
          pending.reject('err2');
        }
      }

      function driveCase(events: string[]) {
        failFirst(
          events,
          () => { events.push('f1-load1'); return Promise.reject('err1'); },
          () => { events.push('f1-load2-SKIP'); return Promise.resolve(99); },
          () => { events.push('f1-done-SKIP'); return 0; },
        ).then(v => { events.push('f1-res:' + v); });

        const pending: { reject?: (e: string) => void } = {};
        failSecond(
          events,
          () => { events.push('f2-load1'); return Promise.resolve(20); },
          () => {
            events.push('f2-load2');
            return new Promise<number>((_resolve, reject) => {
              pending.reject = reject;
            });
          },
          () => { events.push('f2-done-SKIP'); return 0; },
        // hs:disable-next-line HS-1163
        ).catch(err => { events.push('f2-rejected:' + err); });

        scheduleReject(events, pending);
        events.push('caller-done');
      }
    `, [
      'eval:f1-before',
      'f1-load1',
      'eval:f2-before',
      'f2-load1',
      'caller-done',
      'f1-caught:err1',
      'eval:f2-mid',
      'f2-load2',
      'trigger-reject',
      'f1-res:-1',
      'f2-rejected:err2',
    ]);
  });

  it('supports nested arrays, nested calls, assignments, arrows, methods, type assertions, and explicit locals', async () => {
    await compareTrace(`
      function asAny(v: any): any {
        return v;
      }

      function pair(a: string, b: string) {
        return a + '+' + b;
      }

      class Builder {
        prefix = 'm:';

        async build(events: string[]) {
          const arrow = async (x: number) => [x, await Promise.resolve(x + 1)];
          const fromArrow = await arrow(5);
          const nested = [
            [this.prefix + 'a', await Promise.resolve('b')],
            pair('c', await Promise.resolve('d')),
          ];
          const castList = [1, (await Promise.resolve(asAny(2))) as number, await Promise.resolve(3)];
          const flags: boolean[] = [asAny(1), await Promise.resolve(asAny(0)), asAny('ok')];
          const holder: { items: number[] } = { items: [] };
          holder.items = [7, await Promise.resolve(8), 9];
          const localVal = await Promise.resolve(11);
          const withLocal = [10, localVal, 12];
          const loadById = (id: number) => Promise.resolve(id * 10);
          const chained = [await loadById(await Promise.resolve(3)), await Promise.resolve(40)];
          const condArr = events.length >= 0 ? [100, await Promise.resolve(200), 300] : [0];
          events.push('arrow:' + fromArrow.join(','));
          events.push('nested:' + (nested[0] as string[]).join(',') + '|' + nested[1]);
          events.push('cast:' + castList.join(','));
          events.push('flags:' + flags.map(f => f ? 'T' : 'F').join(','));
          events.push('holder:' + holder.items.join(','));
          events.push('local:' + withLocal.join(','));
          events.push('chained:' + chained.join(','));
          events.push('cond:' + condArr.join(','));
          return 'done';
        }
      }

      function driveCase(events: string[]) {
        const b = new Builder();
        b.build(events).then(r => { events.push(r); });
        events.push('caller');
      }
    `, [
      'caller',
      'arrow:5,6',
      'nested:m:a,b|c+d',
      'cast:1,2,3',
      'flags:T,F,T',
      'holder:7,8,9',
      'local:10,11,12',
      'chained:30,40',
      'cond:100,200,300',
      'done',
    ]);
  });

  it('preserves HS-1032 when enableAsyncAwait is disabled', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function present(load: () => Promise<number>, done: (values: number[]) => number) {
          return done([1, await load(), 3]);
        }
        function _main() {
          present(() => Promise.resolve(2), values => values.length);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitExpressionNotSupported.*/);
  });

  it('excludes spread, sparse holes, iterators, and compound subexpressions inside arrays', async () => {
    const hs1150Snippets = [
      `return done([...items, await load()]);`,
      `return done([await load(), ...items]);`,
      `return done([...await loadList()]);`,
      `return done([1, ...[await load()]]);`,
      `return done(...[1, await load()]);`,
      `const r = [1, , await load()]; return r.length;`,
      `return done([1, 1 + await load(), 3]);`,
      `return done([1, ready ? await load() : 2, 3]);`,
      `return done([1, ready && await load(), 3]);`,
      `return [1, await load(), 3].length;`,
    ];

    for (const body of hs1150Snippets) {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/promises.ts', promises),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { HsPromise } from './promises';
          async function loadList(): Promise<number[]> { return [1, 2]; }
          async function present(
            ready: boolean,
            items: number[],
            load: () => Promise<number>,
            done: (...values: any[]) => number,
          ) {
            ${body}
          }
          function _main() {
            present(true, [0], () => Promise.resolve(2), () => 1);
            ht_return([ht_testResult(1, 1)]);
          }
        `),
      ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
    }

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function iterate(load: () => Promise<number>) {
          let sum = 0;
          for await (const item of [1, await load(), 3]) {
            sum = sum + item;
          }
          return sum;
        }
        function _main() {
          iterate(() => Promise.resolve(2));
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);
  });
});
