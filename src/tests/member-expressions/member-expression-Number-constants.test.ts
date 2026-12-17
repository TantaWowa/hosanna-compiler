import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Number member expressions', async () => {
  describe('Supported', async () => {

    it('transpiles Number.MAX_VALUE to 2147483647', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MAX_VALUE;
              ht_return([ht_testResult(v, 2147483647)]);
            }
          `),
      ]);
    });

    it('transpiles Number.MAX_SAFE_INTEGER to 2147483647', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MAX_SAFE_INTEGER;
              ht_return([ht_testResult(v, 2147483647)]);
            }
          `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toContain('hs_Number.MAX_SAFE_INTEGER');
    });

    it('transpiles Number.MIN_SAFE_INTEGER to -2147483647', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MIN_SAFE_INTEGER;
              ht_return([ht_testResult(v, -2147483647)]);
            }
          `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toContain('hs_Number.MIN_SAFE_INTEGER');
    });

    it('transpiles Number.MIN_VALUE to 0', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MIN_VALUE;
              ht_return([ht_testResult(v, 0)]);
            }
          `),
      ]);
    });

    it('transpiles Number.POSITIVE_INFINITY to 2147483647', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.POSITIVE_INFINITY;
              ht_return([ht_testResult(v, 2147483647)]);
            }
          `),
      ], undefined, true, /*Supported*/);
    });

    it('transpiles Number.NEGATIVE_INFINITY to -2147483647', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.NEGATIVE_INFINITY;
              ht_return([ht_testResult(v, -2147483647)]);
            }
          `),
      ], undefined, true, /*Supported*/);
    });
    it('transpiles epsilon to 0.0001', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.EPSILON;
              ht_return([ht_testResult(v, 0.0001)]);
            }
          `),
      ], undefined, true, /*EpisilonKeywordNotSupported*/);
    });
  });
});
