import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Iteration tests: DO-WHILE scenarios', async () => {

  describe('DO-WHILE basic functionality', async () => {

    it('do-while loop increments until condition is false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let res = [];
            do {
              console.info('count:', count);
              res.push(count);
              count++;
            } while (count < 3);
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('do-while loop runs at least once even if condition is false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 10;
            let res = [];
            do {
              console.info('should run once');
              res.push(count);
              count++;
            } while (count < 3);
            ht_return([
              ht_testResult(res, [10])
            ]);
          }
        `)
      ]);
    });

    it('do-while loop breaks early', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let res = [];
            do {
              if (count === 3) {
                console.info('breaking');
                break;
              }
              console.info('count:', count);
              res.push(count);
              count++;
            } while (count < 10);
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('do-while loop continues to next iteration with continue', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let res = [];
            do {
              count++;
              if (count % 2 === 0) {
                console.info('continue at:', count);
                continue;
              }
              console.info('adding:', count);
              res.push(count);
            } while (count < 5);
            ht_return([
              ht_testResult(res, [1, 3, 5])
            ]);
          }
        `)
      ]);
    });

  });

  describe('DO-WHILE with complex condition', async () => {

    it('do-while loop with multiple conditions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let count = 0;
            let max = 3;
            let res = [];
            do {
              console.info('count:', count);
              res.push(count);
              count++;
            } while (count < max && max < 5);
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ]);
    });

    it('do-while loop condition changes during execution', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let a = 0;
            let b = 5;
            let res = [];
            do {
              console.info('loop:', a, b);
              res.push([a, b]);
              a++;
              b--;
            } while (a < b);
            ht_return([
              ht_testResult(res, [[0,5], [1,4], [2,3]])
            ]);
          }
        `)
      ]);
    });

  });

  describe('DO-WHILE with closures', async () => {

    it('captures variable outside the loop and modifies it across iterations', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let total = 0;
          const adder = (val: number) => {
            total += val;
          };
          let i = 0;
          do {
            adder(2);
            i++;
          } while (i < 3);
          ht_return([
            ht_testResult(total, 6)
          ]);
        }
      `)
      ]);
    });

    it('captures loop variable inside closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let res = [];
          let i = 0;
          do {
            const capture = () => {
              res.push(i);
            };
            capture();
            i++;
          } while (i < 3);
          ht_return([
            ht_testResult(res, [0, 1, 2])
          ]);
        }
      `)
      ]);
    });

    it('modifies while condition from inside closure to break early', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let scope = {
          count: 0,
           max: 5
          };
          let res = [];
          const stopEarly = () => {
            if (scope.count === 2) {
              scope.max = 2;
            }
          };
          do {
            res.push(scope.count);
            stopEarly();
            scope.count++;
          } while (scope.count < scope.max);
          ht_return([
            ht_testResult(res, [0, 1, 2])
          ]);
        }
      `)
      ]);
    });

    it('closure captures and updates array during loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let res = [];
          let i = 0;
          do {
            const pushItem = (x) => {
              // hs:disable-next-line HS-1163
              res.push(x * 2);
            };
            pushItem(i);
            i++;
          } while (i < 3);
          ht_return([
            ht_testResult(res, [0, 2, 4])
          ]);
        }
      `)
      ]);
    });

    it('closure is defined outside loop but used inside loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let multiplier = 3;
          let res = [];
          const multiply = (x) => {
            // hs:disable-next-line HS-1163
            return x * multiplier;
          };
          let i = 0;
          do {
            res.push(multiply(i));
            i++;
          } while (i < 3);
          ht_return([
            ht_testResult(res, [0, 3, 6])
          ]);
        }
      `)
      ]);
    });

  });


});
