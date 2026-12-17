import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Regex', async () => {

  describe('Regex class', () => {
    it('Can create a Regex instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp("hello");
            ht_return([
              ht_testResult(regex.source, "hello")
            ]);
          }
        `)
      ]);
    });
  });

  it('Can create a Regex instance from pointer', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const pointer = RegExp;
          const regex = new pointer("hello", "i");
          ht_return([
            ht_testResult(regex.source, "hello"),
            ht_testResult(regex.flags, "i")
          ]);
        }
      `)
    ]);
  });
});