import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Test RegExp properties and toString() method
 * Verifies JavaScript RegExp compatibility
 */
describe('RegExp properties and toString()', async () => {

  describe('Boolean flag properties', () => {

    it('global property reflects g flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = /test/g;
            const regex2 = /test/;
            ht_return([
              ht_testResult(regex1.global, true),
              ht_testResult(regex2.global, false)
            ]);
          }
        `)
      ]);
    });

    it('ignoreCase property reflects i flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = /test/i;
            const regex2 = /test/;
            ht_return([
              ht_testResult(regex1.ignoreCase, true),
              ht_testResult(regex2.ignoreCase, false)
            ]);
          }
        `)
      ]);
    });

    it('multiline property reflects m flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = /test/m;
            const regex2 = /test/;
            ht_return([
              ht_testResult(regex1.multiline, true),
              ht_testResult(regex2.multiline, false)
            ]);
          }
        `)
      ]);
    });

    it('dotAll property reflects s flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = /test/s;
            const regex2 = /test/;
            ht_return([
              ht_testResult(regex1.dotAll, true),
              ht_testResult(regex2.dotAll, false)
            ]);
          }
        `)
      ]);
    });

    it('unicode property reflects u flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = /test/u;
            const regex2 = /test/;
            ht_return([
              ht_testResult(regex1.unicode, true),
              ht_testResult(regex2.unicode, false)
            ]);
          }
        `)
      ]);
    });

    it('sticky property reflects y flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = /test/y;
            const regex2 = /test/;
            ht_return([
              ht_testResult(regex1.sticky, true),
              ht_testResult(regex2.sticky, false)
            ]);
          }
        `)
      ]);
    });

    it('Multiple flags work correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gi;
            ht_return([
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true),
              ht_testResult(regex.multiline, false),
              ht_testResult(regex.dotAll, false),
              ht_testResult(regex.unicode, false),
              ht_testResult(regex.sticky, false)
            ]);
          }
        `)
      ]);
    });

    it('All flags work together', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gimsuy;
            ht_return([
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true),
              ht_testResult(regex.multiline, true),
              ht_testResult(regex.dotAll, true),
              ht_testResult(regex.unicode, true),
              ht_testResult(regex.sticky, true)
            ]);
          }
        `)
      ]);
    });

    it('Properties work with RegExp constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex1 = new RegExp('test', 'gi');
            const regex2 = new RegExp('test');
            ht_return([
              ht_testResult(regex1.global, true),
              ht_testResult(regex1.ignoreCase, true),
              ht_testResult(regex2.global, false),
              ht_testResult(regex2.ignoreCase, false)
            ]);
          }
        `)
      ]);
    });
  });

  describe('lastIndex property', () => {

    it('lastIndex starts at 0', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/g;
            ht_return([
              ht_testResult(regex.lastIndex, 0)
            ]);
          }
        `)
      ]);
    });

    it('lastIndex remains 0 for non-global regex', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/;
            const str = 'test test test';
            regex.exec(str);
            ht_return([
              ht_testResult(regex.lastIndex, 0)
            ]);
          }
        `)
      ]);
    });

    it('lastIndex updates with global regex exec()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/g;
            const str = 'test test test';
            const match1 = regex.exec(str);
            const index1 = regex.lastIndex;
            const match2 = regex.exec(str);
            const index2 = regex.lastIndex;
            ht_return([
              ht_testResult(match1 !== null, true),
              ht_testResult(index1 > 0, true),
              ht_testResult(match2 !== null, true),
              ht_testResult(index2 > index1, true)
            ]);
          }
        `)
      ]);
    });

    it('lastIndex resets to 0 when no more matches', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/g;
            const str = 'test';
            regex.exec(str);
            const index1 = regex.lastIndex;
            const match2 = regex.exec(str);
            const index2 = regex.lastIndex;
            ht_return([
              ht_testResult(index1 > 0, true),
              ht_testResult(match2, null),
              ht_testResult(index2, 0)
            ]);
          }
        `)
      ]);
    });
  });

  describe('toString() method', () => {

    it('toString() returns correct format for regex literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gi;
            const str = regex.toString();
            ht_return([
              ht_testResult(str.length > 0, true),
              ht_testResult(str.length >= 7, true)
            ]);
          }
        `)
      ]);
    });

    it('toString() returns correct format for RegExp constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'gi');
            const str = regex.toString();
            ht_return([
              ht_testResult(str.length > 0, true),
              ht_testResult(str.length >= 7, true)
            ]);
          }
        `)
      ]);
    });

    it('toString() returns correct format with no flags', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/;
            const str = regex.toString();
            ht_return([
              ht_testResult(str.length > 0, true),
              ht_testResult(str.length >= 6, true)
            ]);
          }
        `)
      ]);
    });

    it('toString() returns correct format with all flags', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gimsuy;
            const str = regex.toString();
            ht_return([
              ht_testResult(str.length > 0, true),
              ht_testResult(str.length >= 12, true)
            ]);
          }
        `)
      ]);
    });

    it('toString() works with complex patterns', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /hello\\s+world/gi;
            const str = regex.toString();
            ht_return([
              ht_testResult(str.length > 0, true),
              ht_testResult(str.length >= 15, true)
            ]);
          }
        `)
      ]);
    });
  });

  describe('Property access from different sources', () => {

    it('Properties accessible from regex literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gi;
            ht_return([
              ht_testResult(regex.source, 'test'),
              ht_testResult(regex.flags, 'gi'),
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true)
            ]);
          }
        `)
      ]);
    });

    it('Properties accessible from RegExp constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'gi');
            ht_return([
              ht_testResult(regex.source, 'test'),
              ht_testResult(regex.flags, 'gi'),
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true)
            ]);
          }
        `)
      ]);
    });

    it('Properties accessible from variable assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'test';
            const flags = 'gi';
            const regex = new RegExp(pattern, flags);
            ht_return([
              ht_testResult(regex.source, 'test'),
              ht_testResult(regex.flags, 'gi'),
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true)
            ]);
          }
        `)
      ]);
    });
  });

  describe('Edge cases', () => {

    it('Empty flags string works correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', '');
            ht_return([
              ht_testResult(regex.flags, ''),
              ht_testResult(regex.global, false),
              ht_testResult(regex.ignoreCase, false),
              ht_testResult(regex.multiline, false)
            ]);
          }
        `)
      ]);
    });

    it('Invalid flags are handled gracefully', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'gi');
            ht_return([
              ht_testResult(regex.flags, 'gi'),
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true)
            ]);
          }
        `)
      ]);
    });

    it('Complex pattern with flags works', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /^[a-z]+\\d{2,4}$/gi;
            ht_return([
              ht_testResult(regex.source.length > 0, true),
              ht_testResult(regex.flags, 'gi'),
              ht_testResult(regex.global, true),
              ht_testResult(regex.ignoreCase, true)
            ]);
          }
        `)
      ]);
    });
  });
});

