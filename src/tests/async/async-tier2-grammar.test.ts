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

// Tier-1 items 9-10 and tier-2 items 11-15: compound assignment in resume
// blocks, interface-typed dispatch of async methods, else-if/both-branch
// awaits, mixed return/throw branch joins, bare block flattening, three-level
// try-in-if-in-try routing, and degenerate return/terminal shapes.
describe('async/await: tier-2 grammar', async () => {
  it('compound assignment (+=, *=, string +=) and ++ on hoisted locals in resume blocks', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function accumulate() {
          let total = 0;
          let count = 0;
          let product = 2;
          let msg = 'a';
          count++;
          const v1 = await 5;
          total += v1;
          count++;
          product *= 3;
          msg += 'b';
          const v2 = await 10;
          total += v2;
          count++;
          product *= v2;
          msg += 'c';
          return msg + ':' + total + ':' + count + ':' + product;
        }

        function _main() {
          const out = { value: '' };
          accumulate().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'abc:15:3:60', 'compound assigns and ++ mutate state slots across two awaits'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('async method through an interface-typed reference: await, .then, and indexed dynamic dispatch', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface IAuth {
          login(user: string): any;
        }

        class AuthService implements IAuth {
          prefix = 'tok';

          async login(user: string) {
            const t = await this.prefix;
            return t + ':' + user;
          }
        }

        async function useIface() {
          const svc: IAuth = new AuthService();
          const r = await svc.login('ann');
          // hs:disable-next-line HS-1163
          return 'via-iface:' + r;
        }

        function _main() {
          const out = { awaited: '', thened: '', indexed: '' };
          useIface().then((v) => { out.awaited = v; });
          const svc2: IAuth = new AuthService();
          // hs:disable-next-line HS-1163
          svc2.login('bob').then((v: string) => { out.thened = v; });
          const dyn: any = new AuthService();
          // hs:disable-next-line HS-1163
          const p: any = dyn['login']('dyn');
          // hs:disable-next-line HS-1163
          p.then((v: string) => { out.indexed = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.awaited, 'via-iface:tok:ann', 'await through an interface-typed reference'),
            ht_testResult(out.thened, 'tok:bob', 'plain .then consumption through an interface-typed reference'),
            ht_testResult(out.indexed, 'tok:dyn', 'indexed dynamic dispatch of an async method'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('else-if chains with awaiting arms and awaits in BOTH branches of one if', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function grade(n: number) {
          let label = '';
          if (n > 10) {
            label = 'big';
          } else if (n > 5) {
            const v = await 'mid';
            label = v + n;
          } else {
            label = 'small';
          }
          const tail = await '!';
          return label + tail;
        }

        async function both(flag: boolean) {
          let r = '';
          if (flag) {
            const a = await 'T';
            r = 'then:' + a;
          } else {
            const b = await 'F';
            r = 'else:' + b;
          }
          const tail = await 9;
          return r + ':' + tail;
        }

        function _main() {
          const out = { big: '', mid: '', small: '', t: '', f: '' };
          grade(20).then((v) => { out.big = v; });
          grade(7).then((v) => { out.mid = v; });
          grade(1).then((v) => { out.small = v; });
          both(true).then((v) => { out.t = v; });
          both(false).then((v) => { out.f = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.big, 'big!', 'sync if-arm joins past awaiting else-if arm'),
            ht_testResult(out.mid, 'mid7!', 'awaiting else-if arm resumes and joins'),
            ht_testResult(out.small, 'small!', 'final else joins the same continuation'),
            ht_testResult(out.t, 'then:T:9', 'await in then-branch joins'),
            ht_testResult(out.f, 'else:F:9', 'await in else-branch joins'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('one branch returns while the other falls to the join; one branch awaits while the other throws', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function maybeReturn(flag: boolean) {
          let note = 'start';
          if (flag) {
            const v = await 'early';
            return 'ret:' + v;
          } else {
            note = note + '-fell';
          }
          const tail = await 'join';
          return note + ':' + tail;
        }

        async function awaitOrThrow(flag: boolean) {
          if (flag) {
            const v = await 'ok';
            return 'got:' + v;
          } else {
            throw new Error('branch-boom');
          }
        }

        function _main() {
          const out = { ret: '', fell: '', got: '', err: '' };
          maybeReturn(true).then((v) => { out.ret = v; });
          maybeReturn(false).then((v) => { out.fell = v; });
          awaitOrThrow(true).then((v) => { out.got = v; });
          awaitOrThrow(false).catch((e: any) => { out.err = (e as Error).message; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.ret, 'ret:early', 'awaiting branch returns without touching the join'),
            ht_testResult(out.fell, 'start-fell:join', 'non-returning branch falls through to the join await'),
            ht_testResult(out.got, 'got:ok', 'awaiting branch resolves'),
            ht_testResult(out.err, 'branch-boom', 'throwing sibling branch rejects and is caught by caller .catch'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('bare block statements containing awaits flatten with correct state (incl. nested block)', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function blocks() {
          let acc = 'x';
          {
            const a = await 1;
            acc = acc + ':' + a;
            {
              const inner = await 'n';
              acc = acc + ':' + inner;
            }
          }
          {
            const b = await 2;
            acc = acc + ':' + b;
          }
          const tail = await 'end';
          return acc + ':' + tail;
        }

        function _main() {
          const out = { value: '' };
          blocks().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'x:1:n:2:end', 'awaits inside bare (and nested bare) blocks execute in order'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('try-inside-if-inside-try, awaits at each level, errors routed to the correct handler', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function boom(msg: string) {
          throw new Error(msg);
          return '';
        }

        async function threeLevels(mode: string) {
          let trace = '';
          try {
            const outerV = await 'o';
            trace = trace + 'O' + outerV;
            if (mode !== 'skip') {
              const midV = await 'm';
              trace = trace + 'M' + midV;
              if (mode === 'mid') {
                const z = await boom('mid-err');
                trace = trace + z;
              }
              try {
                const innerV = await 'i';
                trace = trace + 'I' + innerV;
                if (mode === 'inner') {
                  const x = await boom('inner-err');
                  trace = trace + x;
                }
                if (mode === 'outer') {
                  throw new Error('outer-err');
                }
              } catch (ie: any) {
                // hs:disable-next-line HS-1163
                if (ie.message === 'outer-err') {
                  throw ie;
                }
                const ci = await 'ci';
                // hs:disable-next-line HS-1163
                trace = trace + '|innerCatch:' + ie.message + ci;
              }
            }
          } catch (oe: any) {
            const co = await 'co';
            // hs:disable-next-line HS-1163
            trace = trace + '|outerCatch:' + oe.message + co;
          }
          const tail = await 'end';
          return trace + '|' + tail;
        }

        function _main() {
          const out = { ok: '', inner: '', outer: '', mid: '' };
          threeLevels('ok').then((v) => { out.ok = v; });
          threeLevels('inner').then((v) => { out.inner = v; });
          threeLevels('outer').then((v) => { out.outer = v; });
          threeLevels('mid').then((v) => { out.mid = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.ok, 'OoMmIi|end', 'clean pass through all three levels'),
            ht_testResult(out.inner, 'OoMmIi|innerCatch:inner-errci|end', 'awaited rejection at level 3 hits the inner catch, which awaits'),
            ht_testResult(out.outer, 'OoMmIi|outerCatch:outer-errco|end', 'rethrow from the inner catch escalates to the outer catch'),
            ht_testResult(out.mid, 'OoMm|outerCatch:mid-errco|end', 'rejection between the trys (if level) routes to the outer catch'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('degenerate shapes: bare return, terminal bare await, empty body, return-only body', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function bareReturn(flag: boolean) {
          const v = await 1;
          if (flag) {
            return;
          }
          return;
        }

        async function sideEffect(log: { value: string }) {
          log.value = log.value + 'b';
          return 'ignored';
        }

        async function tailAwait(log: { value: string }) {
          log.value = log.value + 'a';
          await sideEffect(log);
        }

        async function emptyBody() {
        }

        async function five() {
          return 5;
        }

        function _main() {
          const out = { bare: 'unset', tail: 'unset', empty: 'unset', five: -1 };
          const log = { value: '' };
          bareReturn(true).then((v) => {
            if (v === undefined) {
              out.bare = 'undef';
            } else {
              out.bare = 'val';
            }
          });
          tailAwait(log).then((v) => {
            if (v === undefined) {
              out.tail = 'undef';
            } else {
              out.tail = 'val';
            }
          });
          emptyBody().then((v) => {
            if (v === undefined) {
              out.empty = 'undef';
            } else {
              out.empty = 'val';
            }
          });
          five().then((v) => { out.five = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.bare, 'undef', 'bare return; resolves undefined'),
            ht_testResult(out.tail, 'undef', 'terminal bare await resolves undefined after resuming'),
            ht_testResult(log.value, 'ab', 'terminal bare await still ran its side effect'),
            ht_testResult(out.empty, 'undef', 'empty async body resolves undefined'),
            ht_testResult(out.five, 5, 'return-only async body resolves the value'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
