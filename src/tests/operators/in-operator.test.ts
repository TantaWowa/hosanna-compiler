import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('in operator', async () => {
  describe('in object', async () => {
    describe('inline and declared', async () => {

      it('simple string case', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj = { key: 'value' };
          const result = 'key' in obj;
          ht_return([
            ht_testResult(result, true, "'key' in obj")
          ]);
        }
      `),
        ]);
      });

      it('string with inline object', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const result = 'key' in { key: 'value' };
          ht_return([
            ht_testResult(result, true, "'key' in { key: 'value' }")
          ]);
        }
      `),
        ]);
      });

      it('variable which is a string with inline object with multiple items', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj = { key: 'value', key2: 'value2' };
          const key = 'key2';
          const result = key in obj;
          ht_return([
            ht_testResult(result, true, "'key2' in obj"),
            ht_testResult('key3' in obj, false, "'key2' in obj")
          ]);
        }
      `),
        ]);
      });

      it('in when the key is returned from a function', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function getKey() {
          return 'key';
        }
        function _main() {
          const obj = { key: 'value' };
          const result = getKey() in obj;
          ht_return([
            ht_testResult(result, true, "getKey() in obj")
          ]);
        }
      `),
        ]);
      });
    });
  });

  describe('in array', async () => {
    describe('inline and declared', async () => {

      it('string with inline array', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const result = '0' in ['value'];
          ht_return([
            ht_testResult(result, true, "'0' in ['value']")
          ]);
        }
      `),
        ]);
      });



      it('string with inline array with multiple items', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const result = '1' in ['value', 'value2'];
          ht_return([
            ht_testResult(result, true, "'1' in ['value', 'value2']"),
            ht_testResult('5' in ['value', 'value2'], false, "'5' in ['value', 'value2']"),
            ht_testResult('-1' in ['value', 'value2'], false, "'-1' in ['value', 'value2']")
          ]);
        }
      `),
        ]);
      });




      it('int with inline array', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const result = 0 in ['value'];
          ht_return([
            ht_testResult(result, true, "0 in ['value']")
          ]);
        }
      `),
        ]);
      });

      it('int with inline array with multiple items', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const result = 1 in ['value', 'value2'];
          ht_return([
            ht_testResult(result, true, "1 in ['value']"),
            ht_testResult(30 in ['value', 'value2'], false, "30 in ['value', 'value2']"),
            ht_testResult(-1 in ['value', 'value2'], false, "30 in ['value', 'value2']")
          ]);
        }
      `),
        ]);
      });
    });

  });

});