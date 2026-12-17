import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Function tests', async () => {
  describe('Diagnostics', async () => {
    it('sanity: Compiles ordinary synchronous nested function declarations', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      function example(n: number) {
        function add(x: number) { return x + n; }
        return add(2);
      }
      function _main() {
        function returnFalse() { return false; }
        function returnString() { return "valid"; }
        ht_return([
          ht_testResult(returnFalse(), false),
          ht_testResult(returnString(), "valid"),
          ht_testResult(example(3), 5)
        ]);
      }
    `),
      ]);
    });

    it('sanity: Reports HS-1035 for nested async function declarations', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      function _main() {
        async function nestedAsync() { return "invalid"; }
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `),
      ], /NestedLevelFunctionsNotSupported.*/);
    });
  });
});
