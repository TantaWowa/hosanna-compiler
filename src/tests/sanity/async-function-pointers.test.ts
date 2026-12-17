import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Sanity: Async Function Pointers', async () => {
  it('sanity: resolves and invokes module-exported function via pointer', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        interface Payload { id: string; func: AsyncFunctionPointer; }

        function _main() {
          const p: Payload = { id: 'p', func: sum1 };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(7);
          ht_return([ ht_testResult(r, 7, 'sanity sum1') ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('sanity: resolved async function pointers leave no back-reference on module after return or throw', async () => {
    const runCase = async (enableAsyncAwait: boolean) => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/ptrUtils.ts', `
          export function doubleVal(a: number): number { return a * 2; }
          export function failVal(): number { throw new Error('ptr boom'); }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { doubleVal, failVal } from './ptrUtils';

          interface Payload { ok: AsyncFunctionPointer; bad: AsyncFunctionPointer; }

          function _main() {
            const p: Payload = { ok: doubleVal, bad: failVal };
            const okFn = hs_resolveAsyncFunctionPointer(p.ok);
            const okVal = okFn(9);
            const boundOk = okFn.bind({});
            const boundVal = boundOk(5);

            const badFn = hs_resolveAsyncFunctionPointer(p.bad);
            let threw = false;
            try {
              badFn();
            } catch (e) {
              threw = true;
            }

            let hasClosureRef = true;
            let hasAsyncPtrCallFn = true;
            hs_native_roku(\`
              ptrMod = hs_getModuleByName("ptrUtils")
              hasClosureRef = (ptrMod = invalid) or ptrMod.DoesExist("__hsClosureInstance")
              hasAsyncPtrCallFn = (ptrMod = invalid) or ptrMod.DoesExist("__hsAsyncPtrCallFn")
            \`);

            ht_return([
              ht_testResult(okVal, 18, 'resolved pointer returns value'),
              ht_testResult(boundVal, 10, 'bound resolved pointer returns value'),
              ht_testResult(threw, true, 'throwing resolved pointer propagates error'),
              ht_testResult(hasClosureRef, false, 'module retains no __hsClosureInstance'),
              ht_testResult(hasAsyncPtrCallFn, false, 'module retains no __hsAsyncPtrCallFn'),
            ]);
          }
        `)
      ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait } });
      expect(Array.isArray(suite.result.returnValue)).toBe(true);
      const items = suite.result.returnValue as any[];
      expect(items.every(i => i.v === i.e)).toBe(true);
    };

    await runCase(false);
    await runCase(true);
  });
});



