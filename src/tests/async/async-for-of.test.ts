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

describe('async/await: sequential awaits in ordinary for-of loops', () => {
  it('runs empty, single and multiple iterations with immediate values and resolved promises', async () => {
    await compareTrace(`
      async function load(values: number[], events: string[], label: string) {
        events.push('enter:' + label);
        let sum = 0;
        for (const n of values) {
          const immediate = await n;
          const doubled = await Promise.resolve(immediate * 2);
          sum = sum + doubled;
          events.push(label + ':' + n + '->' + doubled);
        }
        events.push('exit:' + label + ':' + sum);
        return sum;
      }
      function driveCase(events: string[]) {
        load([], events, 'empty').then(v => { events.push('done:empty:' + v); });
        load([5], events, 'single').then(v => { events.push('done:single:' + v); });
        load([1, 2, 3], events, 'multi').then(v => { events.push('done:multi:' + v); });
        events.push('caller');
      }
    `, [
      'enter:empty',
      'exit:empty:0',
      'enter:single',
      'enter:multi',
      'caller',
      'done:empty:0',
      'single:5->10',
      'exit:single:10',
      'multi:1->2',
      'done:single:10',
      'multi:2->4',
      'multi:3->6',
      'exit:multi:12',
      'done:multi:12',
    ]);
  });

  it('compiles the minimal bare-await loop reproducer and matches TypeScript', async () => {
    await compareTrace(`
      async function load(values: number[]) {
        for (const n of values) {
          await n;
        }
      }
      function driveCase(events: string[]) {
        load([]).then(() => { events.push('empty'); });
        load([1]).then(() => { events.push('single'); });
        load([1, 2, 3]).then(() => { events.push('multi'); });
        events.push('caller');
      }
    `, ['caller', 'empty', 'single', 'multi']);
  });

  it('awaits delayed promises strictly sequentially without starting later iterations early', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const gates: Array<(value: string) => void> = [];
        const fetchDelayed = (id: string) => {
          events.push('start:' + id);
          return new Promise<string>(resolve => {
            gates.push(resolve);
          });
        };
        const execute = async (ids: string[]) => {
          const collected: string[] = [];
          for (const id of ids) {
            const reply = await fetchDelayed(id);
            events.push('got:' + id + ':' + reply);
            collected.push(reply);
          }
          return collected.join(',');
        };
        execute(['a', 'b', 'c']).then(result => { events.push('done:' + result); });
        const drive = async () => {
          events.push('after-call:' + gates.length);
          gates[0]('A');
          await 0;
          await 0;
          events.push('after-first:' + gates.length);
          gates[1]('B');
          await 0;
          await 0;
          events.push('after-second:' + gates.length);
          gates[2]('C');
        };
        drive();
      }
    `, [
      'start:a',
      'after-call:1',
      'got:a:A',
      'start:b',
      'after-first:2',
      'got:b:B',
      'start:c',
      'after-second:3',
      'got:c:C',
      'done:A,B,C',
    ]);
  });

  it('keeps each loop binding distinct across closures, sibling loops, shadowing, nesting and concurrent calls', async () => {
    await compareTrace(`
      async function collectClosures(values: string[]) {
        const before: Array<() => string> = [];
        const after: Array<() => string> = [];
        const asyncFns: Array<() => Promise<string>> = [];
        const item = 'outer';
        for (const item of values) {
          let optionalTag: string | undefined;
          before.push(() => item);
          const resolved = await Promise.resolve(item.toUpperCase());
          if (item !== 'b') {
            optionalTag = 'tag:' + item;
          }
          after.push(() => item + ':' + resolved + ':' + (optionalTag ?? 'none'));
          asyncFns.push(async () => await Promise.resolve('async:' + item));
        }
        const sibling: Array<() => string> = [];
        for (const item of ['x', 'y']) {
          const val = await Promise.resolve(item + '!');
          sibling.push(() => item + '=' + val);
        }
        const out: string[] = [item];
        for (const fn of before) {
          out.push(fn());
        }
        for (const fn of after) {
          out.push(fn());
        }
        for (const fn of asyncFns) {
          out.push(await fn());
        }
        for (const fn of sibling) {
          out.push(fn());
        }
        return out;
      }

      async function nestedAndConcurrent(groups: number[][], tag: string) {
        const out: string[] = [];
        for (const group of groups) {
          for (const cell of group) {
            const v = await Promise.resolve(cell * 10);
            out.push(tag + ':' + group.length + ':' + cell + ':' + v);
          }
        }
        return out.join('|');
      }

      function driveCase(events: string[]) {
        collectClosures(['a', 'b', 'c']).then(items => {
          for (const entry of items) {
            events.push(entry);
          }
        });
        nestedAndConcurrent([[1, 2], [3]], 'p1').then(res => { events.push(res); });
        nestedAndConcurrent([[4]], 'p2').then(res => { events.push(res); });
      }
    `, [
      'p2:1:4:40',
      'p1:2:1:10|p1:2:2:20|p1:1:3:30',
      'outer',
      'a',
      'b',
      'c',
      'a:A:tag:a',
      'b:B:none',
      'c:C:tag:c',
      'async:a',
      'async:b',
      'async:c',
      'x=x!',
      'y=y!',
    ]);
  });

  it('stops on rejection and routes to caller catch or enclosing try/catch without running later iterations', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const delayedReject: { fail?: (reason: string) => void } = {};
        const loadItem = (n: number) => {
          events.push('item:' + n);
          if (n === 2) {
            return new Promise<number>((_resolve, reject) => {
              delayedReject.fail = reject;
            });
          }
          return Promise.resolve(n);
        };
        const uncaughtLoop = async (items: number[]) => {
          for (const n of items) {
            const v = await loadItem(n);
            events.push('ok:' + v);
          }
          events.push('after-uncaught');
        };
        const outerTryLoop = async (items: number[]) => {
          try {
            for (const n of items) {
              events.push('outer-try:' + n);
              if (n === 2) {
                await Promise.reject('outer-boom');
              } else {
                await Promise.resolve(n);
              }
            }
            events.push('outer-after');
          } catch (err) {
            events.push('outer-caught:' + err);
          }
        };
        const innerTryLoop = async (items: number[]) => {
          for (const n of items) {
            try {
              if (n === 2) {
                await Promise.reject('inner-boom');
              } else {
                const v = await Promise.resolve(n);
                events.push('inner-ok:' + v);
              }
            } catch (err) {
              events.push('inner-caught:' + n + ':' + err);
            }
          }
        };

        const triggerReject = async () => {
          await 0;
          await 0;
          delayedReject.fail('delayed-boom');
        };
        // hs:disable-next-line HS-1163
        uncaughtLoop([1, 2, 3]).catch(err => { events.push('caller-catch:' + err); });
        outerTryLoop([1, 2, 3]);
        innerTryLoop([1, 2, 3]);
        triggerReject();
      }
    `, [
      'item:1',
      'outer-try:1',
      'ok:1',
      'item:2',
      'outer-try:2',
      'inner-ok:1',
      'outer-caught:outer-boom',
      'inner-caught:2:inner-boom',
      'inner-ok:3',
      'caller-catch:delayed-boom',
    ]);
  });

  it('supports continue, break, early return, async class methods, non-array iterables and awaited iterables', async () => {
    await compareTrace(`
      class Runner {
        prefix = 'r:';
        async execute(values: number[], events: string[]) {
          for (const n of values) {
            if (n === 2) continue;
            if (n === 4) break;
            const v = await Promise.resolve(n);
            events.push(this.prefix + v);
          }
          return 'finished';
        }
      }

      async function findFirstOver(values: number[], limit: number) {
        for (const n of values) {
          const v = await Promise.resolve(n * 2);
          if (v > limit) {
            return await Promise.resolve(v);
          }
        }
        return -1;
      }

      async function iterateAwaitedAndSet(events: string[]) {
        for (const ch of await Promise.resolve(['m', 'n'])) {
          const val = await Promise.resolve(ch);
          events.push('arr:' + val);
        }
        const unique = new Set<string>(['p', 'q']);
        for (const s of unique) {
          const val2 = await Promise.resolve(s);
          events.push('set:' + val2);
        }
      }

      function driveCase(events: string[]) {
        const runner = new Runner();
        runner.execute([1, 2, 3, 4, 5], events).then(res => { events.push(res); });
        findFirstOver([1, 3, 5], 5).then(res => { events.push('found:' + res); });
        iterateAwaitedAndSet(events).then(() => { events.push('iter-done'); });
      }
    `, [
      'r:1',
      'r:3',
      'arr:m',
      'finished',
      'arr:n',
      'found:6',
      'set:p',
      'set:q',
      'iter-done',
    ]);
  });

  it('supports continue and break after awaits inside flattened if, spread iterables, and inner sync loops', async () => {
    await compareTrace(`
      async function execute(events: string[]) {
        const extra = [3, 4];
        for (const n of [...[1, 2], ...extra]) {
          for (const inner of [10, 20]) {
            if (inner === 20) break;
            events.push('sync:' + n + ':' + inner);
          }
          if (n === 2) {
            const skip = await Promise.resolve('skip2');
            events.push(skip);
            continue;
          }
          if (n === 4) {
            const haltMsg = await Promise.resolve('stop4');
            events.push(haltMsg);
            break;
          }
          const done = await Promise.resolve('val:' + n);
          events.push(done);
        }
      }
      function driveCase(events: string[]) {
        execute(events).then(() => { events.push('ctrl-done'); });
      }
    `, [
      'sync:1:10',
      'val:1',
      'sync:2:10',
      'skip2',
      'sync:3:10',
      'val:3',
      'sync:4:10',
      'stop4',
      'ctrl-done',
    ]);
  });

  it('keeps flag-off and unsupported loop diagnostics accurate', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function load(values: number[]) {
          for (const n of values) {
            await n;
          }
        }
        function _main() {
          load([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitExpressionNotSupported.*/);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function load(values: number[]) {
          for await (const n of values) {
            const v = n;
          }
        }
        function _main() {
          load([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function load(values: number[][]) {
          for (const [first] of values) {
            await first;
          }
        }
        function _main() {
          load([[1]]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*destructuring declarations are not supported.*/, false, ASYNC_ON);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function load(values: number[]) {
          for (var n of values) {
            await n;
          }
        }
        function _main() {
          load([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*'var' declarations inside nested statements.*/, false, ASYNC_ON);
  });
});
