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

describe('async/await: conditional await operands', () => {
  it('runs only the selected callback in named and arrow functions and resolves 6->7 and 8->9', async () => {
    const suite = await compareTrace(`
      async function selectPageNamed(
        enabled: boolean,
        open: () => Promise<number>,
        fallback: () => Promise<number>,
      ) {
        const page = await (enabled ? open() : fallback());
        return page + 1;
      }

      function driveCase(events: string[]) {
        const selectPageArrow = async (
          enabled: boolean,
          open: () => Promise<number>,
          fallback: () => Promise<number>,
        ) => {
          const page = await (enabled ? open() : fallback());
          return page + 1;
        };

        const selectPageConcise = async (
          enabled: boolean,
          open: () => Promise<number>,
          fallback: () => Promise<number>,
        ) => await (enabled ? open() : fallback());

        const namedTrue = { open: 0, fallback: 0 };
        selectPageNamed(
          true,
          () => { namedTrue.open = namedTrue.open + 1; events.push('named-true:open'); return Promise.resolve(6); },
          () => { namedTrue.fallback = namedTrue.fallback + 1; events.push('named-true:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('named-true:res=' + v + ':o=' + namedTrue.open + ':f=' + namedTrue.fallback); });

        const namedFalse = { open: 0, fallback: 0 };
        selectPageNamed(
          false,
          () => { namedFalse.open = namedFalse.open + 1; events.push('named-false:open'); return Promise.resolve(6); },
          () => { namedFalse.fallback = namedFalse.fallback + 1; events.push('named-false:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('named-false:res=' + v + ':o=' + namedFalse.open + ':f=' + namedFalse.fallback); });

        const arrowTrue = { open: 0, fallback: 0 };
        selectPageArrow(
          true,
          () => { arrowTrue.open = arrowTrue.open + 1; events.push('arrow-true:open'); return Promise.resolve(6); },
          () => { arrowTrue.fallback = arrowTrue.fallback + 1; events.push('arrow-true:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('arrow-true:res=' + v + ':o=' + arrowTrue.open + ':f=' + arrowTrue.fallback); });

        const arrowFalse = { open: 0, fallback: 0 };
        selectPageArrow(
          false,
          () => { arrowFalse.open = arrowFalse.open + 1; events.push('arrow-false:open'); return Promise.resolve(6); },
          () => { arrowFalse.fallback = arrowFalse.fallback + 1; events.push('arrow-false:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('arrow-false:res=' + v + ':o=' + arrowFalse.open + ':f=' + arrowFalse.fallback); });

        const concise = { open: 0, fallback: 0 };
        selectPageConcise(
          false,
          () => { concise.open = concise.open + 1; events.push('concise:open'); return Promise.resolve(6); },
          () => { concise.fallback = concise.fallback + 1; events.push('concise:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('concise:res=' + v + ':o=' + concise.open + ':f=' + concise.fallback); });

        events.push('caller-done');
      }
    `, [
      'named-true:open',
      'named-false:fallback',
      'arrow-true:open',
      'arrow-false:fallback',
      'concise:fallback',
      'caller-done',
      'named-true:res=7:o=1:f=0',
      'named-false:res=9:o=0:f=1',
      'arrow-true:res=7:o=1:f=0',
      'arrow-false:res=9:o=0:f=1',
      'concise:res=8:o=0:f=1',
    ]);

    const mainBrs = suite.files.find(f => f.path.endsWith('main.brs'))?.getDebugContents() ?? '';
    expect(mainBrs).not.toContain('\\INDENT\\');
    expect(mainBrs).toContain('__hsAsync_selectPageNamed_step');
    const stepFn = mainBrs.slice(mainBrs.indexOf('function __hsAsync_selectPageNamed_step'), mainBrs.indexOf('function driveCase'));
    expect(stepFn).not.toContain('hs_tmp_');
    const arrowStepStart = mainBrs.indexOf('__hsAsyncStep = function(__hsAsyncState as object)');
    const arrowStepEnd = mainBrs.indexOf('__hsAsyncState = hs_async_createState', arrowStepStart);
    const arrowStepFn = mainBrs.slice(arrowStepStart, arrowStepEnd);
    expect(arrowStepFn).not.toContain('hs_tmp_');
    expect(arrowStepFn).not.toContain('arguments');
    expect(arrowStepFn).not.toContain('__hsScope');
  });

  it('compiles exported module async function without unresolved temporaries or indentation markers', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/selectPage.ts', `
        import { HsPromise } from './promises';
        export async function selectPage(
          enabled: boolean,
          open: () => Promise<number>,
          fallback: () => Promise<number>,
        ) {
          const page = await (enabled ? open() : fallback());
          return page + 1;
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        import { selectPage } from './selectPage';
        function _main() {
          const events: string[] = [];
          const tCounts = { o: 0, f: 0 };
          selectPage(
            true,
            () => { tCounts.o = tCounts.o + 1; return Promise.resolve(6); },
            () => { tCounts.f = tCounts.f + 1; return Promise.resolve(8); },
          ).then(v => { events.push('t:' + v + ':' + tCounts.o + ':' + tCounts.f); });
          const fCounts = { o: 0, f: 0 };
          selectPage(
            false,
            () => { fCounts.o = fCounts.o + 1; return Promise.resolve(6); },
            () => { fCounts.f = fCounts.f + 1; return Promise.resolve(8); },
          ).then(v => { events.push('f:' + v + ':' + fCounts.o + ':' + fCounts.f); });
          ht_asyncDrain();
          ht_return(events);
        }
      `),
    ], ['t:7:1:0', 'f:9:0:1'], true, undefined, false, ASYNC_ON);

    expect(suite.result.returnValue).toEqual(['t:7:1:0', 'f:9:0:1']);
    const modBrs = suite.files.find(f => f.path.endsWith('selectPage.brs'))?.getDebugContents() ?? '';
    expect(modBrs).not.toContain('\\INDENT\\');
    expect(modBrs).not.toContain('hs_tmp_');
    expect(modBrs).toContain('__hsAsync_selectPage_step');
  });

  it('covers delayed resolution, rejection, synchronous throws, and captured bindings in named and arrow forms', async () => {
    await compareTrace(`
      function errorText(error: any): string {
        if (typeof error === 'string') {
          return error;
        }
        return (error as Error).message;
      }

      async function selectPageNamed(
        enabled: boolean,
        open: () => Promise<number>,
        fallback: () => Promise<number>,
      ) {
        try {
          const page = await (enabled ? open() : fallback());
          return page + 1;
        } catch (err) {
          return -100;
        }
      }

      async function selectPageRejecting(
        enabled: boolean,
        open: () => Promise<number>,
        fallback: () => Promise<number>,
      ) {
        const page = await (enabled ? open() : fallback());
        return page + 1;
      }

      function driveCase(events: string[]) {
        const pending: {
          resolveNamed?: (v: number) => void;
          resolveArrow?: (v: number) => void;
          rejectArrow?: (reason: any) => void;
        } = {};
        const delta = 1;
        const capturedCounts = { open: 0, fallback: 0 };
        const capturedOpen = () => {
          capturedCounts.open = capturedCounts.open + 1;
          events.push('captured:open');
          return new Promise<number>(resolve => {
            pending.resolveArrow = resolve;
          });
        };
        const capturedFallback = () => {
          capturedCounts.fallback = capturedCounts.fallback + 1;
          events.push('captured:fallback');
          return new Promise<number>((_resolve, reject) => {
            pending.rejectArrow = reject;
          });
        };

        const selectCapturedArrow = async (enabled: boolean, tag: string) => {
          const page = await (enabled ? capturedOpen() : capturedFallback());
          events.push('captured-after:' + tag + '=' + (page + delta));
          return page + delta;
        };

        const delayedCounts = { open: 0, fallback: 0 };
        selectPageNamed(
          true,
          () => {
            delayedCounts.open = delayedCounts.open + 1;
            events.push('named-delayed:open');
            return new Promise<number>(resolve => {
              pending.resolveNamed = resolve;
            });
          },
          () => {
            delayedCounts.fallback = delayedCounts.fallback + 1;
            events.push('named-delayed:fallback');
            return Promise.resolve(8);
          },
        ).then(v => { events.push('named-delayed:res=' + v + ':o=' + delayedCounts.open + ':f=' + delayedCounts.fallback); });

        selectPageNamed(
          false,
          () => { events.push('named-throw:open'); return Promise.resolve(6); },
          () => { events.push('named-throw:fallback'); throw new Error('sync-boom'); },
        ).then(v => { events.push('named-throw:caught=' + v); });

        selectPageRejecting(
          false,
          () => { events.push('named-rej:open'); return Promise.resolve(6); },
          () => { events.push('named-rej:fallback'); return Promise.reject('async-boom'); },
        ).catch(err => { events.push('named-rej:err=' + errorText(err)); });

        selectCapturedArrow(true, 'ok')
          .then(v => { events.push('arrow-delayed:res=' + v + ':o=' + capturedCounts.open + ':f=' + capturedCounts.fallback); });

        selectCapturedArrow(false, 'fail')
          .catch(err => { events.push('arrow-rej:err=' + errorText(err) + ':o=' + capturedCounts.open + ':f=' + capturedCounts.fallback); });

        events.push('before-settle');
        if (pending.resolveNamed) pending.resolveNamed(6);
        if (pending.resolveArrow) pending.resolveArrow(8);
        if (pending.rejectArrow) pending.rejectArrow('late-arrow-err');
        events.push('after-settle');
      }
    `, [
      'named-delayed:open',
      'named-throw:fallback',
      'named-rej:fallback',
      'captured:open',
      'captured:fallback',
      'before-settle',
      'after-settle',
      'named-throw:caught=-100',
      'captured-after:ok=9',
      'named-rej:err=async-boom',
      'named-delayed:res=7:o=1:f=0',
      'arrow-delayed:res=9:o=1:f=1',
      'arrow-rej:err=late-arrow-err:o=1:f=1',
    ]);
  });

  it('emits slow-path preludes before suspension for wrapped conditionals, nested ternaries, multiple awaits, and class methods', async () => {
    const source = `
      function wrapPromise(p: Promise<number>) {
        return p;
      }

      function sumPair(a: number, b: number) {
        return a + b;
      }

      class Loader {
        offset = 1;
        async select(enabled: boolean, open: () => Promise<number>, fallback: () => Promise<number>) {
          const page = await (enabled ? open() : fallback());
          return page + this.offset;
        }
      }

      async function wrappedNamed(
        enabled: boolean,
        open: () => Promise<number>,
        fallback: () => Promise<number>,
      ) {
        const page = await wrapPromise(enabled ? open() : fallback());
        return page + 1;
      }

      async function multiAwait(
        c1: boolean,
        c2: boolean,
        a: () => Promise<number>,
        b: () => Promise<number>,
      ) {
        const arr = [await (c1 ? a() : b()), await (c2 ? a() : b())];
        await (c1 ? a() : b());
        return sumPair(arr[0], arr[1]);
      }

      async function nestedConditional(
        first: boolean,
        second: boolean,
        a: () => Promise<number>,
        b: () => Promise<number>,
        c: () => Promise<number>,
      ) {
        return await (first ? (second ? a() : b()) : c());
      }

      async function savedOperandBeforeAwait(
        enabled: boolean,
        a: () => number,
        b: () => number,
        fetchMore: () => Promise<number>,
      ) {
        return sumPair(enabled ? a() : b(), await fetchMore());
      }

      function driveCase(events: string[]) {
        const bonus = 10;
        const capturedOpen = () => {
          events.push('wac:open');
          return Promise.resolve(6);
        };
        const capturedFallback = () => {
          events.push('wac:fallback');
          return Promise.resolve(8);
        };
        const wrappedArrowCaptured = async (enabled: boolean) => {
          const page = await wrapPromise(enabled ? capturedOpen() : capturedFallback());
          return page + bonus;
        };

        const wrappedArrowPlain = async (
          enabled: boolean,
          open: () => Promise<number>,
          fallback: () => Promise<number>,
        ) => {
          const page = await wrapPromise(enabled ? open() : fallback());
          return page + 1;
        };

        const loader = new Loader();
        loader.select(
          true,
          () => { events.push('cls:open'); return Promise.resolve(6); },
          () => { events.push('cls:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('cls:res=' + v); });

        wrappedNamed(
          false,
          () => { events.push('wn:open'); return Promise.resolve(6); },
          () => { events.push('wn:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('wn:res=' + v); });

        wrappedArrowCaptured(true)
          .then(v => { events.push('wac:res=' + v); });

        wrappedArrowPlain(
          false,
          () => { events.push('wap:open'); return Promise.resolve(6); },
          () => { events.push('wap:fallback'); return Promise.resolve(8); },
        ).then(v => { events.push('wap:res=' + v); });

        multiAwait(
          true,
          false,
          () => { events.push('ma:a'); return Promise.resolve(6); },
          () => { events.push('ma:b'); return Promise.resolve(8); },
        ).then(v => { events.push('ma:res=' + v); });

        nestedConditional(
          true,
          false,
          () => { events.push('nc:a'); return Promise.resolve(1); },
          () => { events.push('nc:b'); return Promise.resolve(6); },
          () => { events.push('nc:c'); return Promise.resolve(8); },
        ).then(v => { events.push('nc:res=' + v); });

        savedOperandBeforeAwait(
          false,
          () => { events.push('so:a'); return 1; },
          () => { events.push('so:b'); return 6; },
          () => { events.push('so:more'); return Promise.resolve(8); },
        ).then(v => { events.push('so:res=' + v); });
      }
    `;

    const expected = [
      'cls:open',
      'wn:fallback',
      'wac:open',
      'wap:fallback',
      'ma:a',
      'nc:b',
      'so:b',
      'so:more',
      'ma:b',
      'cls:res=7',
      'wn:res=9',
      'wac:res=16',
      'wap:res=9',
      'ma:a',
      'nc:res=6',
      'so:res=14',
      'ma:res=14',
    ];

    const suite = await compareTrace(source, expected, ASYNC_ON);
    await compareTrace(source, expected, {
      transpileOptions: { enableAsyncAwait: true, optimizeConditionalAssignments: false },
    });

    const mainBrs = suite.files.find(f => f.path.endsWith('main.brs'))?.getDebugContents() ?? '';
    expect(mainBrs).not.toContain('\\INDENT\\');
    const wrappedStep = mainBrs.slice(
      mainBrs.indexOf('function __hsAsync_wrappedNamed_step'),
      mainBrs.indexOf('function multiAwait'),
    );
    const step0 = wrappedStep.slice(0, wrappedStep.indexOf('else if __hsAsyncState.__hsStep = 1'));
    const step1 = wrappedStep.slice(wrappedStep.indexOf('else if __hsAsyncState.__hsStep = 1'));
    expect(step0).toContain('= function(__hsCondition, m, __hsAsyncState)');
    expect(step0).toContain('__hsAsyncState.__hsAwaited = wrapPromise(');
    expect(step1).not.toContain('= function(__hsCondition');
  });

  it('keeps conditional await operands opt-in when enableAsyncAwait is off (HS-1032) and preserves HS-1150 for arithmetic inside an arm', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function selectPage(enabled: boolean, open: () => Promise<number>, fallback: () => Promise<number>) {
          const page = await (enabled ? open() : fallback());
          return page + 1;
        }
        function _main() {
          selectPage(true, () => Promise.resolve(6), () => Promise.resolve(8));
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitExpressionNotSupported.*/);

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function selectPage(enabled: boolean, open: () => Promise<number>, fallback: () => Promise<number>) {
          const page = await (enabled ? 1 + await open() : fallback());
          return page + 1;
        }
        function _main() {
          selectPage(true, () => Promise.resolve(6), () => Promise.resolve(8));
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });
});
