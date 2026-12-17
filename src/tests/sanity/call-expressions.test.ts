import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Call Expressions & APIs', async () => {

  it('sanity: call expressions and API functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Array methods
  const arr = [1, 2, 3, 2, 1];
  const isArr = Array.isArray(arr); // Should be true
  arr.unshift(0); // Add element to beginning
  const lastIndex = arr.lastIndexOf(2); // Should be 4

  // Scenario 2: Object methods
  const obj = { test: "value" };
  const str = obj.toString(); // Should be "[object Object]"
  const hasProp = Object.keys(obj).includes("test"); // Should be true

  // Scenario 3: Math functions
  const absVal = Math.abs(-5); // Should be 5
  const sinVal = Math.sin(0); // Should be 0
  const randomVal = Math.random(); // Should be between 0 and 1

  // Scenario 4: JSON functions
  const jsonObj = { name: "test", value: 42 };
  const jsonStr = JSON.stringify(jsonObj); // Should be '{"name":"test","value":42}'
  const parsed = JSON.parse(jsonStr); // Should parse back

  // Scenario 5: Console methods
  console.log("test message"); // Should not error
  console.info("info message"); // Should not error

  // Scenario 6: Number methods
  const num = 42.7;
  const isInt = Number.isInteger(num); // Should be false
  const parsedInt = Number.parseInt("42px") ?? 0; // Should be 42

  // Scenario 7: String methods
  const str2 = "hello world";
  const upper = str2.toUpperCase(); // Should be "HELLO WORLD"
  const endsWith = str2.endsWith("world"); // Should be true
  const replaced = str2.replace("world", "universe"); // Should be "hello universe"

  // Scenario 8: Global functions
  const encoded = encodeURIComponent("hello world"); // Should encode spaces
  const isNaNResult = isNaN(Number("not-a-number")); // Should be true
  const parsedFloat = parseFloat("3.14px") ?? 0; // Should be 3.14

  ht_return([
    ht_testResult(isArr, true),
    ht_testResult(lastIndex, 4),
    ht_testResult(hasProp, true),
    ht_testResult(absVal, 5),
    ht_testResult(upper, "HELLO WORLD"),
    ht_testResult(endsWith, true)
  ]);
}
      `)
    ]);
  });
});
