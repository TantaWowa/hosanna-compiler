import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('BRS indexed member call m-binding (hs_callable_invoke invariant)', async () => {
  it('binds m to the target for obj[name](args) calls', async () => {
    const rawFile = new HsTestFile('source/raw.brs', `
        function hs_scratch_makeObj()
          o = {}
          o.value = 10
          o.getVal = function(x)
            return m.value + x
          end function
          return o
        end function
        function hs_scratch_checkIndexedCall()
          o = hs_scratch_makeObj()
          name = "getVal"
          return o[name](5)
        end function
      `);
    rawFile.isPreTranspiled = true;
    await transpileAndRunBrs([
      rawFile,
      new HsTestFile('source/main.ts', `
        // hs:no-module
        declare function hs_scratch_checkIndexedCall(): number;
        function _main() {
          ht_return([
            ht_testResult(hs_scratch_checkIndexedCall(), 15, 'obj[name](x) binds m to obj'),
          ]);
        }
      `)
    ]);
  });
});
