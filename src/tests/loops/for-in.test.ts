import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Iteration tests: FOR-IN scenarios', async () => {

  describe('FOR-IN with Objects', async () => {

    it('basic for-in on object keys', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let obj = { a: 1, b: 2, c: 3 };
            let res = [];
            for (const key in obj) {
              console.info('key:', key);
              res.push(key);
            }
            ht_return([
              ht_testResult(res, ["a", "b", "c"])
            ]);
          }
        `)
      ]);
    });

    it('for-in accessing values via key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let obj = { a: 1, b: 2, c: 3 };
            let res = [];
            for (const key in obj) {
              console.info('value:', obj[key]);
              res.push(obj[key]);
            }
            ht_return([
              ht_testResult(res, [1, 2, 3])
            ]);
          }
        `)
      ]);
    });

    it('for-in on object with nested object values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let obj = {
              a: { inner: 10 },
              b: { inner: 20 },
              c: { inner: 30 }
            };
            let res = [];
            for (const key in obj) {
              console.info('inner:', obj[key].inner);
              res.push(obj[key].inner);
            }
            ht_return([
              ht_testResult(res, [10, 20, 30])
            ]);
          }
        `)
      ]);
    });

    it('for-in on empty object', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let obj = {};
            let res = [];
            for (const key in obj) {
              console.info('should not run');
              res.push(key);
            }
            ht_return([
              ht_testResult(res, [])
            ]);
          }
        `)
      ]);
    });

    it('one-line for-in loop without braces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const obj = { a: 1, b: 2, c: 3 };
            const keys: string[] = [];
            for (const key in obj) keys.push(key);
            ht_return([
              ht_testResult(keys.length, 3),
              ht_testResult(keys.indexOf('a') >= 0, true),
              ht_testResult(keys.indexOf('b') >= 0, true),
              ht_testResult(keys.indexOf('c') >= 0, true)
            ]);
          }
        `)
      ]);
    });

    //I don't think this is even possible in typescript
    it.skip('throws diangostic if there is more than one declaration in for-in', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let obj = { a: 1, b: 2, c: 3 };
            for (const key in obj, 'str' as any) {
              console.info('key:', key);
            }
          }
        `)
      ], /ForInMultipleDeclaratorsNotSupported.*/);
    });
  });

  describe('FOR-IN with Arrays (indexes)', async () => {

    it('for-in on array to get indexes', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let arr = [10, 20, 30];
            let res = [];
            for (const index in arr) {
              console.info('index:', index);
              res.push(index);
            }
            ht_return([
              ht_testResult(res, ["0", "1", "2"])
            ]);
          }
        `)
      ]);
    });

    it('for-in on array to get values via index', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let arr = [10, 20, 30];
            let res = [];
            for (const index in arr) {
              console.info('value:', arr[index]);
              res.push(arr[index]);
            }
            ht_return([
              ht_testResult(res, [10, 20, 30])
            ]);
          }
        `)
      ]);
    });

    it('for-in on empty array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let arr = [];
            let res = [];
            for (const index in arr) {
              console.info('should not run');
              res.push(index);
            }
            ht_return([
              ht_testResult(res, [])
            ]);
          }
        `)
      ]);
    });

  });

  describe('FOR-IN with Strings', async () => {

    it('for-in on string (indexes)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let str = "abc";
            console.info('get string', str[0], str[1], str[2]);
            let res = [];
            // hs:disable-next-line HS-1163
            for (const index in str as any) {
              console.info('index:', index);
              res.push(index);
            }
            ht_return([
              ht_testResult(res, ["0", "1", "2"])
            ]);
          }
        `)
      ]);
    });

    it('for-in on string to get chars via index', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let str = "abc";
            let res = [];
            // hs:disable-next-line HS-1163
            for (const index in str as any) {
              console.info('char:', str[index]);
              res.push(str[index]);
            }
            ht_return([
              ht_testResult(res, ["a", "b", "c"])
            ]);
          }
        `)
      ]);
    });

    it('for-in on empty string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            let str = "";
            let res = [];
            // hs:disable-next-line HS-1163
            for (const index in str as any) {
              console.info('should not run');
              res.push(index);
            }
            ht_return([
              ht_testResult(res, [])
            ]);
          }
        `)
      ]);
    });

  });

  describe('FOR-IN with closures', async () => {

    it('Calls function  for-in loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let scope = {concatKeys: ''};
          const obj = { a: 1, b: 2, c: 3 };
          const appendKey = (key) => {
            // hs:disable-next-line HS-1163
            scope.concatKeys += key;
          };
          for (const key in obj) {
            appendKey(key);
          }
          ht_return([
            ht_testResult(scope.concatKeys, 'abc')
          ]);
        }
      `)
      ]);
    });

    it('captures key inside closure and pushes to array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj = { x: 10, y: 20, z: 30 };
          let res = [];
          for (const key in obj) {
            const capture = () => {
              res.push(key);
            };
            capture();
          }
          ht_return([
            ht_testResult(res, ['x', 'y', 'z'])
          ]);
        }
      `)
      ]);
    });

    it('modifies object during iteration with closure', async () => {
      // JS semantics: deleting a not-yet-visited key during for-in skips that
      // key. Roku native `for each key in aa` matches this for plain AAs.
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj = { a: 1, b: 2, c: 3 };
          let res = [];
          const removeC = () => {
            delete obj.c;
          };
          for (const key in obj) {
            res.push(key);
            if (key === 'b') {
              removeC();
            }
          }
          ht_return([
            ht_testResult(res, ['a', 'b'])
          ]);
        }
      `)
      ]);
    });

    it('closure augments each value during for-in loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj = { a: 1, b: 2, c: 3 };
          let res = {};
          for (const key in obj) {
            const augment = () => {
              res[key] = obj[key] * 2;
            };
            augment();
          }
          ht_return([
            ht_testResult(res, { a: 2, b: 4, c: 6 })
          ]);
        }
      `)
      ]);
    });

    it('captures index in closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj = { a: 1, b: 2, c: 3 };
          let res = [];

          for (const key in obj) {
            const capture = () => {
              return key;
            };
            res.push(capture());
          }
          ht_return([
            ht_testResult(res, ['a', 'b', 'c'])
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
          let scope = {count: 0};
          const obj = { a: 1, b: 2, c: 3, d: 4 };
          const counter = () => {
            scope.count++;
          };
          for (const key in obj) {
            counter();
          }
          ht_return([
            ht_testResult(scope.count, 4)
          ]);
        }
      `)
      ]);
    });

  });


});
