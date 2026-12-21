import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('variadic args tests', async () => {

  describe('general variadic args tests', async () => {

    it('simple: variadic args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const result = sum(1, 2, 3, 4, 5);
            ht_return([
              ht_testResult(result, 15)
            ]);
          }
          function sum(...args: number[]) {
            return args.reduce((acc, x) => acc + x, 0);
          }
        `),
      ]);
    });
    it('simple: mixed regular and variadic args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const result = sum('things', 1, 2, 3, 4, 5);
            ht_return([
              ht_testResult(result, 15)
            ]);
          }
          function sum(word: string, ...args: number[]) {
            console.info('word', word);
            return args.reduce((acc, x) => acc + x, 0);
          }
        `),
      ]);
    });

    it('simple: variadic args with simple spread', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const result = sum(1, 2, ...[3, 4], 5);
            ht_return([
              ht_testResult(result, 15)
            ]);
          }
          function sum(...args: number[]) {
            return args.reduce((acc, x) => acc + x, 0);
          }
        `),
      ]);
    });
    it(`only has variadic args`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const res1 = sayHello(1, 2, ...[3, 4], 5, ...[6], 7, 8)
          const res2 = sayHello(1, 2, 3, 4, 5)
          const res3 = sayHello(...[1, 2, 3, 4, 5])
          const res4 = sayHello(...[1, 2, 3, 4, 5], [6, ...[7, 8, 9]], 10, ...[11], 12, [13, 14])
          ht_return([
            ht_testResult(res1, 15),
            ht_testResult(res2, 15),
            ht_testResult(res3, 15),
            ht_testResult(res4, 15),
          ]);
        }
        function sayHello(...args) {
        console.info("args", JSON.stringify(args))
            // hs:disable-next-line HS-1163
            return args[0] + args[1] + args[2] + args[3] + args[4];
          };
        `),
      ]);
    });

    it(`function with regular param and and variadic`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {

            const result1 = joinStrings("Hello", "World");
            const result2 = joinStrings("One", "Two", "Three");
            const result3 = joinStrings("Start");

            ht_return([
              ht_testResult(result1, "Hello, World", "Single variadic argument"),
              ht_testResult(result2, "One, Two, Three", "Multiple variadic arguments"),
              ht_testResult(result3, "Start", "No variadic arguments")
            ]);
          }

          function joinStrings(base: string, ...strings: string[]) {
          console.info('>>>>>>>>!>!>!>!>! GOT STRINGS', strings);
          console.info('GOT STRINGS length ', strings.length);
          console.info('GOT STRINGS base ', base);
          return strings.length > 0 ? base + ", " + strings.join(", ") : base;
        }
          `),
      ]);

    });
    it(`does not wrap a call with hs_spread_array, if the last arg is an array`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = ["1", "2","3"];
            const b = ["items", ...a];
            const result1 = joinStrings("Hello", ...["a", "b", "c"]);
            const result2 = joinStrings("Hello", ...b);

            ht_return([
              ht_testResult(result1, "Hello, a, b, c", "spread variadic param"),
              ht_testResult(result2, "Hello, items, 1, 2, 3", "spread variadic param"),
            ]);
          }

          function joinStrings(base: string, ...strings: string[]) {
          return base + ", " + strings.join(", ");
           }

          `),
      ]);
    });

    //
    //
    //
    //
    //
    //FIXME
    // VARIADIC ARGS NOT WORKING ON CLASS METHOD
    it('supports varaidic args on a class ClassMethod', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/test.ts', `
          export class Test {
            public result: string;
            constructor() {
              this.result = this.joinStrings("Hello", "World");
              }

              joinStrings(base: string, ...strings: string[]) {
                console.info('base ', base);
                console.info('strings ', strings);
                const a = strings.length > 0 ? base + ", " + strings.join(", ") : base;
                console.info('>>>>a ', a);
                return strings.length > 0 ? base + ", " + strings.join(", ") : base;
                }
              }
              `),

        new HsTestFile('source/main.ts', `
          import { Test } from './test';
          // hs:no-module
          function _main() {
            const test = new Test();
            ht_return([
              ht_testResult(test.result, "Hello, World")
            ]);
          }
          `),
      ]);
    });
  });
  describe('Tests for main scenarios', async () => {

    // 1️⃣ Closure Calls
    describe('Closure Calls', async () => {
      it('calls a regular closure', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const closure = (function(a: number, b: number, c: number) {
              return \`\${a}-\${b}-\${c}\`;
            });
            const result = closure(1, 2, 3);
            ht_return([
              ht_testResult(result, "1-2-3")
            ]);
          }
        `),
        ]);
      });
      it('calls a closure with bundled arguments', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const closure = (function(...args) {
              return args.join("-");
            });
            const result = closure(1, 2, 3);
            ht_return([
              ht_testResult(result, "1-2-3")
            ]);
          }
        `),
        ]);
      });

      it('calls a closure with no arguments (regression check)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const closure = (function() {
              return 0;
            });
            const result = closure();
            ht_return([
              ht_testResult(result, 0)
            ]);
          }
        `),
        ]);
      });

      it('calls a closure with regular args (no spread - regression check)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const closure = (function(a, b) {
              // hs:disable-next-line HS-1163
              return a + b;
            });
            const result = closure(10, 5);
            ht_return([
              ht_testResult(result, 15)
            ]);
          }
        `),
        ]);
      });
    });

    // 2️⃣ Native Variadic + Spread Case
    describe('Native Variadic + Spread Case', async () => {
      it('pushes using spread array (transpiler invokes native helper internally)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [1, 2, 3];
            arr.push(...[4, 5, 6]);
            ht_return([
              ht_testResult(arr, [1, 2, 3, 4, 5, 6])
            ]);
          }
        `),
        ]);
      });

      it('push a single item (no spread - regression check)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [1, 2, 3];
            arr.push(4);
            ht_return([
              ht_testResult(arr, [1, 2, 3, 4])
            ]);
          }
        `),
        ]);
      });

      it('pushes an array as a single item (no spread)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [1, 2];
            arr.push([3, 4] as any);  // Should push the array itself, not its elements
            ht_return([
              ht_testResult(arr, [1, 2, [3, 4]])
            ]);
          }
        `),
        ]);
      });
    });

    // 3️⃣ General Variadic Call with Extra Args
    describe('General Variadic Call with Extra Args', async () => {
      it('calls a variadic function with mixed fixed and spread args', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = concatStrings("Base", "X", ...["Y", "Z"]);
            ht_return([
              ht_testResult(result, "Base-X-Y-Z")
            ]);
          }
          function concatStrings(base: string, ...rest: string[]) {
            return [base, ...rest].join("-");
          }
        `),
        ]);
      });

      it('calls a variadic function with only spread args', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = concatStrings(...["A", "B", "C"]);
            ht_return([
              ht_testResult(result, "A-B-C")
            ]);
          }
          function concatStrings(...args: string[]) {
            return args.join("-");
          }
        `),
        ]);
      });

      it('calls a variadic function with no spread (regression check)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = concatStrings("One", "Two", "Three");
            ht_return([
              ht_testResult(result, "One-Two-Three")
            ]);
          }
          function concatStrings(...args: string[]) {
            return args.join("-");
          }
        `),
        ]);
      });
    });

    // 4️⃣ Variadic Call with Only Regular Args
    describe('Variadic Call with Only Regular Args', async () => {
      it('calls a variadic function with no params', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = sum(10, 20);
            ht_return([
              ht_testResult(result, 30)
            ]);
          }
          function sum(a: number, b: number, ...rest: number[]) {
            return a + b;
          }
        `),
        ]);
      });
      it('calls a variadic function with 2 regular args', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = sum(10, 20);
            ht_return([
              ht_testResult(result, 30)
            ]);
          }
          function sum(a: number, b: number, ...rest: number[]) {
            return a + b + (rest.length > 0 ? rest.reduce((acc, x) => acc + x, 0) : 0);
          }
        `),
        ]);
      });
      it('calls a variadic function with no params at all', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = sum();
            ht_return([
              ht_testResult(result, 30)
            ]);
          }
          function sum(...rest: number[]) {
            return 30;
          }
        `),
        ]);
      });

      it('calls a variadic function with no variadic args (empty tail - regression check)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = sum(5, 5);
            ht_return([
              ht_testResult(result, 10)
            ]);
          }
          function sum(a: number, b: number, ...rest: number[]) {
            return a + b + (rest.length > 0 ? rest.reduce((acc, x) => acc + x, 0) : 0);
          }
        `),
        ]);
      });

      it('calls a variadic function with many regular args', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = sum(1, 2, 3, 4, 5);
            ht_return([
              ht_testResult(result, 15)
            ]);
          }
          function sum(...args: number[]) {
            return args.reduce((acc, x) => acc + x, 0);
          }
        `),
        ]);
      });
    });

    // 5️⃣ Default Function Call
    describe('Default Function Call', async () => {
      it('calls a regular non-variadic function (simple)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = multiply(3, 4);
            ht_return([
              ht_testResult(result, 12)
            ]);
          }
          function multiply(a: number, b: number) {
            return a * b;
          }
        `),
        ]);
      });

      it('calls a function with no arguments (sanity check)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = sayHi();
            ht_return([
              ht_testResult(result, "Hi!")
            ]);
          }
          function sayHi() {
            return "Hi!";
          }
        `),
        ]);
      });

      it('calls a regular function with strings', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const result = greet("Alice");
            ht_return([
              ht_testResult(result, "Hello, Alice!")
            ]);
          }
          function greet(name: string) {
            return "Hello, " + name + "!";
          }
        `),
        ]);
      });
    });

  });

});
