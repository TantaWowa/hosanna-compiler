import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

/**
 * This covers static string Json expressions
 */
describe('Json Method Call expressions', async () => {
  describe('standard', async () => {

    it('transpiles Json.parse', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(JSON.parse('{"key": "value"}').key, 'value', 'JSON.parse'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles Json.stringify with native JS parity', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                ht_return([
                  // Basic cases that should match native JS exactly
                  ht_testResult(JSON.stringify({key: 'value'}) === '{"key":"value"}', true, 'simple_object'),
                  ht_testResult(JSON.stringify({a: {b: 'c'}}) === '{"a":{"b":"c"}}', true, 'nested_object'),
                  ht_testResult(JSON.stringify([1, 2, 3]) === '[1,2,3]', true, 'array'),
                  ht_testResult(JSON.stringify([1, 'two', true, null]) === '[1,"two",true,null]', true, 'mixed_array'),

                  // Critical: String escaping - quotes should be escaped once
                  ht_testResult(JSON.stringify('hello "world"') === '"hello \\"world\\""', true, 'string_quotes'),

                  // null handling
                  ht_testResult(JSON.stringify(null) === 'null', true, 'null_value'),

                  // Numbers and booleans
                  ht_testResult(JSON.stringify(42) === '42', true, 'number_integer'),
                  ht_testResult(JSON.stringify(3.14) === '3.14', true, 'number_float'),
                  ht_testResult(JSON.stringify(true) === 'true', true, 'boolean_true'),
                  ht_testResult(JSON.stringify(false) === 'false', true, 'boolean_false')
                ]);
              }
            `),
      ]);
    });

    it('transpiles JSON.stringify with multiple arguments (null, number)', async () => {
      // This test verifies the bug fix - arguments should be comma-separated
      // Note: This will emit a diagnostic for the space parameter, but the call should still transpile correctly
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {key: 'value'};
              const result = JSON.stringify(obj, null, 2);
              // Even though space is not supported, the call should transpile correctly
              // (arguments should be comma-separated, not concatenated)
              ht_return([
                ht_testResult(typeof result === 'string', true, 'JSON.stringify returns string'),
                ht_testResult(result.length > 0, true, 'JSON.stringify returns non-empty string'),
              ]);
            }
          `),
      ], [/JsonStringifySpaceNotSupported/]);
    });

    it('emits error for JSON.stringify with non-null replacer', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const replacer = ['key'];
            JSON.stringify({key: 'value'}, replacer);
          }
        `)
      ], [/JsonStringifyReplacerNotSupported/]);
    });

    it('emits error for JSON.stringify with non-null space', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            JSON.stringify({key: 'value'}, null, 2);
          }
        `)
      ], [/JsonStringifySpaceNotSupported/]);
    });

    it('allows JSON.stringify with null replacer and space', async () => {
      // null and undefined should be allowed (no error)
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {key: 'value'};
              const result1 = JSON.stringify(obj, null, null);
              const result2 = JSON.stringify(obj, undefined, undefined);
              ht_return([
                ht_testResult(typeof result1 === 'string', true),
                ht_testResult(typeof result2 === 'string', true),
              ]);
            }
          `),
      ]);
    });

    // Circular reference tests disabled for emulator - they work on real Roku devices
    // but the BrightScript emulator terminates execution on FormatJson errors
    /*
    it('throws on circular references like native JavaScript and real Roku devices', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj: any = { a: 1, b: 2 };
              obj.self = obj;
              let isThrown = false;
              try {
                const result = JSON.stringify(obj);
              } catch (e) {
                isThrown = true;
              }
              ht_return([
                ht_testResult(isThrown, true, 'JSON.stringify correctly threw on circular reference'),
              ]);
            }
          `),
      ], undefined, true, undefined, false, {}, true); // ignoreRuntimeErrors = true
    });

    it('throws on nested circular references like native JavaScript', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj: any = { a: 1 };
              obj.nested = { b: 2 };
              obj.nested.parent = obj;
              let isThrown = false;
              try {
                const result = JSON.stringify(obj);
              } catch (e) {
                isThrown = true;
              }
              ht_return([
                ht_testResult(isThrown, true, 'JSON.stringify correctly threw on nested circular reference'),
              ]);
            }
          `),
      ], undefined, true, undefined, false, {}, true); // ignoreRuntimeErrors = true
    });

    it('throws on array circular references like native JavaScript', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr: any[] = [1, 2, 3];
              arr[0] = arr;
              let isThrown = false;
              try {
                const result = JSON.stringify(arr);
              } catch (e) {
                isThrown = true;
              }
              ht_return([
                ht_testResult(isThrown, true, 'JSON.stringify correctly threw on array circular reference'),
              ]);
            }
          `),
      ], undefined, true, undefined, false, {}, true); // ignoreRuntimeErrors = true
    });
    */
  });
});