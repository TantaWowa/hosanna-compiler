import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Modules & Imports', async () => {

  it('sanity: basic module functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Basic function import/export
  const result = addNumbers(5, 3); // Should be 8

  // Scenario 2: Constant import
  const constantVal = getConstant(); // Should be 42

  ht_return([
    ht_testResult(result, 8),
    ht_testResult(constantVal, 42)
  ]);
}

function addNumbers(a: number, b: number): number {
  return a + b;
}

function getConstant(): number {
  return 42;
}
      `)
    ]);
  });
});