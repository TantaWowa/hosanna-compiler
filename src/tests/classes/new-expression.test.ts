import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs, transpileAndExpectWarnings } from '../../test-utils/test-utils';

describe('new expression', async () => {

  describe('Date', async () => {
    it('Emits warning for Date - converted to HsDate', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            let a = 1;
            const d = new Date('1747220370');
            const text = d.toISOString()

            ht_return([
              ht_testResult((d as any).constructorName, 'Date'),
              ht_testResult(text, '1970-01-01T00:00:00Z')
            ]);
          }`)
      ], /.*DateConvertedToHsDate.*new Date\(\)/);
    });
  });

  describe('Uint8Array', async () => {
    it('Transpiles new Uint8Array(length) successfully', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const arr = new Uint8Array(10);
            ht_return([
              ht_testResult(arr.length, 10, 'length'),
              ht_testResult(arr[0], 0, 'initialized to 0')
            ]);
          }`)
      ]);
    });
  });
});