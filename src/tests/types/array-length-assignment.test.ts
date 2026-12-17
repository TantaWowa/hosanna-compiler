import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Array length assignment', async () => {
  describe('basic truncation', async () => {
    it('clears array when length is set to 0', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              arr.length = 0;

              ht_return([
                ht_testResult(arr.length, 0),
                ht_testResult(arr[0], undefined),
                ht_testResult(arr[1], undefined),
              ]);
            }
          `),
      ]);
    });

    it('truncates array to smaller size', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              arr.length = 2;

              ht_return([
                ht_testResult(arr.length, 2),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], undefined),
                ht_testResult(arr[3], undefined),
              ]);
            }
          `),
      ]);
    });

    it('truncates array to size 1', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [10, 20, 30];
              arr.length = 1;

              ht_return([
                ht_testResult(arr.length, 1),
                ht_testResult(arr[0], 10),
                ht_testResult(arr[1], undefined),
              ]);
            }
          `),
      ]);
    });
  });

  describe('array extension', async () => {
    it('extends array with undefined slots', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2];
              arr.length = 5;

              ht_return([
                ht_testResult(arr.length, 5),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], undefined),
                ht_testResult(arr[3], undefined),
                ht_testResult(arr[4], undefined),
              ]);
            }
          `),
      ]);
    });

    it('extends empty array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr: number[] = [];
              arr.length = 3;

              ht_return([
                ht_testResult(arr.length, 3),
                ht_testResult(arr[0], undefined),
                ht_testResult(arr[1], undefined),
                ht_testResult(arr[2], undefined),
              ]);
            }
          `),
      ]);
    });
  });

  describe('read after write', async () => {
    it('returns correct length after truncation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              arr.length = 3;
              const newLength = arr.length;

              ht_return([
                ht_testResult(newLength, 3),
                ht_testResult(arr.length, 3),
              ]);
            }
          `),
      ]);
    });

    it('returns correct length after extension', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2];
              arr.length = 10;
              const newLength = arr.length;

              ht_return([
                ht_testResult(newLength, 10),
                ht_testResult(arr.length, 10),
              ]);
            }
          `),
      ]);
    });
  });

  describe('array methods after resize', async () => {
    it('works with push after truncation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              arr.length = 2;
              arr.push(99);

              ht_return([
                ht_testResult(arr.length, 3),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], 99),
              ]);
            }
          `),
      ]);
    });

    it('works with array access after extension', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2];
              arr.length = 5;
              arr[2] = 99;
              arr[4] = 100;

              ht_return([
                ht_testResult(arr.length, 5),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], 99),
                ht_testResult(arr[3], undefined),
                ht_testResult(arr[4], 100),
              ]);
            }
          `),
      ]);
    });
  });

  describe('nested arrays', async () => {
    it('truncates array containing arrays', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [[1, 2], [3, 4], [5, 6]];
              arr.length = 2;

              ht_return([
                ht_testResult(arr.length, 2),
                ht_testResult(arr[0][0], 1),
                ht_testResult(arr[1][0], 3),
                ht_testResult(arr[2], undefined),
              ]);
            }
          `),
      ]);
    });
  });

  describe('edge cases', async () => {
    it('handles setting length to current length (no-op)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3];
              arr.length = 3;

              ht_return([
                ht_testResult(arr.length, 3),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], 3),
              ]);
            }
          `),
      ]);
    });

    it('handles non-integer numbers', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              arr.length = 2.7; // Should truncate to 2

              ht_return([
                ht_testResult(arr.length, 2),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], undefined),
              ]);
            }
          `),
      ]);
    });

    it('handles compound assignment +=', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3];
              arr.length += 2;

              ht_return([
                ht_testResult(arr.length, 5),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], 3),
                ht_testResult(arr[3], undefined),
                ht_testResult(arr[4], undefined),
              ]);
            }
          `),
      ]);
    });

    it('handles compound assignment -=', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              arr.length -= 2;

              ht_return([
                ht_testResult(arr.length, 3),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 2),
                ht_testResult(arr[2], 3),
                ht_testResult(arr[3], undefined),
              ]);
            }
          `),
      ]);
    });

    it('throws error for negative length', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = [1, 2, 3];
              let caughtError = false;
              try {
                arr.length = -1;
              } catch (e) {
                caughtError = true;
              }
              ht_return([ht_testResult(caughtError, true)]);
            }
          `),
      ]);
    });

    it('handles string arrays', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr = ['a', 'b', 'c', 'd'];
              arr.length = 2;

              ht_return([
                ht_testResult(arr.length, 2),
                ht_testResult(arr[0], 'a'),
                ht_testResult(arr[1], 'b'),
                ht_testResult(arr[2], undefined),
              ]);
            }
          `),
      ]);
    });

    it('handles mixed type arrays', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr: any[] = [1, 'two', true, null];
              arr.length = 2;

              ht_return([
                ht_testResult(arr.length, 2),
                ht_testResult(arr[0], 1),
                ht_testResult(arr[1], 'two'),
                ht_testResult(arr[2], undefined),
              ]);
            }
          `),
      ]);
    });
  });
});








