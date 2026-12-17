import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('Await Errors', async () => {
  it('reports error when using await keyword', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module

          async function _main() {
            let results = await waitOneSecond();
            ht_return([
              ht_testResult(results[0], false),
            ]);
          }

          async function waitOneSecond() {
            return 1;
          }
          `
      )
    ], /AwaitExpressionNotSupported.*Await expressions are not supported */);
  });
});