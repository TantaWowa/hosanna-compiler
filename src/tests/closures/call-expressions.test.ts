import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';


describe('Call expressions', async () => {
  describe('IIFES', async () => {
    it('warns if an IIFE is used in object declaration; but still works', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const obj  = {
              prop: () => {
                return 'value';
              }
            };

            ht_return([
              ht_testResult(obj.prop(), 'value')
            ]);
          }
        `)
      ]);
    });

    it('warns if an IIFE is used outside object', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            (() => {
              return 'value';
            })();
          }

        `)
      ], /.*IifeNotSupported.*/);
    });

    it('IIFE with closure capture runs correctly and returns expected value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let captured = "captured-value";
            // hs:disable-next-line HS-1030
            const result = ((arg: string) => captured + "-" + arg)("suffix");
            ht_return([ht_testResult(result, "captured-value-suffix")]);
          }
        `)
      ]);
    });
  });
});