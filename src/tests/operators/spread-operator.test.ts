import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('spread operator tests', async () => {

  describe('spread operator objects tests', async () => {
    it('spreads values into an array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      function _main() {
        const arr1 = [1, 2, 3];
        const arr2 = [4, 5, ...arr1, 6];
        ht_return([
          ht_testResult(arr1, [1, 2, 3]),
          ht_testResult(arr2, [4, 5, 1, 2, 3, 6])
        ]);
      }
      `),
      ]);
    });

    it(`spread simple with objects`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj1 = { x: 1, y: 2 };
            const obj2 = { ...obj1, z: 3 };
            ht_return([
              ht_testResult(obj1, { x: 1, y: 2 }),
              ht_testResult(obj2, { x: 1, y: 2, z: 3 })
            ]);
          }
          `),
      ]);
    });

    it(`client2 merging data from method call with literal overrides`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function getProfileData() {
             return {
               theme: "dark",
               autoPlayNextEpisode: false,
               otherKey: 123
             };
           }

           function _main() {
             const userLang = "es";
             const autoNext = true;
             const autoPreview = false;

             const merged = {
               ...getProfileData(),
               language: userLang,
               autoPlayNextEpisode: !!autoNext,
               autoPlayPreview: !!autoPreview
             };

             ht_return([
               ht_testResult(merged.language, "es", 'language'),
               ht_testResult(merged.autoPlayNextEpisode, true, 'autoPlayNextEpisode'),
               ht_testResult(merged.autoPlayPreview, false, 'autoPlayPreview'),
               ht_testResult(merged.theme, "dark", 'theme'),
               ht_testResult(merged.otherKey, 123, 'otherKey')
             ]);
           }
          `
        ),
      ]);
    });



    it(`spreads array to get max of a bunch of ints`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [1, 2, 3, 4, 5];
            const max = Math.max(...arr);
            const min = Math.min(...arr);

            ht_return([
              ht_testResult(max, 5),
              ht_testResult(min, 1),
              //more ambitious SpreadElement
              ht_testResult(Math.max(1, 2, 3, 4, 5), 5),
              ht_testResult(Math.max(...[10,8,2], 290, 23), 290)
            ]);
          }
          `),
      ]);
    })

    it(`spread more complex objects`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj1 = { x: 1, y: 2 };
            const obj2 = { a: 3, b: 4, ...obj1, c: 5 };
            const obj3 = { a: 3, b: 4, ...obj1, c: 5, ...{ d: 6, e: 7 } };
            const obj4 = { a: 3, b: 4, ...obj1, c: 5, ...{ d: 6, e: 7, ...{ f: 8, g: 9 } } };

            ht_return([
              ht_testResult(obj1, { x: 1, y: 2 }),
              ht_testResult(obj2, { a: 3, b: 4, x: 1, y: 2, c: 5 }),
              ht_testResult(obj3, { a: 3, b: 4, x: 1, y: 2, c: 5, d: 6, e: 7 }),
              ht_testResult(obj4, { a: 3, b: 4, x: 1, y: 2, c: 5, d: 6, e: 7, f: 8, g: 9 })
            ]);
          }
          `),
      ]);
    });

    it(`spreads arrays into an object`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [1, 2, 3];
            const obj = { ...arr, a: 4, b: 5 };

            ht_return([
              ht_testResult(arr, [1, 2, 3]),
              ht_testResult(obj, { "0": 1, "1": 2, "2": 3, a: 4, b: 5 })
            ]);
          }
          `),
      ]);
    });

    //not supported
    it(`spreads strings into an object`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const str = "abc";
            // hs:disable-next-line HS-1163
            const obj = { ...(str as any), a: 4, b: 5 };

            ht_return([
              ht_testResult(str, "abc"),
              ht_testResult(obj, { "0": "a", "1": "b", "2": "c", a: 4, b: 5 })
            ]);
          }
          `),
      ]);
    });

    it(`corectly observes order`, async () => {
      await transpileAndRunBrs([
        // use an array, and a couple of objects to observe merge order
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [1, 2, 3];
            const obj1 = { a: 4, b: 5 };
            const obj2 = { c: 6, d: 7 };
            const obj = { ...arr, ...obj1, ...obj2 };

            ht_return([
              ht_testResult(obj, { "0": 1, "1": 2, "2": 3, a: 4, b: 5, c: 6, d: 7 })
            ]);
          }
          `),
      ]);
    });

    it(`allows object response from function to be spread`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const obj = { ...getObject(), "hello": "world" };

          ht_return([
            ht_testResult(obj, { x: 10, y: 20, hello: "world" })
          ]);
        }

        function getObject() {
          return { x: 10, y: 20 };
        }
      `)]
      );
    });

    it(`allows array response from functions to be spread`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const obj = { ...getArray(), "hello": "world" };

          ht_return([
            ht_testResult(obj, { "0": "x", "1": "y", hello: "world" })
          ]);
        }

        function getArray() {
          return ["x", "y"];
        }
      `)]
      );
    });

    it(`allows the result from a class method invocation to be spread`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MyClass } from './classes';
        function _main(){
        const myClass = new MyClass();
          const obj = { ...myClass.getObject(), "hello": "world" };

          ht_return([
            ht_testResult(obj, { x: 10, y: 20, hello: "world" })
          ]);
        }`),
        new HsTestFile('source/classes.ts',
          `
        export class MyClass{
        getObject(){
          return { x: 10, y: 20 };
        }
      }`)
      ]);
    });

    it(`allows the result from a class method invocation, when constructed to be spread`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MyClass } from './classes';
        function _main(){
        const myClass = new MyClass();
          const obj = { ...(new MyClass().getObject()), "hello": "world" };

          ht_return([
            ht_testResult(obj, { x: 10, y: 20, hello: "world" })
          ]);
        }`),
        new HsTestFile('source/classes.ts',
          `
        export class MyClass{
        getObject(){
          return { x: 10, y: 20 };
        }
      }`)
      ]);
    });

    it('allows later spreads to override earlier properties in headers-like scenario', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const defaultHeaders = { 'Accept': 'application/json', 'User-Agent': 'MyApp/1.0' };
            const options = { headers: { 'Content-Type': 'application/x-ndjson', 'Authorization': 'Bearer token123' } };

            const headers = { ...defaultHeaders, 'Content-Type': 'application/json', ...options.headers };

            ht_return([
              ht_testResult(headers['Accept'], 'application/json'),
              ht_testResult(headers['User-Agent'], 'MyApp/1.0'),
              ht_testResult(headers['Content-Type'], 'application/x-ndjson'), // should be overridden by options.headers
              ht_testResult(headers['Authorization'], 'Bearer token123')
            ]);
          }
          `),
      ]);
    });
  });

  describe('spread operator arrays tests', async () => {
    it(`spread operator with arrays`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr1 = [1, 2, 3];
            const arr2 = [4, 5, ...arr1, 6];

            ht_return([
              ht_testResult(arr1, [1, 2, 3]),
              ht_testResult(arr2, [4, 5, 1, 2, 3, 6])
            ]);
          }
          `),
      ]);
    });

    it('does not spread a normal push', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr1 = [1, 2, 3];
            const arr2 = [4, 5, arr1, 6];

            const arr3 =[];
            arr3.push(arr1);
            hello();

            const arr4 =[];
            arr4.push(23);

            ht_return([
              ht_testResult(arr3, [[1, 2, 3]]),
              ht_testResult(arr4, [23])
            ]);
          }
            function hello() {
            }
          `),
      ]);
    })

    it('can push a spread into an array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr1 = [1, 2, 3];
            const arr2 = [4, 5, ...arr1, 6];
            const arr3: number[] = [];

            arr3.push(...[7, ...arr2]);
            const arr4 = [];
            arr4.push(3);
            arr4.push(3, arr2);


            ht_return([
              ht_testResult(true, true),
              ht_testResult(arr1, [1, 2, 3]),
              ht_testResult(arr2, [4, 5, 1, 2, 3, 6]),
              ht_testResult(arr3, [7, 4, 5, 1, 2, 3, 6])
            ]);
          }
          `),
      ]);
    });

    it(`spread operator with more complex arrays`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr1 = [1, 2, 3];
            const arr2 = [4, getArray("a", "b"), ...arr1, 6, getSum(1, 2), arr1];
            const arr3 = [...getArray("a", "b"), ...arr1, ...[getSum(1, 2)], "c"];

            //NOTE BRS HAS BUGS THAT STOP IT FORMATTING JSON ON NESTED ARRAYS!
            ht_return([
              ht_testResult([1, 2, 3], [1, 2, 3]),
              ht_testResult(arr2, [4, ["a", "b"], 1, 2, 3, 6, 3, [1, 2, 3]], ""),
              ht_testResult(arr3, ["a", "b", 1, 2, 3, 3, "c"], "")
            ]);
          }

          function getArray(v1, v2): number[] {
            return [v1, v2];
          }

          function getSum(a, b) {
            // hs:disable-next-line HS-1163
            return a + b;
          }
          `),
      ]);
    });

  });

  describe('Tests for main scenarios', async () => {

    // 1️⃣ Spread inside an array literal
    describe('Spread inside an array literal', async () => {
      it('merges arrays using spread inside an array literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr1 = [1, 2, 3];
            const arr2 = [0, ...arr1, 4, 5];
            ht_return([
              ht_testResult(arr2, [0, 1, 2, 3, 4, 5])
            ]);
          }
        `),
        ]);
      });

      it('handles multiple spreads inside an array literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr1 = [1, 2];
            const arr2 = [3, 4];
            const combined = [...arr1, 99, ...arr2];
            ht_return([
              ht_testResult(combined, [1, 2, 99, 3, 4])
            ]);
          }
        `),
        ]);
      });
    });

    // 2️⃣ Spread inside a function call
    describe('Spread inside a function call', async () => {
      it('passes spread array as variadic args to a function', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const nums = [2, 3, 4];
            const sum = addNumbers(1, ...nums, 5);
            ht_return([
              ht_testResult(sum, 15)
            ]);
          }
          function addNumbers(...args: number[]) {
            return args.reduce((acc, val) => acc + val, 0);
          }
        `),
        ]);
      });
    });

    // 3️⃣ Spread where the argument is an array literal
    describe('Spread where the argument is an array literal', async () => {
      it('spreads an inline array literal inside another array', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const combined = [0, ...[1, 2, 3], 4];
            ht_return([
              ht_testResult(combined, [0, 1, 2, 3, 4])
            ]);
          }
        `),
        ]);
      });

      it('spreads an inline array literal inside a function call', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const sum = addNumbers(...[10, 20, 30]);
            ht_return([
              ht_testResult(sum, 60)
            ]);
          }
          function addNumbers(...args: number[]) {
            return args.reduce((acc, val) => acc + val, 0);
          }
        `),
        ]);
      });
    });

    // 4️⃣ Spread inside an object literal
    describe('Spread inside an object literal', async () => {
      it('merges properties using spread inside an object literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const obj = { a: 1, b: 2 };
            const combined = { c: 3, ...obj, d: 4 };
            ht_return([
              ht_testResult(combined, { c: 3, a: 1, b: 2, d: 4 })
            ]);
          }
        `),
        ]);
      });
    });

    // 5️⃣ All other cases - unsupported
    //cannot think of a way to test this
    describe.skip('All other cases - unsupported', async () => {
      it('diagnoses unsupported spread usage (e.g., spreading a primitive)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            // @ts-ignore
            const weirdSpread: number = [...123];
            ht_return([
              ht_testResult(weirdSpread, []) // Expected to no-op or error gracefully
            ]);
          }
        `),
        ], /UnsupportedSpreadOperator.*/);
      });
    });

  });

  describe(`spread one more more complex objects`, async () => {
    it(`spread one more more complex objects`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj1 = { x: 1, y: 2, z: {a: 1, b: 2} };
            const obj2 = { z: {a: 1} };
            const obj3 = { ...obj1, ...obj2 };
            ht_return([
              ht_testResult(obj1, { x: 1, y: 2, z: {a: 1, b: 2} } ),
              ht_testResult(obj2, { z: {a: 1} } ),
              ht_testResult(obj3, { x: 1, y: 2, z: {a: 1} }),
            ]);
          }
          `),
      ]);
    });
  });

});
