import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Optional primitive comparisons', () => {
  it('sanity: distinguishes missing booleans from false in strict comparisons', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Route { loads?: boolean; }
        function compare(route?: Route): boolean[] {
          return [
            route?.loads === false,
            false === route?.loads,
            route?.loads !== false,
            false !== route?.loads,
            route?.loads === true,
            true === route?.loads,
            route?.loads !== true,
            true !== route?.loads,
          ];
        }
        function _main() {
          ht_return([
            ht_testResult(compare(undefined), [false, false, true, true, false, false, true, true]),
            ht_testResult(compare({}), [false, false, true, true, false, false, true, true]),
            ht_testResult(compare({ loads: false }), [true, true, false, false, false, false, true, true]),
            ht_testResult(compare({ loads: true }), [false, false, true, true, true, true, false, false]),
          ]);
        }
      `),
    ]);
  });

  it('sanity: preserves missing number and string values in strict comparisons', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Values { count?: number; label?: string; }
        function compare(values?: Values): boolean[] {
          return [
            values?.count === 0,
            0 === values?.count,
            values?.count !== 0,
            0 !== values?.count,
            values?.label === "undefined",
            "undefined" === values?.label,
            values?.label !== "undefined",
            "undefined" !== values?.label,
          ];
        }
        function _main() {
          ht_return([
            ht_testResult(compare(undefined), [false, false, true, true, false, false, true, true]),
            ht_testResult(compare({}), [false, false, true, true, false, false, true, true]),
            ht_testResult(compare({ count: 0, label: "undefined" }), [true, true, false, false, true, true, false, false]),
          ]);
        }
      `),
    ]);
  });
});
