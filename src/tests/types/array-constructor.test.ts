import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Array Constructor (new Array)', async () => {
  it('transpiles new Array() - empty array', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr = new Array();
            ht_return([
              ht_testResult(arr, [], 'new Array()'),
              ht_testResult(arr.length, 0, 'new Array().length'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(0) - empty array', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr = new Array(0);
            ht_return([
              ht_testResult(arr, [], 'new Array(0)'),
              ht_testResult(arr.length, 0, 'new Array(0).length'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(length) - sparse array', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr = new Array(5);
            ht_return([
              ht_testResult(arr.length, 5, 'new Array(5).length'),
              ht_testResult(arr[0], undefined, 'new Array(5)[0]'),
              ht_testResult(arr[1], undefined, 'new Array(5)[1]'),
              ht_testResult(arr[4], undefined, 'new Array(5)[4]'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(item1, item2, ...) - array with elements', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr1 = new Array(1, 2, 3);
            const arr2 = new Array('a', 'b');
            ht_return([
              ht_testResult(arr1, [1, 2, 3], 'new Array(1, 2, 3)'),
              ht_testResult(arr1.length, 3, 'new Array(1, 2, 3).length'),
              ht_testResult(arr2, ['a', 'b'], "new Array('a', 'b')"),
              ht_testResult(arr2.length, 2, "new Array('a', 'b').length"),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(string) - string treated as element, not length', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr = new Array('5');
            ht_return([
              ht_testResult(arr, ['5'], "new Array('5')"),
              ht_testResult(arr.length, 1, "new Array('5').length"),
              ht_testResult(arr[0], '5', "new Array('5')[0]"),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(nonInteger) - non-integer number treated as element', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr1 = new Array(2.5);
            const arr2 = new Array(3.14);
            ht_return([
              ht_testResult(arr1, [2.5], 'new Array(2.5)'),
              ht_testResult(arr1.length, 1, 'new Array(2.5).length'),
              ht_testResult(arr2, [3.14], 'new Array(3.14)'),
              ht_testResult(arr2.length, 1, 'new Array(3.14).length'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(negative) - throws RangeError', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            let errorCaught = false;
            try {
              const arr = new Array(-1);
            } catch (e) {
              errorCaught = true;
            }
            ht_return([
              ht_testResult(errorCaught, true, 'new Array(-1) throws error'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array(length) with variable', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const length = 3;
            const arr = new Array(length);
            ht_return([
              ht_testResult(arr.length, 3, 'new Array(length).length'),
              ht_testResult(arr[0], undefined, 'new Array(length)[0]'),
              ht_testResult(arr[2], undefined, 'new Array(length)[2]'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array() with mixed types', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            // @ts-expect-error - Array constructor with mixed types is valid at runtime
            const arr = new Array(1, 'two', true, null);
            ht_return([
              ht_testResult(arr.length, 4, 'new Array(1, "two", true, null).length'),
              ht_testResult(arr[0], 1, 'arr[0]'),
              ht_testResult(arr[1], 'two', 'arr[1]'),
              ht_testResult(arr[2], true, 'arr[2]'),
              ht_testResult(arr[3], null, 'arr[3]'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array() with large length', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr = new Array(10);
            ht_return([
              ht_testResult(arr.length, 10, 'new Array(10).length'),
              ht_testResult(arr[0], undefined, 'new Array(10)[0]'),
              ht_testResult(arr[9], undefined, 'new Array(10)[9]'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array() - sparse array behavior', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr = new Array(3);
            arr[1] = 'middle';
            ht_return([
              ht_testResult(arr.length, 3, 'new Array(3).length after assignment'),
              ht_testResult(arr[0], undefined, 'new Array(3)[0]'),
              ht_testResult(arr[1], 'middle', 'new Array(3)[1]'),
              ht_testResult(arr[2], undefined, 'new Array(3)[2]'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles new Array() - single element array', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr1 = new Array('single');
            const arr2 = new Array(true);
            ht_return([
              ht_testResult(arr1, ['single'], "new Array('single')"),
              ht_testResult(arr1.length, 1, "new Array('single').length"),
              ht_testResult(arr2, [true], 'new Array(true)'),
              ht_testResult(arr2.length, 1, 'new Array(true).length'),
            ]);
          }
        `),
    ]);
  });

  it('transpiles Array() without new keyword - equivalent to new Array()', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main() {
            const arr1 = Array();
            const arr2 = Array(5);
            const arr3 = Array(1, 2, 3);
            ht_return([
              ht_testResult(arr1, [], 'Array()'),
              ht_testResult(arr1.length, 0, 'Array().length'),
              ht_testResult(arr2.length, 5, 'Array(5).length'),
              ht_testResult(arr2[0], undefined, 'Array(5)[0]'),
              ht_testResult(arr3, [1, 2, 3], 'Array(1, 2, 3)'),
              ht_testResult(arr3.length, 3, 'Array(1, 2, 3).length'),
            ]);
          }
        `),
    ]);
  });
});








