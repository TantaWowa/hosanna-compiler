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

describe('async/await: finite asynchronous page iteration', () => {
  it('resolves the ticket producer and consumer example to 1 in module mode', async () => {
    const events: string[] = [];
    const jsSource = `
      async function* pages() { const value = await 1; yield value; }
      async function gather(stream: AsyncIterable<number>) {
        let total = 0;
        for await (const x of stream) { total += x; }
        return total;
      }
      gather(pages()).then(result => { events.push('total:' + result); });
    `;
    const js = ts.transpileModule(jsSource, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    runInNewContext(js, { events });
    await new Promise(resolve => setImmediate(resolve));
    expect(events).toEqual(['total:1']);

    const suite = await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/pager.ts', `
        export async function* pages() { const value = await 1; yield value; }

        export async function gather(pages: AsyncIterable<number>) {
          let total = 0;
          for await (const x of pages) { total += x; }
          return total;
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        import { gather, pages } from './pager';
        function _main() {
          const out: string[] = [];
          gather(pages()).then(result => { out.push('total:' + result); });
          ht_asyncDrain();
          ht_return(out);
        }
      `),
    ], events, true, undefined, false, ASYNC_ON);
    expect(suite.result.returnValue).toEqual(events);
  });

  it('pulls several delayed pages lazily without eager collection and completes cleanly', async () => {
    await compareTrace(`
      async function* streamPages(
        events: string[],
        fetchPage: (cursor: string | undefined) => Promise<{ items: number[]; nextCursor: string | undefined }>
      ) {
        events.push('gen:start');
        let cursor: string | undefined = undefined;
        let hasMore = true;
        while (hasMore) {
          const page = await fetchPage(cursor);
          events.push('gen:yield:' + page.items.join(','));
          yield page.items;
          cursor = page.nextCursor;
          hasMore = cursor !== undefined;
        }
        events.push('gen:done');
      }

      async function consume(events: string[], stream: AsyncIterable<number[]>) {
        let total = 0;
        for await (const page of stream) {
          events.push('consumer:got:' + page.join(','));
          for (const n of page) {
            total = total + n;
          }
        }
        events.push('consumer:done:' + total);
        return total;
      }

      function driveCase(events: string[]) {
        const gates: Array<(page: { items: number[]; nextCursor: string | undefined }) => void> = [];
        const fetchPage = (cursor: string | undefined) => {
          events.push('fetch:' + (cursor ?? 'start'));
          return new Promise<{ items: number[]; nextCursor: string | undefined }>(resolve => {
            gates.push(resolve);
          });
        };

        const stream = streamPages(events, fetchPage);
        events.push('created:gates=' + gates.length);
        consume(events, stream).then(total => { events.push('resolved:' + total); });

        const drive = async () => {
          events.push('tick1:gates=' + gates.length);
          gates[0]({ items: [1, 2], nextCursor: 'p2' });
          await 0;
          await 0;
          await 0;
          await 0;
          events.push('tick2:gates=' + gates.length);
          gates[1]({ items: [3, 4], nextCursor: 'p3' });
          await 0;
          await 0;
          await 0;
          await 0;
          events.push('tick3:gates=' + gates.length);
          gates[2]({ items: [5], nextCursor: undefined });
        };
        drive();
      }
    `, [
      'created:gates=0',
      'gen:start',
      'fetch:start',
      'tick1:gates=1',
      'gen:yield:1,2',
      'consumer:got:1,2',
      'fetch:p2',
      'tick2:gates=2',
      'gen:yield:3,4',
      'consumer:got:3,4',
      'fetch:p3',
      'tick3:gates=3',
      'gen:yield:5',
      'consumer:got:5',
      'gen:done',
      'consumer:done:15',
      'resolved:15',
    ]);
  });

  it('handles empty streams, do-while/for-of producers, class methods, and direct promise yields', async () => {
    await compareTrace(`
      async function* emptyStream(): AsyncGenerator<number> {
        return;
      }

      async function* doWhilePages(limit: number) {
        let page = 1;
        do {
          const v = await Promise.resolve(page * 10);
          yield v;
          page = page + 1;
        } while (page <= limit);
      }

      class PageSource {
        prefix: string;
        constructor(prefix: string) {
          this.prefix = prefix;
        }
        async *entries(keys: string[]) {
          for (const key of keys) {
            yield Promise.resolve(this.prefix + ':' + key);
          }
        }
      }

      function driveCase(events: string[]) {
        const run = async () => {
          let emptyCount = 0;
          for await (const x of emptyStream()) {
            emptyCount = emptyCount + x;
          }
          events.push('empty:' + emptyCount);

          let sum = 0;
          for await (const n of doWhilePages(3)) {
            sum = sum + n;
          }
          events.push('dowhile:' + sum);

          const src = new PageSource('row');
          const out: string[] = [];
          for await (const entry of src.entries(['a', 'b'])) {
            out.push(entry);
          }
          events.push('class:' + out.join('|'));
        };
        run();
      }
    `, [
      'empty:0',
      'dowhile:60',
      'class:row:a|row:b',
    ]);
  });

  it('propagates delayed rejections, synchronous throws, and yielded rejections without requesting later pages', async () => {
    await compareTrace(`
      async function* failingPages(events: string[], fetchPage: (n: number) => Promise<number>) {
        try {
          for (const n of [1, 2, 3]) {
            const page = await fetchPage(n);
            yield page;
          }
        } finally {
          events.push('failing:finally');
        }
      }

      async function* syncThrowPages(events: string[]) {
        events.push('sync-throw:start');
        throw new Error('sync-boom');
      }

      async function* caughtYieldReject(events: string[]) {
        yield Promise.resolve(7);
        try {
          yield Promise.reject('bad-yield');
          events.push('after-bad-yield');
        } catch (err) {
          events.push('gen-caught:' + err);
        }
        yield 8;
      }

      function driveCase(events: string[]) {
        const failGate: { reject?: (reason: string) => void } = {};
        const fetchPage = (n: number) => {
          events.push('req:' + n);
          if (n === 2) {
            return new Promise<number>((_resolve, reject) => {
              failGate.reject = reject;
            });
          }
          return Promise.resolve(n);
        };

        const runDelayedReject = async () => {
          try {
            for await (const p of failingPages(events, fetchPage)) {
              events.push('got:' + p);
            }
            events.push('after-failing');
          } catch (err) {
            events.push('consumer-caught:' + err);
          }
        };

        const runOther = async () => {
          const g = syncThrowPages(events);
          events.push('sync-throw:created');
          try {
            for await (const x of g) {
              events.push('never:' + x);
            }
          } catch (err) {
            events.push('sync-caught:' + (err as Error).message);
          }

          for await (const x of caughtYieldReject(events)) {
            events.push('yield-ok:' + x);
          }
        };

        runDelayedReject();
        const trigger = async () => {
          await 0;
          await 0;
          await 0;
          await 0;
          if (failGate.reject) {
            failGate.reject('page2-err');
          }
          await 0;
          await 0;
          await 0;
          await runOther();
        };
        trigger();
      }
    `, [
      'req:1',
      'got:1',
      'req:2',
      'failing:finally',
      'consumer-caught:page2-err',
      'sync-throw:created',
      'sync-throw:start',
      'sync-caught:sync-boom',
      'yield-ok:7',
      'gen-caught:bad-yield',
      'yield-ok:8',
    ]);
  });

  it('closes the producer on break, return, throw, and chained streams without requesting later pages', async () => {
    await compareTrace(`
      async function* numberedPages(events: string[], tag: string) {
        try {
          for (const n of [1, 2, 3]) {
            events.push(tag + ':req:' + n);
            const v = await Promise.resolve(n);
            yield v;
          }
        } catch (err) {
          events.push(tag + ':gen-catch:' + err);
        } finally {
          events.push(tag + ':finally');
        }
      }

      async function* catchOnlyPages(events: string[]) {
        try {
          events.push('catchonly:req:1');
          yield await Promise.resolve(1);
          events.push('catchonly:req:2');
          yield await Promise.resolve(2);
        } catch (err) {
          events.push('catchonly:caught:' + err);
        }
      }

      async function* doublePages(events: string[], upstream: AsyncIterable<number>) {
        try {
          for await (const x of upstream) {
            events.push('pipe:got:' + x);
            yield x * 2;
          }
        } finally {
          events.push('pipe:finally');
        }
      }

      function driveCase(events: string[]) {
        const takeFirst = async (stream: AsyncIterable<number>) => {
          for await (const x of stream) {
            events.push('ret:got:' + x);
            return await Promise.resolve(x * 10);
          }
          return -1;
        };

        const run = async () => {
          for await (const x of numberedPages(events, 'brk')) {
            events.push('brk:got:' + x);
            if (x === 1) break;
          }
          events.push('brk:after');

          const retVal = await takeFirst(numberedPages(events, 'ret'));
          events.push('ret:val:' + retVal);

          try {
            for await (const x of numberedPages(events, 'thr')) {
              events.push('thr:got:' + x);
              throw new Error('consumer-err');
            }
          } catch (err) {
            events.push('thr:caught:' + (err as Error).message);
          }

          for await (const x of catchOnlyPages(events)) {
            events.push('catchonly:got:' + x);
            break;
          }
          events.push('catchonly:after');

          for await (const x of doublePages(events, numberedPages(events, 'up'))) {
            events.push('pipe-consumer:' + x);
            if (x === 2) break;
          }
          events.push('pipe:after');
        };
        run();
      }
    `, [
      'brk:req:1',
      'brk:got:1',
      'brk:finally',
      'brk:after',
      'ret:req:1',
      'ret:got:1',
      'ret:finally',
      'ret:val:10',
      'thr:req:1',
      'thr:got:1',
      'thr:finally',
      'thr:caught:consumer-err',
      'catchonly:req:1',
      'catchonly:got:1',
      'catchonly:after',
      'up:req:1',
      'pipe:got:1',
      'pipe-consumer:2',
      'up:finally',
      'pipe:finally',
      'pipe:after',
    ]);
  });

  it('keeps consumer body errors ahead of iterator close errors and handles continue/break inside try-finally', async () => {
    await compareTrace(`
      async function* throwingFinallyPages(events: string[]) {
        try {
          events.push('tf:req:1');
          yield await Promise.resolve(1);
          events.push('tf:req:2');
          yield await Promise.resolve(2);
        } finally {
          events.push('tf:finally');
          throw new Error('close-err');
        }
      }

      async function* threePages(events: string[]) {
        for (const n of [1, 2, 3]) {
          events.push('three:req:' + n);
          yield await Promise.resolve(n);
        }
      }

      function driveCase(events: string[]) {
        const run = async () => {
          try {
            for await (const x of throwingFinallyPages(events)) {
              events.push('tf:got:' + x);
              throw new Error('body-err');
            }
          } catch (err) {
            events.push('tf:caught:' + (err as Error).message);
          }

          for await (const x of threePages(events)) {
            try {
              events.push('cf:got:' + x);
              if (x === 1) continue;
              if (x === 2) break;
            } finally {
              events.push('cf:fin:' + x);
            }
          }
          events.push('cf:done');

          const getStream = async (): Promise<AsyncIterable<number>> => threePages(events);
          const returnThroughOuterFinally = async () => {
            try {
              for await (const x of await getStream()) {
                events.push('outer:got:' + x);
                if (x === 1) return x * 100;
              }
              return -1;
            } finally {
              events.push('outer:fin');
            }
          };
          const outVal = await returnThroughOuterFinally();
          events.push('outer:val:' + outVal);
        };
        run();
      }
    `, [
      'tf:req:1',
      'tf:got:1',
      'tf:finally',
      'tf:caught:body-err',
      'three:req:1',
      'cf:got:1',
      'cf:fin:1',
      'three:req:2',
      'cf:got:2',
      'cf:fin:2',
      'cf:done',
      'three:req:1',
      'outer:got:1',
      'outer:fin',
      'outer:val:100',
    ]);
  });

  it('keeps async opt-in and rejects sync generators, yield*, and non-AsyncIterable for-await', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function* pages() {
          const value = await 1;
          yield value;
        }
        function _main() {
          pages();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*GeneratorFunctionNotSupported.*/);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        function* syncPages() {
          yield 1;
        }
        function _main() {
          syncPages();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*GeneratorFunctionNotSupported.*/, false, ASYNC_ON);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function* inner() {
          yield 1;
        }
        async function* outer() {
          yield* inner();
        }
        function _main() {
          outer();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*yield\* delegation is not supported.*/, false, ASYNC_ON);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function gather(items: number[]) {
          let total = 0;
          for await (const x of items) {
            total += x;
          }
          return total;
        }
        function _main() {
          gather([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*AsyncIterable.*/, false, ASYNC_ON);
  });
});
