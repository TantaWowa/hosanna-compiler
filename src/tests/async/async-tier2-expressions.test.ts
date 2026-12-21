import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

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

// Tier-2: expression-level shapes inside async lowerings.
// Each test asserts concrete values that would differ under a miscompile
// (wrong state slot, stale read, dropped wrapper, wrong region routing).
describe('async/await: tier-2 expression shapes', async () => {
  // Item 16: inline `new HsPromise(...)` as the await argument, and awaiting
  // .then() chains (on a method-call receiver and a two-step chain).
  it('awaits inline new HsPromise and .then chains in declarator position', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function makeNum(v: number) {
          return new HsPromise<number>((resolve) => resolve(v));
        }

        class Chainer {
          base = 5;

          makeP(v: number) {
            return new HsPromise<number>((resolve) => resolve(v + this.base));
          }

          async chained(v: number) {
            const doubled = await this.makeP(v).then((x) => x * 2);
            return doubled;
          }
        }

        async function inlineNew(v: number) {
          const r = await new HsPromise<number>((resolve) => resolve(v * 10));
          const s = await new HsPromise<string>((resolve, reject) => resolve('S'));
          return '' + r + s;
        }

        async function twoStepChain() {
          const r = await makeNum(3).then((x) => x + 1).then((x) => x * 2);
          return r;
        }

        function _main() {
          const out = { inline: '', chained: -1, twoStep: -1 };
          inlineNew(4).then((v) => { out.inline = v; });
          const c = new Chainer();
          c.chained(2).then((v) => { out.chained = v; });
          twoStepChain().then((v) => { out.twoStep = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.inline, '40S', 'awaiting inline new HsPromise executor results'),
            ht_testResult(out.chained, 14, 'await this.makeP(v).then(...) method chain ((2+5)*2)'),
            ht_testResult(out.twoStep, 8, 'await of a two-step .then chain ((3+1)*2)'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Item 17: resume-block reads of hoisted locals through template literals,
  // typeof, instanceof, optional chaining (prop + optional call) and nullish
  // coalescing, both as declarator inits and in expression position. The
  // deferred pattern guarantees the reads run after a genuine suspension.
  it('resume block reads hoisted locals via template/typeof/instanceof/optional/nullish', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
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

        class Marker {
          tag = 'M';
          getTag() {
            return this.tag;
          }
        }

        async function reads(holder: Deferred) {
          const x = 3;
          const y = 'hi';
          const inst = new Marker();
          const maybe: any = undefined;
          const obj: any = { prop: 'P' };
          const gate = await makeDeferred(holder);
          const tpl = \`\${x}-\${y}\`;
          const tyStr = typeof y;
          const tyNum = typeof x;
          const isInst = inst instanceof Marker ? 'yes' : 'no';
          const notInst = obj instanceof Marker ? 'yes' : 'no';
          // hs:disable-next-line HS-1163
          const optProp = obj?.prop;
          // hs:disable-next-line HS-1163
          const optMiss = maybe?.prop;
          const missNorm = optMiss ?? 'none';
          const optCall = inst?.getTag?.();
          const nul = maybe ?? 'fb';
          // hs:disable-next-line HS-1163
          const inExpr = 'n=' + (maybe ?? 'q');
          // hs:disable-next-line HS-1163
          return tpl + ':' + tyStr + ':' + tyNum + ':' + isInst + ':' + notInst
            + ':' + optProp + ':' + missNorm + ':' + optCall + ':' + nul
            + ':' + inExpr + ':' + gate;
        }

        function _main() {
          const out = { value: '', beforeResolve: 'unset', afterResolve: 'unset' };
          const d: Deferred = { resolve: undefined, reject: undefined };
          reads(d).then((v) => { out.value = v; });
          out.beforeResolve = out.value === '' ? 'pending' : 'settled';
          d.resolve('go');
          out.afterResolve = out.value === '' ? 'pending' : 'settled';
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.beforeResolve, 'pending', 'reads run only after genuine suspension'),
            ht_testResult(out.afterResolve, 'pending', 'resolving the source does not run the expression continuation inline'),
            ht_testResult(out.value, '3-hi:string:number:yes:no:P:none:M:fb:n=q:go',
              'template/typeof/instanceof/optional/nullish all read state slots correctly'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Item 18: an atomic (await-free) for-of over a HOISTED array in a resume
  // block, mutating a hoisted accumulator; results are read after the loop.
  it('atomic for-of over a hoisted array after an await accumulates correctly', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function sumAfterAwait() {
          const items = [3, 4, 5];
          let acc = '';
          const base = await 100;
          let total = base;
          for (const item of items) {
            total = total + item;
            acc = acc + '.' + item;
          }
          const tail = await 1;
          return acc + '=' + total + '/' + tail;
        }

        function _main() {
          const out = { value: '' };
          sumAfterAwait().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, '.3.4.5=112/1',
              'for each over a state-hoisted array mutates hoisted locals, visible after a later await'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Item 19: boolean-typed declarator whose init is an await of a non-boolean
  // value: the declarator must wrap the resume-value read in hs_truthy.
  it('boolean-typed declarator coerces awaited non-boolean values with JS truthiness', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function give(v: any) {
          return v;
        }

        async function f() {
          const truthy: boolean = await give('yes');
          const zero: boolean = await give(0);
          const undef: boolean = await give(undefined);
          const one: boolean = await give(1);
          return (truthy ? 'T' : 'F') + (zero ? 'T' : 'F') + (undef ? 'T' : 'F') + (one ? 'T' : 'F');
        }

        function _main() {
          const out = { value: '' };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'TFFT', 'const ok: boolean = await f() applies hs_truthy to the resume value'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Item 20a: throwing non-Error values (string, plain object) after an await:
  // caught by an async-lowered catch in the same function, and propagated out
  // to the caller's .catch. Normalizes string-vs-exception-AA shape so the
  // assertion survives either representation while still catching wrong values.
  it('non-Error throws (string, object) cross region boundaries into catch and caller .catch', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        function normText(e: any) {
          if (typeof e === 'string') {
            return e;
          }
          // hs:disable-next-line HS-1163
          return e.message;
        }

        async function throwText() {
          const t = await 1;
          throw 'plain-text';
          return '' + t;
        }

        async function throwObj() {
          const t = await 1;
          throw { code: 42, note: 'obj' };
          return '' + t;
        }

        async function catchesText() {
          try {
            const v = await 1;
            throw 'inner-text';
          } catch (e: any) {
            const tail = await 'tail';
            // hs:disable-next-line HS-1163
            return normText(e) + ':' + tail;
          }
          return 'unreachable';
        }

        async function catchesObj() {
          try {
            const v = await 1;
            throw { code: 7, label: 'seven' };
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            return '' + e.code + ':' + e.label;
          }
          return 'unreachable';
        }

        function _main() {
          const out = { text: '', objCode: -1, objNote: '', caughtText: '', caughtObj: '' };
          throwText().catch((e) => { out.text = normText(e); });
          throwObj().catch((e) => {
            // hs:disable-next-line HS-1163
            out.objCode = e.code;
            // hs:disable-next-line HS-1163
            out.objNote = e.note;
          });
          catchesText().then((v) => { out.caughtText = v; });
          catchesObj().then((v) => { out.caughtObj = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.text, 'plain-text', 'thrown string reaches caller .catch'),
            ht_testResult(out.objCode, 42, 'thrown object custom field .code reaches caller .catch'),
            ht_testResult(out.objNote, 'obj', 'thrown object custom field .note reaches caller .catch'),
            ht_testResult(out.caughtText, 'inner-text:tail', 'thrown string caught across region boundary; awaits work in catch'),
            ht_testResult(out.caughtObj, '7:seven', 'thrown object caught across region boundary keeps fields'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Item 20b: a NATIVE BrightScript runtime error (method call on invalid)
  // raised in a resume block inside an async-lowered try/catch spanning a
  // suspension. Only asserts it is caught and the error value is truthy —
  // the exact exception shape is not over-asserted.
  it('native runtime error in a resume block is caught by async-lowered try/catch', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function nativeCrash() {
          const obj: any = undefined;
          const t = await 1;
          try {
            const mid = await 2;
            // hs:disable-next-line HS-1163
            const bad = obj.someMethod();
            // hs:disable-next-line HS-1163
            return 'no-crash:' + bad;
          } catch (e: any) {
            if (e) {
              return 'caught-truthy:' + t;
            }
            return 'caught-falsy';
          }
          return 'unreachable';
        }

        function _main() {
          const out = { value: '' };
          nativeCrash().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'caught-truthy:1',
              'method call on invalid inside a suspended try region routes to the catch region'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  // Item 21: default params referencing an earlier param and `this`, optional
  // params, and explicitly passing undefined to trigger a default — all on
  // async (lowered) functions where params are hoisted into the state AA.
  it('default and optional params on async functions, incl. earlier-param and this references', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function withDefaults(a: number, b: number = a + 1) {
          const t = await 1;
          return '' + a + '-' + b + '-' + t;
        }

        class Svc {
          base = 7;

          async scaled(v: number, offset: number = this.base) {
            const t = await 1;
            return v + offset + t;
          }
        }

        async function withOptional(a: number, x?: number) {
          const t = await 1;
          const eff = x ?? -1;
          return '' + a + '/' + eff + '/' + t;
        }

        function _main() {
          const out = { omitted: '', explicitUndef: '', provided: '', thisDefault: -1, thisProvided: -1, optOmitted: '', optProvided: '' };
          withDefaults(5).then((v) => { out.omitted = v; });
          withDefaults(5, undefined).then((v) => { out.explicitUndef = v; });
          withDefaults(5, 9).then((v) => { out.provided = v; });
          const s = new Svc();
          s.scaled(10).then((v) => { out.thisDefault = v; });
          s.scaled(10, 1).then((v) => { out.thisProvided = v; });
          withOptional(2).then((v) => { out.optOmitted = v; });
          withOptional(2, 8).then((v) => { out.optProvided = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.omitted, '5-6-1', 'omitted arg uses default referencing earlier param'),
            ht_testResult(out.explicitUndef, '5-6-1', 'explicit undefined triggers the default'),
            ht_testResult(out.provided, '5-9-1', 'provided arg overrides the default'),
            ht_testResult(out.thisDefault, 18, 'method default referencing this.base applies (10+7+1)'),
            ht_testResult(out.thisProvided, 12, 'method default overridden by explicit arg (10+1+1)'),
            ht_testResult(out.optOmitted, '2/-1/1', 'omitted optional param is undefined -> nullish fallback'),
            ht_testResult(out.optProvided, '2/8/1', 'provided optional param flows into hoisted state'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
