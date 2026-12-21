import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Type System', async () => {

  it.each([
    ['string | number[]', 'padded'],
    ['any', 'padded'],
    ['unknown', 'padded'],
    ['string | number[]', 'value'],
    ['any', 'value'],
    ['unknown', 'value']
  ])('sanity: typeof string narrowing preserves inferred local string operations (%s, %s.length)', async (inputType, receiver) => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/codec.ts', `
export function inferred(value: ${inputType}): string | number {
  if (typeof value === 'string') {
    let padded = value;
    const paddingNeeded = (4 - (${receiver}.length % 4)) % 4;
    padded += '='.repeat(paddingNeeded);
    padded = padded.replace(/-/g, '+').replace(/_/g, '/');
    return padded;
  }
  if (Array.isArray(value)) {
    const padded = value;
    return padded.length;
  }
  return -1;
}
export function annotated(value: ${inputType}): string | number {
  if (typeof value === 'string') {
    let padded: string = value;
    const paddingNeeded = (4 - (${receiver}.length % 4)) % 4;
    padded += '='.repeat(paddingNeeded);
    padded = padded.replace(/-/g, '+').replace(/_/g, '/');
    return padded;
  }
  if (Array.isArray(value)) {
    const padded = value;
    return padded.length;
  }
  return -1;
}
export function unguarded(value: any): number {
  // hs:disable-next-line HS-1163
  return value.length;
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { inferred, annotated, unguarded } from './codec';
function _main() {
  ht_return([
    ht_testResult(inferred('-_a'), '+/a='),
    ht_testResult(annotated('-_a'), '+/a='),
    ht_testResult(inferred('-_a'), annotated('-_a')),
    ht_testResult(inferred('abcd'), 'abcd'),
    ht_testResult(annotated('abcd'), 'abcd'),
    ht_testResult(inferred('abcd'), annotated('abcd')),
    ht_testResult(inferred([1, 2, 3]), 3),
    ht_testResult(annotated([1, 2, 3]), 3),
    ht_testResult(inferred([]), 0),
    ht_testResult(annotated([]), 0),
    ht_testResult(unguarded([1, 2, 3]), 3),
    ht_testResult(unguarded([]), 0),
    ht_testResult(unguarded('Live TV'), 7),
    ht_testResult(unguarded(''), 0)
  ]);
}
      `)
    ]);
    const generated = result.files.find(file => file.path === 'source/codec.brs')?.contents;
    expect(generated).toBeDefined();
    expect(generated?.match(new RegExp('len\\(' + receiver + '\\)', 'g'))).toHaveLength(2);
    expect(generated?.match(/hs_string_repeat\("=", paddingNeeded\)/g)).toHaveLength(2);
    expect(generated?.match(/hs_string_Replace\(/g)).toHaveLength(4);
    expect(generated?.match(/return padded\?\.count\?\(\)/g)).toHaveLength(2);
    expect(generated).toContain('return hs_length(value)');
  });

  it('sanity: type system fundamentals', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: String operations
  const str = "hello";
  const upper = str.toUpperCase(); // Should be "HELLO"

  // Scenario 2: Number operations
  const num = 42.7;
  const isInt = Number.isInteger(num); // Should be false
  const parsed = Number.parseInt("42px") ?? 0; // Should be 42

  // Scenario 3: Boolean operations
  const bool = true;
  const boolStr = bool ? "yes" : "no"; // Should be "yes"

  // Scenario 4: Associative arrays (objects with string keys)
  const aa = {
    name: "test",
    value: 42
  };
  const aaValue = aa.name; // Should be "test"

  // Scenario 5: Enums
  enum Color {
    Red = "red",
    Blue = "blue"
  }
  const color = Color.Red; // Should be "red"

  // Scenario 6: Array operations
  const arr = [1, 2, 3];
  const arrCopy = [...arr]; // Should create copy
  const first = arr[0]; // Should be 1

  ht_return([
    ht_testResult(upper, "HELLO"),
    ht_testResult(isInt, false),
    ht_testResult(parsed, 42),
    ht_testResult(boolStr, "yes"),
    ht_testResult(aaValue, "test"),
    ht_testResult(color, "red"),
    ht_testResult(first, 1),
    ht_testResult(arrCopy.length, 3)
  ]);
}
      `)
    ]);
  });
});
