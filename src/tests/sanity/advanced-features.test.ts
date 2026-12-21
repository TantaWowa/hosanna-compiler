import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Advanced Features', async () => {

  it('sanity: advanced language features', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Basic object properties
  const testObj = { name: "test" };
  const objName = testObj.name; // Should be "test"

  // Scenario 2: Number constants
  const minValue = Number.MIN_VALUE; // Should be 0 in BrightScript

  // Scenario 3: Complex member expressions
  const obj = { a: { b: { c: "nested" } } };
  const nestedValue = obj.a.b.c; // Should be "nested"

  // Scenario 4: Array operations
  const arr = [1, 2, 3];
  arr.push(4); // Add element
  const pushedLength = arr.length; // Should be 4
  const lastIndex = arr.lastIndexOf(3); // Should be 2

  // Scenario 5: Safe chaining patterns
  const safeObj: { a?: { b?: { c: string } } } = { a: undefined };
  const safeResult = safeObj.a?.b?.c ?? "default"; // Should be "default"

  ht_return([
    ht_testResult(objName, "test"),
    ht_testResult(minValue, 0),
    ht_testResult(nestedValue, "nested"),
    ht_testResult(pushedLength, 4),
    ht_testResult(lastIndex, 2),
    ht_testResult(safeResult, "default")
  ]);
}
      `)
    ]);
  });
});
