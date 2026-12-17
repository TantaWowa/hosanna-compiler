import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('Object method shorthand diagnostics', async () => {

  it('errors on object method shorthand in switch with nested ifs', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const myobj = {
            myFunction() {
              return 123;
            }
          };

          let a = 1;
          let b = 2;
          let c = 3;
          let flag = false;

          switch (a) {
            case 1:
              if (b === 2) {
                if (c === 3) {
                  if (typeof myobj.myFunction === "function") {
                    console.info("bla bla");
                    flag = true;
                  }
                }
              }
              break;

            case 2:
              ht_return([
                ht_testResult("wrong case hit", false)
              ]);
              break;

            default:
              ht_return([
                ht_testResult("default hit", false)
              ]);
          }

          ht_return([
            ht_testResult(flag, true)
          ]);
        }
        `)
    ], /FunctionExpressionOnAnonymousObject/);
  });

  it('errors on object method shorthand in switch with nested ifs and typeof check inside array.some', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const myobj = {
            myFunction() {
              return 999;
            }
          };

          let a = 1;
          let b = 2;
          let c = 3;

          const arr = [1, 2, 3];
          let result = false;

          switch (a) {
            case 1:
              if (b === 2) {
                if (c === 3) {
                  result = arr.some(x => {
                    if (x === 2) {
                      if (typeof myobj.myFunction === "function") {
                        console.info("inside array.some typeof check");
                        return true;
                      }
                    }
                    return false;
                  });
                }
              }
              break;

            default:
              ht_return([
                ht_testResult("wrong branch", false)
              ]);
          }

          ht_return([
            ht_testResult(result, true)
          ]);
        }
        `)
    ], /FunctionExpressionOnAnonymousObject/);
  });

  it('errors on object method shorthand in switch with nested ifs without typeof check inside array.some', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const myobj = {
            myFunction() {
              return 999;
            }
          };

          let a = 1;
          let b = 2;
          let c = 3;

          const arr = [1, 2, 3];
          let result = false;

          switch (a) {
            case 1:
              if (b === 2) {
                if (c === 3) {
                  result = arr.some(x => {
                    if (x === 2) {
                      if (myobj.myFunction) {
                        console.info("inside array.some typeof check");
                        return true;
                      }
                    }
                    return false;
                  });
                }
              }
              break;

            default:
              ht_return([
                ht_testResult("wrong branch", false)
              ]);
          }

          ht_return([
            ht_testResult(result, true)
          ]);
        }
        `)
    ], /FunctionExpressionOnAnonymousObject/);
  });

  it('errors on object method shorthand inside array.some callback', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        function _main() {
          const obj = {
            value: 5,
            getValue() {
              return this.value;
            }
          };

          const arr = [1, 2, 3];
          let result = false;
          result = arr.some(x => {
            return x === obj.getValue();
          });

          ht_return([
            ht_testResult(result, true)
          ]);
        }
        `
      )
    ], /FunctionExpressionOnAnonymousObject/);
  });
});
