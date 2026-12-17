import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Sanity: Diagnostics', async () => {

  it('sanity: core diagnostics functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Infinity usage (should work but emit warning)
  const inf = Infinity;

  // Scenario 2: Object comparison (should emit diagnostic)
  const obj1 = { a: 1 };
  const obj2 = { a: 1 };
  // Note: We can't actually test the comparison here due to diagnostic,
  // but the transpilation will catch it

  ht_return([
    ht_testResult(inf > 2000000000, true) // Infinity becomes MAXINT
  ]);
}
      `)
    ], undefined, false, /InfinityNotSupported/); // Expect the warning
  });

  it('sanity: error diagnostics', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario: Invalid unary operator (should emit error)
  let str: any = "hello";
  str++; // Should emit UnsupportedUpdateExpressionOperator
  ht_return([ht_testResult(true, true)]);
}
      `)
    ], /UnsupportedUpdateExpressionOperator/);
  });
});
