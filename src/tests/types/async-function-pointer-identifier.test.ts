import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('AsyncFunctionPointer - identifier assignment', () => {
  it('emits pointer for identifier assignment and invokes', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        function _main() {
          const fp: AsyncFunctionPointer = sum1;
          const f = hs_resolveAsyncFunctionPointer(fp);
          const r = f(9);
          ht_return([ ht_testResult(r, 9) ]);
        }
      `)
    ]);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });
});



