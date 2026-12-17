import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Iteration tests: WHILE scenarios', async () => {

  describe('WHILE basic functionality', async () => {

    it('while loop increments until condition is false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let res = [];
            while (count < 3) {
              console.info('count:', count);
              res.push(count);
              count++;
            }
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('while loop does not run if condition is false initially', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 10;
            let res = [];
            while (count < 3) {
              console.info('should not run');
              res.push(count);
              count++;
            }
            ht_return([
              ht_testResult(res, [])
            ]);
          }
        `)
      ]);
    });

    it('one-line while loop without braces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const obj = { count: 0 };
            const result: number[] = [];
            while (obj.count < 3) result.push(obj.count++);
            ht_return([
              ht_testResult(result, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('one-line while loop that does not run if condition is false initially', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const obj = { count: 10 };
            let res = [];
            while (obj.count < 3) res.push(obj.count++);
            ht_return([
              ht_testResult(res, [])
            ]);
          }
        `)
      ]);
    });

    it('one-line while loop with increment operation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            while (count < 5) count++;
            ht_return([
              ht_testResult(count, 5)
            ]);
          }
        `)
      ]);
    });

    it('one-line while loop pushing to array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const obj = { count: 0 };
            const result: number[] = [];
            while (obj.count < 3) result.push(obj.count++);
            ht_return([
              ht_testResult(result, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('while loop breaks early', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let res = [];
            while (count < 10) {
              if (count === 3) {
                console.info('breaking');
                break;
              }
              console.info('count:', count);
              res.push(count);
              count++;
            }
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('while loop continues to next iteration with continue', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let res = [];
            while (count < 5) {
              count++;
              if (count % 2 === 0) {
                console.info('continue at:', count);
                continue;
              }
              console.info('adding:', count);
              res.push(count);
            }
            ht_return([
              ht_testResult(res, [1, 3, 5])
            ]);
          }
        `)
      ]);
    });

  });

  describe('WHILE with complex condition', async () => {

    it('while loop with multiple conditions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let max = 3;
            let res = [];
            while (count < max && max < 5) {
              console.info('count:', count);
              res.push(count);
              count++;
            }
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('while loop condition changes during execution', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let a = 0;
            let b = 5;
            let res = [];
            while (a < b) {
              console.info('loop:', a, b);
              res.push([a, b]);
              a++;
              b--;
            }
            ht_return([
              ht_testResult(res, [[0,5], [1,4], [2,3]])
            ]);
          }
        `)
      ]);
    });

  });

  describe('WHILE with closures', async () => {


    it('captures loop counter inside closure and pushes to array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let i = 0;
          let res = [];
          while (i < 4) {
            const capture = () => {
              res.push(i);
            };
            capture();
            i++;
          }
          ht_return([
            ht_testResult(res, [0, 1, 2, 3])
          ]);
        }
      `)
      ]);
    });

    it('modifies while condition mid-loop to stop early', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let scope = {
            i:0,
            limit:5
          };
          let res = [];
          const stopEarly = () => {
            if (scope.i === 2) {
              scope.limit = 2;
            }
          };
          while (scope.i < scope.limit) {
            res.push(scope.i);
            stopEarly();
            scope.i++;
          }
          ht_return([
            ht_testResult(res, [0, 1, 2])
          ]);
        }
      `)
      ]);
    });

    it('closure inside loop doubles the counter value each iteration', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let i = 1;
          let res = [];
          while (i <= 4) {
            const doubler = () => {
              return i * 2;
            };
            res.push(doubler());
            i++;
          }
          ht_return([
            ht_testResult(res, [2, 4, 6, 8])
          ]);
        }
      `)
      ]);
    });

    it('closure counts how many times it is called inside the loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let scope = {callCount:0};
          const counter = () => {
            scope.callCount++;
          };
          let i = 0;
          while (i < 3) {
            counter();
            i++;
          }
          ht_return([
            ht_testResult(scope.callCount, 3)
          ]);
        }
      `)
      ]);
    });

  });




});
