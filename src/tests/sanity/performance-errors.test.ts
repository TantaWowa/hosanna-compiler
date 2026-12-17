import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Sanity: Performance & Errors', async () => {

  it('sanity: error handling patterns', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Try-catch blocks
  let tryResult = "success";
  try {
    const validOperation = "test";
    // Normal operation
  } catch (e) {
    tryResult = "error";
  }

  // Scenario 2: Error throwing and catching
  let throwResult = "not thrown";
  try {
    throwErrorIfTrue(true);
  } catch (e) {
    throwResult = "caught";
  }

  // Scenario 3: Error in promise-like operations
  const errorOp = performOperation(true);
  const errorOpResult = errorOp.success; // Should be false

  // Scenario 4: Resource cleanup patterns
  const cleanup = performCleanup();
  const cleanupResult = cleanup.cleaned; // Should be true

  ht_return([
    ht_testResult(tryResult, "success"),
    ht_testResult(throwResult, "caught"),
    ht_testResult(errorOpResult, false),
    ht_testResult(cleanupResult, true)
  ]);
}

function throwErrorIfTrue(condition: boolean): void {
  if (condition) {
    throw new Error("Conditional error");
  }
}

function performOperation(shouldFail: boolean) {
  if (shouldFail) {
    return { success: false, error: "Operation failed" };
  }
  return { success: true, result: "Success" };
}

function performCleanup() {
  // Simulate cleanup operations
  return { cleaned: true };
}
      `)
    ]);
  });

  it('sanity: performance constraints', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Iteration counting
  let iterations = 0;

  // Simulate some work (but not too much to avoid real timeouts)
  for (let i = 0; i < 100; i++) {
    iterations++;
  }

  // Scenario 2: Memory-conscious patterns
  const smallArray = [1, 2, 3]; // Not too large
  const arrayLength = smallArray.length;

  // Scenario 3: Efficient loops
  let efficientSum = 0;
  for (let i = 0; i < smallArray.length; i++) {
    efficientSum += smallArray[i];
  }

  ht_return([
    ht_testResult(iterations, 100),
    ht_testResult(arrayLength, 3),
    ht_testResult(efficientSum, 6)
  ]);
}
      `)
    ]);
  });

  it('sanity: transpilation limits', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // This should work fine
  ht_return([ht_testResult(true, true)]);
}
      `)
    ], []); // No errors expected for basic functionality
  });
});
