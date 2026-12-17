import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('Iteration tests', async () => {
  describe('Vague for-each diagnostic', async () => {

    it(`warns when using for-in over any (ForInRhsUnsupportedType)`, async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){

          let obj = {a: 1, b: 2, c: 3} as any;
          let keys = '';
          for (let key in obj) {
            console.info(key);
            keys += key;
          }

          ht_return([
            ht_testResult(keys, 'some expected value', 'this is test 2'),
          ]);
        }
        `)
      ], /ForInRhsUnsupportedType.*/);
    });
  });
});