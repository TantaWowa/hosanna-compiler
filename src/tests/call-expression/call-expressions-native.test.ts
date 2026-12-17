import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('NativeCode Method Call expressions', async () => {
  describe('standard', async () => {

    it('transpiles ADD CASES', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              ht_return([
//ADD CASES
                ht_testResult(Math.random() >= 0 && Math.random() < 1, true, 'random no arg'),
              ]);
            }
          `),
      ]);
    });
  });
});