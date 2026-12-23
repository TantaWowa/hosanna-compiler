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

describe('async/await: conditional initializers and guards', () => {
  it('evaluates condition once, skips fetch on cache hit, and forwards fulfillment/rejection on miss', async () => {
    const suite = await compareTrace(`
      async function load(events: string[], checkCached: () => boolean, fetchValue: () => Promise<number>) {
        const result = checkCached() ? 42 : await fetchValue();
        events.push('after:' + result);
        return result;
      }

      function driveCase(events: string[]) {
        const hit = { checks: 0, fetches: 0 };
        load(
          events,
          () => { hit.checks = hit.checks + 1; events.push('hit-check:' + hit.checks); return true; },
          () => { hit.fetches = hit.fetches + 1; events.push('hit-fetch:' + hit.fetches); return Promise.resolve(99); },
        ).then(value => { events.push('hit-resolved:' + value + ':fetches=' + hit.fetches); });

        const miss = { checks: 0, fetches: 0 };
        load(
          events,
          () => { miss.checks = miss.checks + 1; events.push('miss-check:' + miss.checks); return false; },
          () => { miss.fetches = miss.fetches + 1; events.push('miss-fetch:' + miss.fetches); return Promise.resolve(99); },
        ).then(value => { events.push('miss-resolved:' + value + ':fetches=' + miss.fetches); });

        const fail = { checks: 0, fetches: 0 };
        load(
          events,
          () => { fail.checks = fail.checks + 1; events.push('fail-check:' + fail.checks); return false; },
          () => { fail.fetches = fail.fetches + 1; events.push('fail-fetch:' + fail.fetches); return Promise.reject('boom'); },
        // hs:disable-next-line HS-1163
        ).catch(err => { events.push('fail-rejected:' + err + ':fetches=' + fail.fetches); });

        events.push('caller-done');
      }
    `, [
      'hit-check:1',
      'after:42',
      'miss-check:1',
      'miss-fetch:1',
      'fail-check:1',
      'fail-fetch:1',
      'caller-done',
      'hit-resolved:42:fetches=0',
      'after:99',
      'miss-resolved:99:fetches=1',
      'fail-rejected:boom:fetches=1',
    ]);

    const mainBrs = suite.files.find(f => f.path.endsWith('main.brs'))?.getDebugContents() ?? '';
    expect(mainBrs).toContain('__hsAsync_load_step');
    expect(mainBrs).not.toContain('hs_ternary');
  });

  it('supports await in the consequent (reverse arm) and in both arms without starting the skipped request', async () => {
    await compareTrace(`
      async function loadRecommendations(events: string[], shouldFetch: () => boolean, fetchRecs: () => Promise<string>) {
        const recs = shouldFetch() ? await fetchRecs() : 'fallback';
        events.push('recs-after:' + recs);
        return recs;
      }

      async function loadEither(
        events: string[],
        usePrimary: () => boolean,
        fetchPrimary: () => Promise<string>,
        fetchSecondary: () => Promise<string>,
      ) {
        const picked = usePrimary() ? await fetchPrimary() : await fetchSecondary();
        events.push('either-after:' + picked);
        return picked;
      }

      function driveCase(events: string[]) {
        const skip = { calls: 0 };
        loadRecommendations(
          events,
          () => { events.push('rec-skip-check'); return false; },
          () => { skip.calls = skip.calls + 1; events.push('rec-skip-fetch'); return Promise.resolve('remote'); },
        ).then(v => { events.push('rec-skip:' + v + ':calls=' + skip.calls); });

        const active = { calls: 0 };
        loadRecommendations(
          events,
          () => { events.push('rec-run-check'); return true; },
          () => { active.calls = active.calls + 1; events.push('rec-run-fetch'); return Promise.resolve('remote'); },
        ).then(v => { events.push('rec-run:' + v + ':calls=' + active.calls); });

        const either = { primary: 0, secondary: 0 };
        loadEither(
          events,
          () => { events.push('either-check'); return true; },
          () => { either.primary = either.primary + 1; events.push('primary-fetch'); return Promise.resolve('P'); },
          () => { either.secondary = either.secondary + 1; events.push('secondary-fetch'); return Promise.resolve('S'); },
        ).then(v => { events.push('either-res:' + v + ':p=' + either.primary + ':s=' + either.secondary); });

        events.push('caller-done');
      }
    `, [
      'rec-skip-check',
      'recs-after:fallback',
      'rec-run-check',
      'rec-run-fetch',
      'either-check',
      'primary-fetch',
      'caller-done',
      'rec-skip:fallback:calls=0',
      'recs-after:remote',
      'either-after:P',
      'rec-run:remote:calls=1',
      'either-res:P:p=1:s=0',
    ]);
  });

  it('works with a captured setter in an async arrow for immediate and deferred settlements', async () => {
    await compareTrace(`
      function onMount(callback: () => void) {
        callback();
      }

      function driveCase(events: string[]) {
        const setValue = (label: string, value: number) => {
          events.push('set:' + label + '=' + value);
        };

        const deferred: { resolve?: (v: number) => void } = {};
        const counts = { cached: 0, deferred: 0 };

        onMount(async () => {
          const cached = true;
          const result = cached ? 42 : await (() => {
            counts.cached = counts.cached + 1;
            return Promise.resolve(100);
          })();
          setValue('cached', result);
        });

        onMount(async () => {
          const cached = false;
          const result = cached ? 42 : await new Promise<number>(resolve => {
            counts.deferred = counts.deferred + 1;
            events.push('deferred-started');
            deferred.resolve = resolve;
          });
          setValue('deferred', result);
        });

        events.push('before-resolve:cachedCalls=' + counts.cached + ':deferredCalls=' + counts.deferred);
        if (deferred.resolve) {
          deferred.resolve(77);
        }
        events.push('after-resolve');
      }
    `, [
      'set:cached=42',
      'deferred-started',
      'before-resolve:cachedCalls=0:deferredCalls=1',
      'after-resolve',
      'set:deferred=77',
    ]);
  });

  it('preserves try/catch/finally, runs following statements once, and works with deferred rejections', async () => {
    await compareTrace(`
      function errorText(error: any): string {
        if (typeof error === 'string') {
          return error;
        }
        return (error as Error).message;
      }

      async function guarded(
        events: string[],
        label: string,
        cached: boolean,
        fetchValue: () => Promise<number>,
      ) {
        try {
          const result = cached ? 42 : await fetchValue();
          events.push(label + ':after-init:' + result);
          const bonus = await Promise.resolve(result + 1);
          events.push(label + ':after-second:' + bonus);
          return bonus;
        } catch (error) {
          events.push(label + ':caught:' + errorText(error));
          return -1;
        } finally {
          events.push(label + ':finally');
        }
      }

      function driveCase(events: string[]) {
        const pending: { reject?: (reason: any) => void } = {};

        guarded(events, 'hit', true, () => {
          events.push('hit:should-not-run');
          return Promise.resolve(0);
        }).then(v => { events.push('hit:done:' + v); });

        guarded(events, 'ok', false, () => {
          events.push('ok:fetch');
          return Promise.resolve(10);
        }).then(v => { events.push('ok:done:' + v); });

        guarded(events, 'sync-throw', false, () => {
          events.push('sync-throw:fetch');
          throw new Error('sync-err');
        }).then(v => { events.push('sync-throw:done:' + v); });

        guarded(events, 'defer-reject', false, () => {
          events.push('defer-reject:fetch');
          return new Promise<number>((_resolve, reject) => {
            pending.reject = reject;
          });
        }).then(v => { events.push('defer-reject:done:' + v); });

        events.push('before-reject');
        if (pending.reject) {
          pending.reject('late-err');
        }
        events.push('after-reject');
      }
    `, [
      'hit:after-init:42',
      'ok:fetch',
      'sync-throw:fetch',
      'sync-throw:caught:sync-err',
      'sync-throw:finally',
      'defer-reject:fetch',
      'before-reject',
      'after-reject',
      'hit:after-second:43',
      'hit:finally',
      'ok:after-init:10',
      'sync-throw:done:-1',
      'defer-reject:caught:late-err',
      'defer-reject:finally',
      'hit:done:43',
      'ok:after-second:11',
      'ok:finally',
      'defer-reject:done:-1',
      'ok:done:11',
    ]);
  });

  it('handles awaited call arguments in an arm, boolean coercion, class methods, logical tests and optimizeConditionalAssignments=false', async () => {
    const source = `
      function doubleIt(n: number) {
        return n * 2;
      }

      function asAny(v: any): any {
        return v;
      }

      class Repo {
        fallback = 7;

        async load(entry: { valid?: boolean; value?: number } | undefined, fetchValue: () => Promise<number>) {
          const result = (entry && entry.valid) ? (entry.value as number) : doubleIt(await fetchValue());
          const ok: boolean = (entry && entry.valid) ? asAny('yes') : await Promise.resolve(asAny(0));
          return result + (ok ? 100 : 0);
        }
      }

      function driveCase(events: string[]) {
        const repo = new Repo();
        const hit = { calls: 0 };
        repo.load({ valid: true, value: 5 }, () => {
          hit.calls = hit.calls + 1;
          return Promise.resolve(20);
        }).then(v => { events.push('hit:' + v + ':calls=' + hit.calls); });

        const miss = { calls: 0 };
        repo.load(undefined, () => {
          miss.calls = miss.calls + 1;
          return Promise.resolve(20);
        }).then(v => { events.push('miss:' + v + ':calls=' + miss.calls); });
      }
    `;

    const expected = ['hit:105:calls=0', 'miss:40:calls=1'];
    await compareTrace(source, expected, ASYNC_ON);
    await compareTrace(source, expected, {
      transpileOptions: { enableAsyncAwait: true, optimizeConditionalAssignments: false },
    });
  });

  it('suspends only at reached if and else-if tests, including pending and rejected checks', async () => {
    await compareTrace(`
      async function choose(events: string[], label: string, gate: Promise<boolean>, second: boolean) {
        try {
          if (await gate) {
            events.push(label + ':first');
          } else if (await check(events, label, second)) {
            events.push(label + ':second');
          } else {
            events.push(label + ':last');
          }
        } catch (error) {
          events.push(label + ':caught');
        }
        events.push(label + ':done');
      }

      function check(events: string[], label: string, value: boolean) {
        events.push(label + ':check');
        return Promise.resolve(value);
      }

      function driveCase(events: string[]) {
        const pending: { resolve?: (value: boolean) => void; reject?: (error: string) => void } = {};
        choose(events, 'yes', Promise.resolve(true), false);
        choose(events, 'no', Promise.resolve(false), false);
        choose(events, 'late', new Promise<boolean>(resolve => { pending.resolve = resolve; }), true);
        choose(events, 'fail', new Promise<boolean>((resolve, reject) => { pending.reject = reject; }), true);
        events.push('before-settle');
        if (pending.resolve) pending.resolve(false);
        if (pending.reject) pending.reject('failed');
        events.push('after-settle');
      }
    `, [
      'before-settle', 'after-settle',
      'yes:first', 'yes:done', 'no:check', 'late:check', 'fail:caught', 'fail:done',
      'no:last', 'no:done', 'late:second', 'late:done',
    ]);
  });

  it('preserves falsy and truthy operand values and only evaluates selected guards once', async () => {
    await compareTrace(`
      function mark(events: string[], label: string, value: string) {
        events.push(label);
        return value;
      }

      async function inspect(events: string[], cached?: string) {
        const empty = mark(events, 'left-and', '') && await mark(events, 'skip-and', 'x');
        const hit = mark(events, 'left-or', 'hit') || await mark(events, 'skip-or', 'x');
        const zero = await Promise.resolve(0) ?? await mark(events, 'skip-zero', 'x');
        const off = await Promise.resolve(false) ?? await mark(events, 'skip-false', 'x');
        const text = await Promise.resolve('') ?? await mark(events, 'skip-empty', 'x');
        events.push('values:' + empty + ':' + hit + ':' + String(zero) + ':' + String(off) + ':' + text);
        const fallback = cached ?? await mark(events, 'fallback', 'default');
        const selected = (await mark(events, 'check-and', 'yes')) && await mark(events, 'right-and', 'chosen');
        const other = (await mark(events, 'check-or', '')) || await mark(events, 'right-or', 'other');
        events.push(fallback + ':' + selected + ':' + other);
      }

      function driveCase(events: string[]) {
        inspect(events);
        events.push('caller');
      }
    `, [
      'left-and', 'left-or', 'caller', 'values::hit:0:false:', 'fallback',
      'check-and', 'right-and', 'check-or', 'right-or', 'default:chosen:other',
    ]);
  });

  it('keeps nested guard arguments, array elements and assignment targets in source order', async () => {
    const source = `
      function mark(events: string[], value: string) {
        events.push(value);
        return value;
      }

      function combine(a: string, b: string, c: string) {
        return a + b + c;
      }

      function target(events: string[], holder: { value: string }) {
        events.push('target');
        return holder;
      }

      async function inspect(events: string[], holder: { value: string }) {
        target(events, holder).value = (await Promise.resolve(true))
          ? combine(mark(events, 'a'), (await false) ? mark(events, 'skip') : combine(mark(events, 'b'), await mark(events, 'c'), 'd'), await mark(events, 'e'))
          : await mark(events, 'skip-outer');
        const parts = [mark(events, 'f'), (await false) ? 'skip' : await mark(events, 'g'), true && await mark(events, 'h')];
        events.push(holder.value + parts.join(''));
        return await ((await true) ? await mark(events, 'i') : mark(events, 'skip-return'));
      }

      function driveCase(events: string[]) {
        inspect(events, { value: '' }).then(value => { events.push('done:' + value); });
        events.push('caller');
      }
    `;
    const expected = ['target', 'caller', 'a', 'b', 'c', 'e', 'f', 'g', 'h', 'abcdefgh', 'i', 'done:i'];
    await compareTrace(source, expected);
    await compareTrace(source, expected, { transpileOptions: { enableAsyncAwait: true, optimizeConditionalAssignments: false } });
  });

  it('skips nested right-hand calls and routes a selected rejection through catch', async () => {
    await compareTrace(`
      function read(events: string[], name: string) {
        events.push(name);
        return Promise.reject<string>('failure');
      }

      async function inspect(events: string[], ready: boolean) {
        try {
          ready && events.push(await read(events, 'selected'));
          if ((await Promise.resolve(ready)) && (await read(events, 'skipped'))) {
            events.push('unreachable');
          }
          return (await Promise.resolve(ready)) ? 'yes' : 'no';
        } catch (error) {
          events.push('caught');
          return 'recovered';
        }
      }

      function driveCase(events: string[]) {
        inspect(events, false).then(value => { events.push(value); });
        inspect(events, true).then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['selected', 'caller', 'caught', 'recovered', 'no']);
  });

  it('runs nested synchronous helpers only on selected paths in a concise arrow', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const mark = (value: string) => {
          events.push(value);
          return value;
        };
        const choose = async (key: string, ready: boolean) => (await ready)
          ? (key || mark('empty')) || await mark('skip-fallback')
          : (key ? mark('miss') : mark('skip'));
        choose('hit', true).then(value => { events.push('done:' + value); });
        choose('', true).then(value => { events.push('done:' + value); });
        choose('key', false).then(value => { events.push('done:' + value); });
        events.push('caller');
      }
    `, ['caller', 'empty', 'miss', 'done:hit', 'done:empty', 'done:miss']);
  });

  it('treats a missing boolean as false and skips later operands on a rejected test', async () => {
    const suite = await compareTrace(`
      async function inspect(events: string[], value: Promise<boolean | undefined>) {
        try {
          if (await value) events.push('unexpected');
          const selected = (await value) ? 'yes' : 'no';
          events.push(selected);
          selected && events.push(await Promise.resolve('called'));
          return (await value) ?? (await Promise.resolve(false));
        } catch (error) {
          events.push('caught');
          return true;
        }
      }

      function driveCase(events: string[]) {
        inspect(events, Promise.resolve(undefined)).then(value => { events.push(String(value)); });
        inspect(events, Promise.reject('missing')).then(value => { events.push(String(value)); });
        events.push('caller');
      }
    `, ['caller', 'caught', 'no', 'true', 'called', 'false']);
    const brs = suite.files.find(f => f.path.endsWith('main.brs'))?.getDebugContents() ?? '';
    expect(brs).not.toContain('if __hsAsyncState.__hsResumeValue');
  });

  it('discards a guarded call as a statement without requiring a return value', async () => {
    await compareTrace(`
      function enter(events: string[]) {
        events.push('inside');
        return Promise.resolve('logged');
      }

      async function inspect(events: string[], ready: boolean) {
        ready && console.debug(await enter(events));
        events.push('after');
      }

      function driveCase(events: string[]) {
        inspect(events, false);
        inspect(events, true);
        events.push('caller');
      }
    `, ['after', 'inside', 'caller', 'after']);
  });

  it('waits for the selected guard in finally and lets rejection replace a pending return', async () => {
    await compareTrace(`
      async function finish(events: string[], label: string, gate: Promise<boolean>) {
        try {
          return label;
        } finally {
          if (await gate) {
            events.push(await Promise.resolve('cleanup'));
          }
          events.push(label + ':end');
        }
      }

      function driveCase(events: string[]) {
        const pending: { resolve?: (value: boolean) => void } = {};
        finish(events, 'skip', Promise.resolve(false)).then(value => { events.push(value); });
        finish(events, 'fail', Promise.reject('blocked')).catch(() => { events.push('caught'); });
        finish(events, 'late', new Promise<boolean>(resolve => { pending.resolve = resolve; }))
          .then(value => { events.push(value); });
        if (pending.resolve) pending.resolve(true);
        events.push('caller');
      }
    `, ['caller', 'skip:end', 'skip', 'caught', 'cleanup', 'late:end', 'late']);
  });

  it('keeps conditional awaits opt-in when enableAsyncAwait is off (HS-1032)', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function load(cached: boolean, fetchValue: () => Promise<number>) {
          const result = cached ? 42 : await fetchValue();
          return result;
        }
        function _main() {
          load(true, () => Promise.resolve(1));
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitExpressionNotSupported.*/);
  });

  it('preserves HS-1150 diagnostics for unsupported conditional and compound await positions', async () => {
    const unsupportedSnippets = [
      `const result = (await fetchFlag()) === true ? 42 : 0; return result;`,
      `if (!(await fetchFlag())) return 1; return 0;`,
      `const result = cached ? 42 : 1 + await fetchValue(); return result;`,
      `const result = cached && (1 + await fetchValue()); return result;`,
      `return cached ? 42 : (await fetchValue()).toString();`,
      `const a = cached ? 42 : await fetchValue(), b = 1; return a + b;`,
    ];

    for (const body of unsupportedSnippets) {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/promises.ts', promises),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { HsPromise } from './promises';
          async function fetchFlag() { return true; }
          async function load(cached: boolean, fetchValue: () => Promise<number>) {
            ${body}
          }
          function _main() {
            load(false, () => Promise.resolve(1));
            ht_return([ht_testResult(1, 1)]);
          }
        `),
      ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
    }
  });
});
