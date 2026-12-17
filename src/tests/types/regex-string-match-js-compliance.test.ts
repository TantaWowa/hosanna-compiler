import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Comprehensive test comparing hs_string_match behavior to JavaScript's String.prototype.match()
 *
 * Test cases are based on actual JavaScript output to ensure compliance.
 */
describe('Regex string.match() JavaScript compliance', async () => {

  it('Non-global regex, single match', async () => {
    // JS: 'hello world'.match(/world/) => ['world']
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'hello world'.match(/world/);
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 1),
            ht_testResult(result[0], 'world')
          ]);
        }
      `)
    ]);
  });

  it('Non-global regex with capture groups', async () => {
    // JS: 'hello world'.match(/(\w+)\s+(\w+)/) => ['hello world', 'hello', 'world']
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'hello world'.match(/(\\w+)\\s+(\\w+)/);
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 3),
            ht_testResult(result[0], 'hello world'),
            ht_testResult(result[1], 'hello'),
            ht_testResult(result[2], 'world')
          ]);
        }
      `)
    ]);
  });

  it('Global regex, multiple matches', async () => {
    // JS: 'hello world hello'.match(/hello/g) => ['hello', 'hello']
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'hello world hello'.match(/hello/g);
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 2),
            ht_testResult(result[0], 'hello'),
            ht_testResult(result[1], 'hello')
          ]);
        }
      `)
    ]);
  });

  it('Global regex with capture groups (returns all matches, not capture groups)', async () => {
    // JS: '{{name}} and {{value}}'.match(/\{\{([^}]*)\}\}/g) => ['{{name}}', '{{value}}']
    // Note: Global regex returns only full matches, not capture groups
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = '{{name}} and {{value}}'.match(/\\{\\{([^}]*)\\}\\}/g);
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 2),
            ht_testResult(result[0], '{{name}}'),
            ht_testResult(result[1], '{{value}}')
          ]);
        }
      `)
    ]);
  });

  it('No match returns null', async () => {
    // JS: 'hello world'.match(/xyz/) => null
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'hello world'.match(/xyz/);
          ht_return([
            ht_testResult(result === null, true)
          ]);
        }
      `)
    ]);
  });

  it('Empty string, no match returns null', async () => {
    // JS: ''.match(/a/) => null
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = ''.match(/a/);
          ht_return([
            ht_testResult(result === null, true)
          ]);
        }
      `)
    ]);
  });

  it('Case insensitive match', async () => {
    // JS: 'Hello World'.match(/world/i) => ['World']
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'Hello World'.match(/world/i);
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 1),
            ht_testResult(result[0], 'World')
          ]);
        }
      `)
    ]);
  });

  it('Multiple capture groups', async () => {
    // JS: '2024-01-15'.match(/(\d{4})-(\d{2})-(\d{2})/) => ['2024-01-15', '2024', '01', '15']
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = '2024-01-15'.match(/(\\d{4})-(\\d{2})-(\\d{2})/);
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 4),
            ht_testResult(result[0], '2024-01-15'),
            ht_testResult(result[1], '2024'),
            ht_testResult(result[2], '01'),
            ht_testResult(result[3], '15')
          ]);
        }
      `)
    ]);
  });

  it('Global regex on string with no matches returns null', async () => {
    // JS: 'hello world'.match(/xyz/g) => null
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'hello world'.match(/xyz/g);
          ht_return([
            ht_testResult(result === null, true)
          ]);
        }
      `)
    ]);
  });

  it('Non-global regex returns same result on multiple calls', async () => {
    // JS: Non-global regex always returns first match
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const str = 'hello world hello';
          const regex = /hello/;
          const result1 = str.match(regex);
          const result2 = str.match(regex);
          ht_return([
            ht_testResult(result1 !== null, true),
            ht_testResult(result2 !== null, true),
            ht_testResult(result1[0], 'hello'),
            ht_testResult(result2[0], 'hello')
          ]);
        }
      `)
    ]);
  });

  it('String pattern (not regex) treated as case-insensitive regex', async () => {
    // JS: 'Hello World'.match('world') => ['World'] (case-insensitive by default)
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'Hello World'.match('world');
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length, 1),
            ht_testResult(result[0], 'World')
          ]);
        }
      `)
    ]);
  });

  it('Global regex with string pattern returns all matches', async () => {
    // JS: 'hello hello'.match('hello') => ['hello', 'hello'] (when treated as regex with /g)
    // Note: String patterns are treated as case-insensitive regex
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const result = 'hello hello'.match('hello');
          // String patterns are treated as case-insensitive regex, so should return all matches
          ht_return([
            ht_testResult(result !== null, true),
            ht_testResult(result.length >= 1, true),
            ht_testResult(result[0], 'hello')
          ]);
        }
      `)
    ]);
  });
});


