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

describe('async/await: try/catch', async () => {
  it('auth-cascade shape: rejected await routes to catch, awaits in catch body work', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class AuthService {
          store: string | undefined = 'S';

          async refreshToken(shouldFail: boolean) {
            if (shouldFail) {
              throw new Error('refresh-failed');
            }
            return 'T';
          }

          async readStore() {
            return this.store;
          }

          async tryAutoLogin(shouldFail: boolean) {
            try {
              const token = await this.refreshToken(shouldFail);
              return 'token:' + token;
            } catch (e) {
              const stored = await this.readStore();
              if (stored === undefined) {
                return 'anon';
              }
              return 'stored:' + stored;
            }
          }
        }

        function _main() {
          const out = { ok: '', failed: '', anon: '' };
          const svc = new AuthService();
          svc.tryAutoLogin(false).then((v) => { out.ok = v; });
          svc.tryAutoLogin(true).then((v) => { out.failed = v; });
          const svc2 = new AuthService();
          svc2.store = undefined;
          svc2.tryAutoLogin(true).then((v) => { out.anon = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.ok, 'token:T', 'happy path returns from try'),
            ht_testResult(out.failed, 'stored:S', 'rejected await routes to catch with fallback awaits'),
            ht_testResult(out.anon, 'anon', 'early return inside if inside catch'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('sync throw before first await rejects the promise instead of throwing', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function boom() {
          throw new Error('early');
          return 1;
        }

        function _main() {
          const out = { caught: '', reachedAfterCall: false };
          boom().catch((e) => {
            out.caught = (e as Error).message;
          });
          out.reachedAfterCall = true;
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.caught, 'early', 'sync throw surfaces as rejection'),
            ht_testResult(out.reachedAfterCall, true, 'caller was not interrupted by a throw'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('nested try and errors thrown from catch propagate to outer regions', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function failing() {
          throw new Error('inner-fail');
          return 0;
        }

        async function nested() {
          let trace = '';
          try {
            try {
              const v = await failing();
              trace = trace + 'unreachable';
            } catch (e: any) {
              // hs:disable-next-line HS-1163
              trace = trace + 'inner:' + e.message;
              throw new Error('rethrown');
            }
          } catch (outer: any) {
            // hs:disable-next-line HS-1163
            trace = trace + '|outer:' + outer.message;
          }
          const tail = await 'end';
          return trace + '|' + tail;
        }

        function _main() {
          const out = { value: '' };
          nested().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'inner:inner-fail|outer:rethrown|end', 'nested regions route correctly'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('sequential try/catch blocks reusing the same catch param name each get their own state slot', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function failWith(msg: string) {
          throw new Error(msg);
          return '';
        }

        async function twoCascades() {
          let trace = '';
          try {
            const a = await failWith('first');
            trace = trace + a;
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            trace = trace + '1:' + e.message;
          }
          try {
            const b = await failWith('second');
            trace = trace + b;
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            const mk = () => '2:' + e.message;
            trace = trace + '|' + mk();
          }
          const tail = await 'end';
          return trace + '|' + tail;
        }

        function _main() {
          const out = { value: '' };
          twoCascades().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, '1:first|2:second|end', 'sibling catch (e) params do not collide, incl. closure capture of the renamed slot'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('atomic (await-free) try/catch inside an async function uses native try/catch', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function mixed() {
          let note = '';
          try {
            throw new Error('sync-err');
          } catch (e: any) {
            // hs:disable-next-line HS-1163
            note = 'caught:' + e.message;
          }
          const v = await 7;
          return note + ':' + v;
        }

        function _main() {
          const out = { value: '' };
          mixed().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 'caught:sync-err:7', 'sync try/catch works verbatim inside async'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('empty catches swallow in atomic and await-spanning async regions', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function rejected() {
          throw new Error('awaited');
          return '';
        }

        async function atomicSwallow() {
          let trace = '';
          try {
            throw new Error('atomic');
          } catch (e: any) {}
          trace = trace + 'after';
          const tail = await 'tail';
          return trace + ':' + tail;
        }

        async function spanningSwallow() {
          let trace = '';
          try {
            const value = await rejected();
            trace = trace + value;
          } catch {}
          trace = trace + 'after';
          const tail = await 'tail';
          return trace + ':' + tail;
        }

        function _main() {
          const out = { atomic: 'pending', spanning: 'pending' };
          atomicSwallow().then((value) => { out.atomic = value; });
          spanningSwallow().then((value) => { out.spanning = value; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.atomic, 'after:tail', 'atomic native catch swallows'),
            ht_testResult(out.spanning, 'after:tail', 'await-spanning catch swallows'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });
});
