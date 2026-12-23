import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Comprehensive Language Features', async () => {

  it('comprehensive language features coverage', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  let results: any[] = [];

  // ===== LOOP SCENARIOS WITH CONTINUE/BREAK =====

  // Scenario 1: For-indexed loop with continue/break
  let forIndexedResult: number[] = [];
  for (let i = 0; i < 10; i++) {
    if (i === 3) continue; // skip 3
    if (i === 7) break;    // stop at 7
    forIndexedResult.push(i);
  }
  results.push(ht_testResult(forIndexedResult, [0, 1, 2, 4, 5, 6]));

  // Scenario 2: For-of loop with continue/break
  let forOfResult: number[] = [];
  const numbers = [10, 20, 30, 40, 50];
  for (const num of numbers) {
    if (num === 30) continue; // skip 30
    if (num === 50) break;    // stop at 50
    forOfResult.push(num);
  }
  results.push(ht_testResult(forOfResult, [10, 20, 40]));

  // Scenario 3: For-in loop with continue/break
  let forInResult: string[] = [];
  const obj = {a: 1, b: 2, c: 3, d: 4, e: 5};
  for (const key in obj) {
    if (key === 'c') continue; // skip c
    if (key === 'e') break;    // stop at e
    forInResult.push(key);
  }
  results.push(ht_testResult(forInResult, ['a', 'b', 'd']));

  // ===== SPREAD OPERATOR COVERAGE =====

  // Scenario 4: Array spread
  const arr1 = [1, 2, 3];
  const arr2 = [4, ...arr1, 5];
  results.push(ht_testResult(arr2, [4, 1, 2, 3, 5]));

  // Scenario 5: Object spread
  const obj1 = {x: 1, y: 2};
  const obj2 = {a: 3, ...obj1, b: 4};
  results.push(ht_testResult(obj2, {a: 3, x: 1, y: 2, b: 4}));

  // Scenario 6: Spread in function call
  const max = Math.max(...[1, 5, 3, 9, 2]);
  results.push(ht_testResult(max, 9));

  // ===== STATIC FUNCTION COVERAGE =====

  // Scenario 7: Array static methods
  const isArr = Array.isArray([1, 2, 3]);
  const fromStr = Array.from('hello');
  const arrOf = Array.of(1, 2, 3);
  results.push(ht_testResult(isArr, true));
  results.push(ht_testResult(fromStr, ['h', 'e', 'l', 'l', 'o']));
  results.push(ht_testResult(arrOf, [1, 2, 3]));

  // Scenario 8: Object static methods
  const objKeys = Object.keys({a: 1, b: 2});
  const objVals = Object.values({a: 1, b: 2});
  results.push(ht_testResult(objKeys.length, 2));
  results.push(ht_testResult(objVals.length, 2));

  // Scenario 9: Math static methods
  const mathAbs = Math.abs(-5);
  const mathMax = Math.max(1, 3, 2);
  const mathMin = Math.min(1, 3, 2);
  const mathPow = Math.pow(2, 3);
  results.push(ht_testResult(mathAbs, 5));
  results.push(ht_testResult(mathMax, 3));
  results.push(ht_testResult(mathMin, 1));
  results.push(ht_testResult(mathPow, 8));

  // ===== INSTANCE METHOD COVERAGE =====

  // Scenario 10: Array instance methods
  const arr = [3, 1, 4, 1, 5];
  const arrLength = arr.length;
  const arrIndexOf = arr.indexOf(4);
  const arrIncludes = arr.includes(1);
  const arrJoin = arr.join(',');
  results.push(ht_testResult(arrLength, 5));
  results.push(ht_testResult(arrIndexOf, 2));
  results.push(ht_testResult(arrIncludes, true));
  results.push(ht_testResult(arrJoin, '3,1,4,1,5'));

  // Scenario 11: String instance methods
  const str = "hello world";
  const upper = str.toUpperCase();
  const substr = str.substring(0, 5);
  const strLength = str.length;
  const split = str.split(' ');
  results.push(ht_testResult(upper, 'HELLO WORLD'));
  results.push(ht_testResult(substr, 'hello'));
  results.push(ht_testResult(strLength, 11));
  results.push(ht_testResult(split, ['hello', 'world']));

  // ===== MAP AND SET COVERAGE =====

  // Scenario 12: Map operations
  const map = new Map<string, number>();
  map.set('a', 1);
  map.set('b', 2);
  const mapHas = map.has('a');
  const mapGet = map.get('b');
  const mapSize = map.size;
  results.push(ht_testResult(mapHas, true));
  results.push(ht_testResult(mapGet, 2));
  results.push(ht_testResult(mapSize, 2));

  // Scenario 13: Set operations
  const set = new Set<number>();
  set.add(1);
  set.add(2);
  set.add(1); // duplicate
  const setHas = set.has(1);
  const setSize = set.size;
  results.push(ht_testResult(setHas, true));
  results.push(ht_testResult(setSize, 2));

  // ===== TRY-CATCH-FINALLY COVERAGE =====

  // Scenario 14: Basic try-catch
  let caughtError: Error;
  try {
    throw new Error('test error');
  } catch (e) {
    caughtError = e as Error;
  }
  results.push(ht_testResult(caughtError.message, 'test error'));

  // Scenario 15: Try-catch-finally
  let finallyExecuted = false;
  let catchExecuted = false;
  try {
    throw new Error('finally test');
  } catch (e) {
    catchExecuted = true;
  } finally {
    finallyExecuted = true;
  }
  results.push(ht_testResult(catchExecuted, true));
  results.push(ht_testResult(finallyExecuted, true));

  // Scenario 16: Try without catch (just finally)
  let justFinallyExecuted = false;
  try {
    // no error
  } finally {
    justFinallyExecuted = true;
  }
  results.push(ht_testResult(justFinallyExecuted, true));

  ht_return(results);
}
      `)
    ]);
  });
});
