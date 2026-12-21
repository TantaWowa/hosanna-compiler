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

  it('sanity: string lastIndexOf preserves delimiter, bound and receiver semantics', async () => {
    const cases: [string, string][] = [
      ['//', '/'], ['x/', '/'], ['x//', '/'], ['client1/tiles/banner.png', '/'],
      ['école-écriture-étoile', 'é'], ['日本/日本/日本', '/'], ['a😀b', 'b'], ['😀x😀y', '😀'],
      ['abababababa', 'aba'], ['abababababa-long-tail', 'aba'], ['abc', ''],
    ];
    for (const length of [0, 1, 2, 3, 4, 7, 8, 9, 15, 16, 17, 63, 64, 65]) {
      const suffix = 'x'.repeat(length);
      cases.push([suffix, '/'], ['/' + suffix, '/'], ['a/b/c/d/e/' + suffix, '/'], ['////' + suffix, '/']);
    }
    const expected = cases.map(([text, needle]) => text.lastIndexOf(needle));

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function find(value: string | string[]) {
  return value.lastIndexOf('/');
}

function _main() {
  const pairs: string[][] = ${JSON.stringify(cases)};
  const results: number[] = [];
  for (const pair of pairs) {
    results.push(pair[0].lastIndexOf(pair[1]));
  }
  const lastIndexOf = (value: number) => value + 1;
  const text = '/x/y/';
  ht_return([
    ht_testResult(results, ${JSON.stringify(expected)}, 'last delimiter matches TS'),
    ht_testResult(text.lastIndexOf('/', undefined), 4),
    ht_testResult(text.lastIndexOf('/', 0), 0),
    ht_testResult(text.lastIndexOf('/', -1), 0),
    ht_testResult(text.lastIndexOf('/', 3.5), 2),
    ht_testResult(text.lastIndexOf('/', 99), 4),
    ht_testResult(find(text), 4),
    ht_testResult(find(['/', 'x', '/', 'y']), 2),
    ht_testResult(lastIndexOf(7), 8),
  ]);
}
`
      ),
    ]);
  });
});
