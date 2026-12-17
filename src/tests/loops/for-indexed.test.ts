import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Iteration tests: FOR-INDEXED scenarios', async () => {

  describe('Basic FOR-INDEXED loops', async () => {

    it('basic for-index loop from 0 to 2', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let res = [];
            for (let i = 0; i < 3; i++) {
              console.info('i:', i);
              res.push(i);
            }
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('one-line for loop without braces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const visibleIndices: number[] = [];
            const first = 1;
            const last = 5;
            for (let i = first; i <= last; i++) visibleIndices.push(i);
            ht_return([
              ht_testResult(visibleIndices, [1, 2, 3, 4, 5])
            ]);
          }
        `)
      ]);
    });

    it('for-index loop with custom step (i += 2)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let res = [];
            for (let i = 0; i < 5; i += 2) {
              console.info('i:', i);
              res.push(i);
            }
            ht_return([
              ht_testResult(res, [0, 2, 4])
            ]);
          }
        `)
      ]);
    });

    it('for-index loop that does not run (start > end)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let res = [];
            for (let i = 5; i < 3; i++) {
              console.info('should not run');
              res.push(i);
            }
            ht_return([
              ht_testResult(res, [])
            ]);
          }
        `)
      ]);
    });

  });

  describe('FOR-INDEXED with arrays', async () => {

    it('iterate array with for-index loop and collect values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [10, 20, 30];
            let res = [];
            for (let i = 0; i < arr.length; i++) {
              console.info('value:', arr[i]);
              res.push(arr[i]);
            }
            ht_return([
              ht_testResult(res, [10, 20, 30])
            ]);
          }
        `)
      ]);
    });

    it('iterate array backward using for-index loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [10, 20, 30];
            let res = [];
            for (let i = arr.length - 1; i >= 0; i--) {
              console.info('value:', arr[i]);
              res.push(arr[i]);
            }
            ht_return([
              ht_testResult(res, [30, 20, 10])
            ]);
          }
        `)
      ]);
    });

  });

  describe('FOR-INDEXED with closures', async () => {

    it('captures loop index in closure and pushes to array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let res = [];
            for (let i = 0; i < 3; i++) {
              const capture = () => {
                res.push(i);
              };
              capture();
            }
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('modifies external array inside closure during loop, caputring index', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let arr = [1, 2, 3];
            for (let i = 0; i < arr.length; i++) {
              const double = () => {
                arr[i] = arr[i] * 2;
              };
              double();
            }
            ht_return([
              ht_testResult(arr, [2, 4, 6])
            ]);
          }
        `)
      ]);
    });

    it('closure counts number of iterations', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let scope = {count: 0};
            for (let i = 0; i < 4; i++) {
              const increment = () => {
                scope.count++;
              };
              increment();
            }
            ht_return([
              ht_testResult(scope.count, 4)
            ]);
          }
        `)
      ]);
    });
    it('captures a derived variable while looping - so , captures another variable inside the loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              let capture: () => string;
              for (let i = 0; i < 3; i++) {
                  const message = 'Hello ' + i;
                  capture = () => {
                      return message;
                  };
              }
              let a = capture();
              ht_return([
                ht_testResult(a, 'Hello 2')
              ]);
            }
          `)
      ]);
    });
    it('captures a derived variable while looping multiple times - so , captures another variable inside the loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              let capture: () => string;
              let res = [];
              for (let i = 0; i < 3; i++) {
                  const message = 'Hello ' + i;
                  capture = () => {
                      return message;
                  };
                  res.push(capture());
              }
              ht_return([
                ht_testResult(res, ['Hello 0', 'Hello 1', 'Hello 2'])
              ]);
            }
          `)
      ]);
    });


  });

});
