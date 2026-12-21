import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Core Operations', async () => {

  it('sanity: core operations functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Basic arithmetic operations
  const addResult = 5 + 3; // Should be 8
  const subResult = 10 - 4; // Should be 6
  const mulResult = 6 * 7; // Should be 42
  const divResult = 15 / 3; // Should be 5

  // Scenario 2: Unary operators
  const negResult = -addResult; // Should be -8
  let counter = 5;
  counter++; // Increment to 6
  let preInc = 0;
  ++preInc; // Pre-increment to 1
  let postDec = 7;
  postDec--; // Post-decrement to 6

  // Scenario 3: Logical expressions and null coalescing
  const obj: { a?: { b: string }, b: { c: string } } = { a: undefined, b: { c: 'value' } };
  const nullishResult = obj?.a?.b ?? 'default'; // Should be 'default'
  const optionalResult = obj?.b?.c; // Should be 'value'

  // Scenario 4: Object destructuring
  const person = { name: "Alice", age: 25, country: "Wonderland" };
  const { name, age } = person; // name = "Alice", age = 25

  // Scenario 5: Array destructuring
  const numbers = [10, 20, 30, 40];
  const [first, second] = numbers; // first=10, second=20

  // Scenario 6: Spread operator with objects
  const base = { a: 1, b: 2 };
  const extended = { ...base, c: 3 }; // Should have a:1, b:2, c:3

  // Scenario 7: Spread operator with arrays
  const arr1 = [1, 2];
  const arr2 = [3, 4];
  const combined = [...arr1, ...arr2]; // Should be [1,2,3,4]

  // Scenario 8: Complex logical expression
  const complex = (addResult > 5 && subResult < 10) || (mulResult === 42); // Should be true

  ht_return([
    ht_testResult(addResult, 8),
    ht_testResult(subResult, 6),
    ht_testResult(mulResult, 42),
    ht_testResult(divResult, 5),
    ht_testResult(negResult, -8),
    ht_testResult(counter, 6), // After increment
    ht_testResult(preInc, 1), // After pre-increment
    ht_testResult(postDec, 6), // After post-decrement
    ht_testResult(nullishResult, 'default'),
    ht_testResult(optionalResult, 'value'),
    ht_testResult(name, 'Alice'),
    ht_testResult(age, 25),
    ht_testResult(first, 10),
    ht_testResult(second, 20),
    ht_testResult(extended.a, 1),
    ht_testResult(extended.b, 2),
    ht_testResult(extended.c, 3),
    ht_testResult(combined.length, 4),
    ht_testResult(complex, true)
  ]);
}
      `)
    ]);
  });
});
