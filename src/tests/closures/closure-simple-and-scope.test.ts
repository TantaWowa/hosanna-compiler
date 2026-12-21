import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs, transpileAndRunBrsWithoutVerifying } from '../../test-utils/test-utils';

describe('Function and closure tests', async () => {
  describe('Very simple cases', async () => {

    it(`simple hsFunction`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = function(v: number){
            return v * 2 + sum(1,2) + cap
          };

          ht_return([
            ht_testResult(myFunc(1), 7),
            ht_testResult(myFunc(2), 9),
            ht_testResult(myFunc(3), 11),
            ht_testResult(myFunc(4), 13),
            ht_testResult(myFunc(5), 15),
          ]);
        }
        function sum(a: number, b: number){
          return a+b
        }
        function add2(v){
          // hs:disable-next-line HS-1163
          return v+2
        }
        `),
      ]);
    });
    it(`passing a function as param`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = function(v: number){ return v * 2 + sum(1,2) + cap };
          const value = doPlus2(myFunc, 5);

          ht_return([
            ht_testResult(doPlus2(myFunc, 5), 15),
            ht_testResult(value, 15)
          ]);
        }
        function sum(a: number, b: number){
          return a+b
        }

        function doPlus2(func: Function, v: number){
          return func(v);
        }
        `),
      ]);
    });

    it(`capturing regular param `, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const v = sum(1,2)();

          ht_return([
            ht_testResult(v, 5)
          ]);
        }
        function sum(a: number, b: number){
          const cap = 2;
          return () => a+b+cap;
        }
        `),
      ]);
    });
    it(`can modify a captured value `, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let scope = {cap:2};
          const updater = () => {
            scope.cap += 10;
          }

          updater();

          ht_return([
            ht_testResult(scope.cap, 12),
          ]);
        }
        `),
      ]);
    });
    it(`does not use scope lookup for a block-scoped declared var`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const greeting = 'hi';
          const isGreeting = true;
          const getGreeting = () => {
          if (isGreeting) {
             const greeting = 'hello';
            return greeting;
           } else {
            return 'bye';
          }
          }

          ht_return([
            ht_testResult(getGreeting(), 'hello'),
          ]);
        }
        `),
      ]);
    });
    //need to detect this
    it.skip('Closure cannot call itself that captures and calls itself', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){

            let cap = 2;
            let called = false;

            const updater = () => {
              cap += 10;

              if (!called) {
                called = true;  // ✅ only call itself ONCE
                return updater();
              }

              return cap;
            }

            const result = updater();  // will call itself once

            ht_return([
              ht_testResult(result, 22),  // 2 + 10 + 10
            ]);

          }
        `),
      ]);
    })
    it('Closure updates a captured local variable through its live binding cell', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){

            let cap = 2;

            const updater = () => {
              cap += 10;
              return cap;
            }

            const first = updater();
            const second = updater();

            ht_return([
              ht_testResult(first, 12),
              ht_testResult(second, 22),
              ht_testResult(cap, 22),
            ]);

          }
        `),
      ]);
    })

    it(`passing an array of functions as param`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = function(v: number){ return v * 2 + sum(1,2) + cap };
          ht_return([
            ht_testResult(doPlus2(myFunc, 5), 15)
          ]);
        }
        function doSums(funcs: Function[], v: number){
            for (let i = 0; i < funcs.length; i++){
              v = funcs[i](v);
          }
        }
        function sum(a: number, b: number){
          return a+b
        }

        function doPlus2(func: Function, v: number){
          return func(v);
        }
        `),
      ]);
    });

    it(`passing an array of functions as param, with Array syntax`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = function(v: number){ return v * 2 + sum(1,2) + cap };
          ht_return([
            ht_testResult(doPlus2(myFunc, 5), 15)
          ]);
        }
        function doSums(funcs: Array<Function>, v: number){
            for (let i = 0; i < funcs.length; i++){
              v = funcs[i](v);
          }
        }
        function sum(a: number, b: number){
          return a+b
        }

        function doPlus2(func: Function, v: number){
          return func(v);
        }
        `),
      ]);
    });

    it(`passing an array of functions as param, with Array and arrow func syntax`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = function(v: number){ return v * 2 + sum(1,2) + cap };
          ht_return([
            ht_testResult(doPlus2(myFunc, 5), 15)
          ]);
        }
        function doSums(funcs: Array<(number, number2) => number>, v: number){
            for (let i = 0; i < funcs.length; i++){
              v = funcs[i](v, 2);
          }
        }
        function sum(a: number, b: number){
          return a+b
        }

        function doPlus2(func: Function, v: number){
          return func(v);
        }
        `),
      ]);
    });

    it('enforces truthy return type when using arrow function syntax', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const items = ['some', undefined, 'values', null, 'here'];

          const filteredItems = items.filter((value): boolean => !!value);
          ht_return([
            ht_testResult(filteredItems.length, 3, "should filter out falsy values")
          ]);
        }
        `),
      ]);
    });

    it(`passing an array of functions as param, with Array and arrow func syntax and nested closure`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = function(v: number){ return v * 2 + sum(1,2) + cap };
          ht_return([
            ht_testResult(doPlus2(myFunc, 5), 15)
          ]);
        }
        function doSums(funcs: Array<(number, number2) => number>, v: number){
            return { promise: () => {
            for (let i = 0; i < funcs.length; i++){
              let a = funcs[i](v, 2);
            }
            }
          };
        }
        function sum(a: number, b: number){
          return a+b
        }

        function doPlus2(func: Function, v: number){
          return func(v);
        }
        `),
      ]);
    });

    it('correctly rewrites event.index inside dictionary access like this.someDict[event.index]', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

            function _main() {
              const someDict: Record<string, { value: string }> ={
                a: { value: "Alpha" },
                b: { value: "Beta" }
              }
              const keyMap: string[] = ["a", "b"]

            const handler = (event: { index: number }) => {
                const values = ['a', 'b', 'c', 'd'];
                const myValue = values[event.index];

                return someDict[keyMap[event.index]].value;
              }

              const value = handler({ index: 1 });

              ht_return([
                ht_testResult(value, "Beta", "should correctly rewrite event.index inside dictionary access"),
              ]);
            }
          `),
      ]);
    });

    //NOT YET SUPPORTED
    it.skip(`local reference to a function outside of a module should result in an error`, async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const cap = 2;
          const myFunc = sum;
          ht_return([
            ht_testResult(myFunc(10,5), 15)
          ]);
        }
        function sum(a: number, b: number){
          return a+b
        }

        function doPlus2(func: Function, v: number){
          return func(v);
        }
        `),
      ], /UNSUPPORTED JS FEATURE.*FunctionReferenceOutsideModule.*/);
    });

    it(`nested hsFunction example`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main() {
          const outerVar = 10;

          const outerFunc = function(a) {
            const innerVar = 20;

            const innerFunc = function(b) {
              // hs:disable-next-line HS-1163
              return a + b + outerVar + innerVar;
            }
            return innerFunc(5);
          }

          ht_return([
            ht_testResult(outerFunc(3), 38, "outerFunc(3) should return 38"),
            ht_testResult(outerFunc(1), 36, "outerFunc(1) should return 36"),
            ht_testResult(outerFunc(5), 40, "outerFunc(5) should return 40"),
            ht_testResult(outerFunc(0), 35, "outerFunc(0) should return 35"),
            ht_testResult(outerFunc(-3), 32, "outerFunc(-3) should return 32")
          ]);
        }
        `),
      ]);
    });

    it(`global level function call, in no-module code`, async () => {
      await transpileAndRunBrsWithoutVerifying([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const arr = [1,2,3];
          const out = sum(3,4);
          // hs:disable-next-line HS-1163
          const arr2 = arr.map(function(v){ return v * 2 + sum(1,2)});
          ht_return([{}])
        }
        function sum(a, b){
        // hs:disable-next-line HS-1163
        return a+b
        }
        `),
      ]);
    });

    it(`using module function use in closure`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { sum } from './module';
        // hs:no-module
        function _main(){
          const arr = [1,2,3];
          const out = sum(3,4);
          // const res = arr.map(function(v){ return v * 2 + sum(1,2)});
          ht_return([
            // ht_testResult(res, [5, 7, 9]),
            ht_testResult(out, 7)
         ]);
        }
        `),
        new HsTestFile('source/module.ts', `
        export function sum(a, b){
          // hs:disable-next-line HS-1163
          return a+b;
        }
      `),

      ]);
    });

    it('Transpiles and runs arrow functions', async () => {
      // transpileAndRunBrs([
      await transpileAndRunBrsWithoutVerifying([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const arr = [1, 2, 3, 4, 5];
          const cap = 2;
          const msg = "hello " + 20;
          const f = (v: number) => {
          return "hello " + v
          };
          const f2 = (v: string) => "hello " + cap;
          // const arr2 = arr.map((v) => v * 2);
          // const arr3 = arr.map(function(v){ return v * cap; });
          ht_return([ht_testResult(sum(1, 2), 3)]);
          ht_return([ht_testResult(f(5), "hello 5")]);
        }
        function sum(v1, v2) {
          // hs:disable-next-line HS-1163
          return v1+v2;
        }
      `),

      ]);
    });

    it('does not collide with dotted named params, scope catpured and function name params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const arr = [1, 2, 3, 4, 5];
          const cap = 2;
          const msg = "hello " + 20;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.v = 'v1';
          const v = 'v2';
          const f = (v: number) => {
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info(this.v);
            return "hello " + v
          };
          const f2 = (v: string) => "hello " + cap;
          // const arr2 = arr.map((v) => v * 2);
          // const arr3 = arr.map(function(v){ return v * cap; });
          ht_return([ht_testResult(sum(1, 2), 3)]);
          ht_return([ht_testResult(f(5), "hello 5")]);
        }
        function sum(v1, v2) {
          // hs:disable-next-line HS-1163
          return v1+v2;
        }
      `),

      ]);
    });

    it('does not collect a global function name as variable state, e.g. Math.max', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const arr = [1, 2, 3, 4, 5];

          const f = (v: number, v2: number) => {
            return v + Math.max(v, v2)
          };

          ht_return([
            ht_testResult(f(1, 2), 3)
          ]);
        }
        function sum(v1, v2) {
          // hs:disable-next-line HS-1163
          return v1+v2;
        }
      `),

      ]);
    });
  });
  describe('complex scope cases', async () => {

    describe('scope shadowing', async () => {
      it('cross scope references', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main(){
            let a = 1;
            const outter = () => {
                let b = 2;
                return () => a + b;
            };
            ht_return([ht_testResult(outter()(), 3)]);
          }
        `),
        ]);
      });

      it('cross scope references with arg', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main(){
            let a = 1;
            const outter = (b) => {
                // hs:disable-next-line HS-1163
                return () => a + b;
            };
            ht_return([
              ht_testResult(outter(2)(), 3),
              ht_testResult(outter(3)(), 4)
              ]);

          }
        `),
        ]);
      });
    });

    describe('nested closures', async () => {

      it('nested closures', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main(){
          let a = 1;
          const outter = () => {
              let b = 2;
              return () => {
                let c = 3;
                return a + b + c;
            };
          };
          ht_return([ht_testResult(outter()(), 6)]);
        }
      `),
        ]);
      });
    });

    describe('imported functions in a closure', async () => {

      it('imported functions in a closure', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          import { sum } from './module';
          function _main(){
            let a = 1;
            const outter = () => {
                let b = 2;
                return () => {
                  let c = 3;
                  // hs:disable-next-line HS-1163
                  return sum(a, b) + c;
                };
            };
            ht_return([ht_testResult(outter()(), 6)]);
          }
        `),
          new HsTestFile('source/module.ts',
            `export function sum(a, b){
            // hs:disable-next-line HS-1163
            return a+b
            }
          `),
        ]);
      });
    });

    describe('shadowing', async () => {

      it('shadowing', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main(){
              let a = 1;
              const outter = () => {
                  let a = 2;
                  return () => a;
              };
              ht_return([ht_testResult(outter()(), 2)]);
            }
          `),
        ]);
      });
    });


    describe('closure capturing class with getter/setter', async () => {
      it('captures a class instance with a getter and setter', async () => {
        await transpileAndRunBrs([
          // The main file where the closure is created
          new HsTestFile('source/main.ts',
            `// hs:no-module
              import { MyClass } from './myClass';

              function _main() {
                const instance = new MyClass();

                // Create a closure capturing the class instance
                const adder = () => {
                  instance.value += 10; // Uses the setter
                  return instance.value; // Uses the getter
                };

                ht_return([
                  ht_testResult(adder(), 20), // Initial value is 10, adds 10, returns 20
                  ht_testResult(adder(), 30)  // Adds 10 again, returns 30
                ]);
              }
            `),
          // The class definition file
          new HsTestFile('source/myClass.ts',
            `export class MyClass {
                private _value: number = 10;

                get value() {
                  return this._value;
                }

                set value(newValue: number) {
                  this._value = newValue;
                }
              }
            `),
        ]);
      });
    });


  });
});
