import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

// Closure capture inside async functions is the hardest interaction in the
// lowering: hoisted locals no longer exist as BRS locals (they live on the
// state AA), so every closure-creation site inside any step-machine region
// must snapshot them from __hsAsyncState.<name> instead of the raw name.
// These tests create closures in every region kind and assert values that
// would differ if a capture were stale, missing, or read the wrong storage.
describe('async/await: closure capture across step regions', async () => {
  it('closure created BEFORE an await keeps its creation-time snapshot when invoked AFTER resume', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          let n = 1;
          const readN = () => n;
          n = 2;
          const mid = await 10;
          const after = readN();
          return '' + after + ':' + n + ':' + mid;
        }

        function _main() {
          const out = { value: '' };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            // capture semantics match non-async closures: snapshot at creation (1),
            // while the spine reassignment (2) is visible through the state AA
            ht_testResult(out.value, '1:2:10', 'pre-await closure snapshot survives suspension'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closures created in DIFFERENT resume blocks snapshot the hoisted local at different times', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          let v = 'a';
          const first = await 1;
          const readerA = () => v;
          v = 'b';
          const second = await 2;
          const readerB = () => v;
          return readerA() + readerB() + v + first + second;
        }

        function _main() {
          const out = { value: '' };
          f().then((r) => { out.value = r; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'abb12', 'per-resume-block snapshots are independent'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closure in a class method captures this AND a hoisted param across suspension', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class Tagger {
          tag = 'T';

          async run(p: string) {
            const mk = () => this.tag + ':' + p;
            const x = await 1;
            this.tag = 'U';
            return mk() + x;
          }
        }

        function _main() {
          const out = { value: '' };
          new Tagger().run('arg').then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            // this is captured by REFERENCE (arrow this = instance), so the
            // post-await mutation of this.tag IS visible; the param is a snapshot
            ht_testResult(out.value, 'U:arg1', 'this reference + param snapshot both survive the await'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('object-typed captures share the reference: closure mutations are visible across awaits', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          const acc = { total: 0 };
          const bump = (n: number) => { acc.total = acc.total + n; };
          bump(1);
          await 0;
          bump(2);
          const t1 = acc.total;
          await 0;
          bump(3);
          return t1 * 100 + acc.total;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 306, 'closure invoked in two different resume blocks mutates the shared object'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closure created inside a FLATTENED if-branch resume block captures branch-local + outer hoisted locals', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f(flag: boolean) {
          const base = 10;
          let out = '';
          if (flag) {
            const inBranch = await 1;
            const mk = () => base + inBranch;
            out = 'b:' + mk();
          } else {
            out = 'e';
          }
          const tail = await 'x';
          return out + ':' + tail;
        }

        function _main() {
          const out = { t: '', f: '' };
          f(true).then((v) => { out.t = v; });
          f(false).then((v) => { out.f = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.t, 'b:11:x', 'branch closure captures awaited branch local and outer const'),
            ht_testResult(out.f, 'e:x', 'sync branch unaffected'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closure created inside a FLATTENED catch handler captures the hoisted catch param', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function failing() {
          throw new Error('boom');
          return 0;
        }

        async function g() {
          try {
            const v = await failing();
            return 'no:' + v;
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            const mk = () => 'caught:' + e.message;
            const pad = await 'p';
            return mk() + ':' + pad;
          }
        }

        function _main() {
          const out = { value: '' };
          g().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'caught:boom:p', 'catch-handler closure reads the state-hoisted error param, then survives a further await'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closure inside the AWAITED EXPRESSION itself (then-chain callback) captures hoisted locals', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function makeP(v: number) {
          return new HsPromise<number>((resolve) => resolve(v));
        }

        async function f() {
          const factor = 3;
          const r = await makeP(2).then((v) => v * factor);
          const r2 = await makeP(5).then((v) => v + factor).then((v) => v * 10);
          return r + r2;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 86, 'then-callbacks in suspend blocks capture state-hoisted locals (6 + 80)'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('NESTED closures reach hoisted locals through the scope chain', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          const outer = 5;
          const mk = () => {
            const inner = () => outer + 1;
            return inner();
          };
          const x = await 1;
          const viaChain = mk();
          return viaChain + x;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 7, 'closure-in-closure resolves the hoisted capture through __hsScope chain'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('mixed providers: closure in an ATOMIC branch captures a plain BRS local AND a state-hoisted local', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f(flag: boolean) {
          const hoistedVal = 7;
          let result = -1;
          if (flag) {
            const localOnly = 5;
            const mk = () => localOnly + hoistedVal;
            result = mk();
          }
          const tail = await 100;
          return result + tail;
        }

        function _main() {
          const out = { on: -1, off: -1 };
          f(true).then((v) => { out.on = v; });
          f(false).then((v) => { out.off = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.on, 112, 'atomic-region local (plain) + spine local (state field) in one scope snapshot'),
            ht_testResult(out.off, 99, 'untouched path'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closures created in an ATOMIC loop inside an async body snapshot per-iteration values', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          const fns: Array<() => number> = [];
          const offset = 10;
          for (let i = 0; i < 3; i = i + 1) {
            fns.push(() => i + offset);
          }
          const tail = await 1;
          return fns[0]() + fns[2]() + tail;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 23, 'loop closures capture iteration snapshot + hoisted offset (10 + 12 + 1)'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('a closure handed OUT of the async function keeps working after the function completed', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Sink {
          fn: (() => number) | undefined;
        }

        async function f(sink: Sink) {
          const secret = 40;
          const boost = await 2;
          sink.fn = () => secret + boost;
          return 'done';
        }

        function _main() {
          const out = { status: '', got: -1 };
          const sink: Sink = { fn: undefined };
          f(sink).then((v) => { out.status = v; });
          ht_asyncDrain();
          if (sink.fn !== undefined) {
            out.got = sink.fn();
          }
          ht_return([
            ht_testResult(out.status, 'done', 'async function completed'),
            ht_testResult(out.got, 42, 'escaped closure reads captures after the state machine finished'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('closures survive GENUINE suspension: created before a pending await, invoked after late resolve', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Deferred {
          resolve: ((v: string) => void) | undefined;
        }

        function makeDeferred(holder: Deferred) {
          return new HsPromise<string>((resolve) => {
            holder.resolve = resolve;
          });
        }

        async function f(holder: Deferred) {
          const salt = 'S';
          const season = (v: string) => salt + '(' + v + ')';
          const late = await makeDeferred(holder);
          return season(late);
        }

        function _main() {
          const out = { value: '', wasSuspended: false, afterResolve: false };
          const d: Deferred = { resolve: undefined };
          f(d).then((v) => { out.value = v; });
          out.wasSuspended = out.value === '';
          d.resolve('late');
          out.afterResolve = out.value === '';
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.wasSuspended, true, 'function was genuinely suspended'),
            ht_testResult(out.afterResolve, true, 'late resolve does not invoke the captured continuation inline'),
            ht_testResult(out.value, 'S(late)', 'closure snapshot survived a real suspension and drove after resume'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('shorthand object properties of hoisted locals read the state AA', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          const factor = 9;
          const before = { factor };
          const mid = await 1;
          const after = { factor };
          return before.factor * 100 + after.factor + mid;
        }

        function _main() {
          const out = { value: -1 };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 910, 'shorthand {factor} works in entry and resume blocks'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('writes to captured locals from inside closures are still banned (HS-1023) in async bodies', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          let n = 1;
          const bad = () => {
            n = 2;
          };
          bad();
          const x = await 1;
          return n + x;
        }

        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*ClosureVariableModification.*/, false, ASYNC_ON);
  });
});
