import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('destructurin tests', async () => {
  describe('general destructuring tests', async () => {
    it(`object destructuring test`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const person = { name: "Alice", age: 25, country: "Wonderland" };

            // Destructure the object
            const { name, age } = person;

            ht_return([
              ht_testResult(name, "Alice"),
              ht_testResult(age, 25)
            ]);
          }
          `),
      ]);
    });

    it(`object destructuring with default values`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const person:any = { name: "Alice", age: 25 };

            // Destructure the object with a default value
            // hs:disable-next-line HS-1163
            const { name, age, country = "Unknown" } = person;

            ht_return([
              ht_testResult(name, "Alice"),
              ht_testResult(age, 25),
              ht_testResult(country, "Unknown") // country gets default value
            ]);
          }
          `),
      ]);
    });

    it(`simple array destructuring`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [10, 20, 30];
            const [a, b, c] = arr;

            ht_return([
              ht_testResult(a, 10),
              ht_testResult(b, 20),
              ht_testResult(c, 30)
            ]);
          }
          `),
      ]);
    });

    it(`simple array destructuring with defaults`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [10, 20, 30];
            const [a, b = 40, c, d = 50] = arr;

            ht_return([
              ht_testResult(a, 10),
              ht_testResult(b, 20),
              ht_testResult(c, 30),
              ht_testResult(d, 50) // d gets default value
            ]);
          }
          `),
      ]);
    });

    it(`array destructuring with fewer elements`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [10, 20];
            const [a, b, c, d] = arr;

            ht_return([
              ht_testResult(a, 10),
              ht_testResult(b, 20),
              ht_testResult(c, null),
              ht_testResult(d, null)
            ]);
          }
          `),
      ]);
    });

    it(`array destructuring with rest element`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const [first, ...rest] = ["a", "b", "c"];

            ht_return([
              ht_testResult(first, "a"),
              ht_testResult(rest, ["b", "c"])
            ]);
          }
          `),
      ]);
    });

    it(`array destructuring with empty rest element`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const [first, ...rest] = ["a"];

            ht_return([
              ht_testResult(first, "a"),
              ht_testResult(rest, [])
            ]);
          }
          `),
      ]);
    });

    it('safely destructures non-array types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const [a, b, c] = "string";

            ht_return([
              ht_testResult(a, "s"),
              ht_testResult(b, "t"),
              ht_testResult(c, "r")
            ]);
          }
          `),
      ]);
    });

    it('safely destructures object types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const { a, b, c } = { a: "a", b: "b", c: "c" };

            ht_return([
              ht_testResult(a, "a"),
              ht_testResult(b, "b"),
              ht_testResult(c, "c")
            ]);
          }
          `),
      ]);
    });

    it(`object destructuring with missing properties`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj = { x: 10, y: 20 } as any;
            // hs:disable-next-line HS-1163
            const { x, y, z } = obj;

            ht_return([
              ht_testResult(x, 10),
              ht_testResult(y, 20),
              ht_testResult(z, null)
            ]);
          }
          `),
      ]);
    });

    it(`object destructuring with function return`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const { x, y} = getObject();

            ht_return([
              ht_testResult(x, 10),
              ht_testResult(y, 20),
            ]);
          }

          function getObject() {
            return { x: 10, y: 20 };
          }
          `),
      ]);
    });

    it(`destructures aa and allows for name aliasing`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const { x: a, y: b } = { x: 10, y: 20 };

            ht_return([
              ht_testResult(a, 10),
              ht_testResult(b, 20),
            ]);
          }
          `),
      ]);
    });

    it(`object destructuring with function return`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            // hs:disable-next-line HS-1163
            const { x, y, z} = getObject() as any;

            ht_return([
              ht_testResult(x, 10),
              ht_testResult(y, 20),
              ht_testResult(z, null) // z does not exist in the returned object
            ]);
          }

          function getObject() {
            return { x: 10, y: 20 };
          }
          `),
      ]);
    });

    it(`destructures non-aa object`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            // hs:disable-next-line HS-1163
            const { x, y, z} = "string" as any;

            ht_return([
              ht_testResult(x, undefined),
              ht_testResult(y, undefined),
              ht_testResult(z, undefined)
            ]);
          }
          `),
      ]);
    });

    it('supports this in static methods (same as ClassName.staticMember)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MyClass } from './MyClass';

          function _main() {
            ht_return([
              ht_testResult(MyClass.myMethod(), 'hello')
            ]);
          }
          `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            static myMethod() {
              return this.myMethod2();
            }
            static myMethod2() {
              return 'hello';
            }
          }`)
      ]);
    });

    it(`does not mutate base object when merging with Object.assign for $extends`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const base: Record<string, any> = {
              a: 1,
              b: 2,
            };

            const resolvedStyle: Record<string, any> = {
              $extends: "base",
              b: 20,
              c: 30
            };

            const seenStyles: Record<string, boolean> = {};
            seenStyles["base"] = true;

            const baseStyle = base;

            // This is what your merging logic roughly does
            // hs:disable-next-line HS-1163
            Object.assign(resolvedStyle, { ...(baseStyle as any), ...resolvedStyle });

            delete resolvedStyle.$extends;

              //  Mutate base *after* merge
              base.a = 999;
              base.newProp = "corrupt";

              resolvedStyle.newProp2 = "new value 2";


            ht_return([
              ht_testResult(base.b, 2, "base.b should remain unchanged"),
              ht_testResult(base.c, undefined, "base should not gain new props"),
              ht_testResult(resolvedStyle.a, 1, "resolvedStyle should inherit a"),
              ht_testResult(resolvedStyle.b, 20, "resolvedStyle overrides b"),
              ht_testResult(resolvedStyle.c, 30, "resolvedStyle keeps its own c"),
              ht_testResult(resolvedStyle.$extends, undefined, "$extends should be deleted from result"),
              ht_testResult(base.newProp, "corrupt", "base should not lose newProp"),
              ht_testResult(base.newProp2, undefined, "base should not gain newProp2"),

            ]);
          }
        `)
      ]);
    });


    it(`array destructuring with function return`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const [a, b, c, d] = getArray();

            ht_return([
              ht_testResult(a, 1),
              ht_testResult(b, 2),
              ht_testResult(c, 3),
              ht_testResult(d, null) // d is not available in the array
            ]);
          }

          function getArray() {
            return [1, 2, 3];
          }
          `),
      ]);
    });

  });
  describe('destructuring from function paramters', async () => {

    it('destructures unknown types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function test({ a, b }) {
            // hs:disable-next-line HS-1163
            return a + b;
          }
          function _main(){
            const result = test({ a: 1, b: 2 });

            ht_return([
              ht_testResult(result, 3)
            ]);
          }
          `),
      ]);
    });
    it('can destructure 2 variables from a single object parameter', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface MyData {
            a: number;
            b: number;
          }

          function test({ a, b }: MyData) {
            return a + b;
          }

          function _main(){

            const result = test({ a: 1, b: 2 });

            ht_return([
              ht_testResult(result, 3)
            ]);
          }
          `),
      ]);
    });

    it('can destructure more than 2 varaibles from a single object parameter', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface MyData {
            a: number;
            b: number;
            c: number;
          }

          function test({ a, b, c }: MyData) {
            return a + b + c;
          }

          function _main(){
            const result = test({ a: 1, b: 2, c: 3 });

            ht_return([
              ht_testResult(result, 6)
            ]);
          }
          `),
      ]);
    });

    it('can destructure 2 variables from a single object parameter with default values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface MyData {
            a: number;
            b: number;
          }

          function test({ a, b = 2 }: MyData) {
            return a + b;
          }

          function _main(){
            // @ts-expect-error
            const result = test({ a: 1 });

            ht_return([
              ht_testResult(result, 3)
            ]);
          }
          `),
      ]);
    });

    it('can manage array destructuring from a single object parameter', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function test([a, b, c ]) {
            // hs:disable-next-line HS-1163
            return a + b + c;
          }

          function _main(){
            const result = test(['1', '2', '3']);

            ht_return([
              ht_testResult(result, '123')
            ]);
          }
          `),
      ]);
    });

    it('destructures params on a class method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';



        function _main(){
        const myClass = new MyClass();
        const obj = {x: 'x', y: 'y', z: 'z'};
          const result = myClass.test(['1', '2', '3'], obj);

          ht_return([
            ht_testResult(result, 'xyz123')
          ]);
        }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
          test([a, b, c ], { x, y, z }) {
            // hs:disable-next-line HS-1163
            return x + y + z + a + b + c;
            }
          }
        `)
      ]);
    });
    //END FUNCTION PARAMETER DESTRUCTURING
  })
});
