import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings } from '../../test-utils/test-utils';

describe('call expressions - Date static', async () => {
  it('emits a warning and converts Date.now() to HsDate', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts',
        `// hs:no-module
         function _main() {
           const t = Date.now();
         }`)
    ], /.*DateConvertedToHsDate.*now.*/);
  });

  it('emits a warning and converts Date.parse() to HsDate', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts',
        `// hs:no-module
         function _main() {
           const t = Date.parse('2020-01-01T00:00:00Z');
         }`)
    ], /.*DateConvertedToHsDate.*parse.*/);
  });
});
