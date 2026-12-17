import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('wrapping module methods in closures', async () => {
  //As func argument
  it('handles passing a module function and no binding, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `
        let value = 5;

        export function _add(v: number, second?: number): number {
          return v + 10 + value;
        }

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            const myFunc = _add;
            this.setOnAdd(myFunc);
          }

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
          function _main() {
            const instance = new MyClass();
            instance.configure();
            ht_return([
              ht_testResult(instance.add(10), 25)
            ]);
          }
          `),
    ]);
  });
  it('handles passing a module function and no binding, when assigned from outside', async () => {
    //note - this case will automatically assign to the target class
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `import { _add } from './Utils';

        let value = 1;
        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            this.setOnAdd(_add);
          }

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }
      }`),
      new HsTestFile('source/Utils.ts',
        `
          let value = 5;
          export function _add(v: number, second?: number): number {
            return v + 10 + value;
          }
      `),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
          import { _add } from './Utils';
      function _main() {
          hs_native_roku(\`m.value = 1\`);
          const result = _add(10);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.setOnAdd(_add);

          ht_return([ht_testResult(instance.add(10), 25)]);
        }
          `),
    ]);
  });

  //END Wrapping function pointers in closures
});


/**
 * With the following tests, be sure to check that
 * __hs_scopes is not passed in when in non-nested closures
 */
describe('nested closures', async () => {
  it('handles nested closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => (v2: number) => v + v2;
            const g = f(10);
            ht_return([ht_testResult(g(5), 15)]);
          }
        `),
    ]);
  });

  it('handles nested closures with no return value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => (v2: number) => console.info(v + v2);
            const g = f(10);
            g(5);
            ht_return([]);
          }
        `),
    ]);
  });

  it('does not pass in scope to closure, if it is defined in a top level function: main', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => (v2: number) => v + v2;
            const g = f(10);
            ht_return([ht_testResult(g(5), 15)]);
          }
        `),
    ]);
  });

  it('does not pass in scope to closure, if it is defined in a top level function, which is in a module', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { f } from './module';
        function _main() {
          const res = f(5);
          const result = res(10);
          const pointerToF  = f;
          const fFunc = pointerToF(5);
          const result2 = fFunc(10);

          ht_return([
            ht_testResult(result, 15, 'res(10)'),
            ht_testResult(res(10), 15, 'res(10 as arg)'),
            ht_testResult(result2, 15, 'fFunc(10)'),
            ht_testResult(fFunc(5), 10, 'fFunc(5)'),
          ]);
        }
        `),
      new HsTestFile('source/module.ts',
        `
        export function f(v: number): (v2: number) => number {
          return (v2: number) => v + v2;
        }
          `),
    ]);
  });
  it('can do a direct call on a module function', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { f } from './module';
        function _main() {
          const result = f(5)(10);


          ht_return([
            ht_testResult(result, 15, 'f(5)(10)'),
          ]);
        }
        `),
      new HsTestFile('source/module.ts',
        `
        export function f(v: number): (v2: number) => number {
          return (v2: number) => v + v2;
        }
          `),
    ]);
  });

  it('does not pass in scope to a closure method which is define in a class method', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            this.add = this._add;
          }

          private _add = (v: number) => {
            console.info('v is ', v);
            console.info('this.value is ', this.value);
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);
  });

  //END Nested closures
});

describe('Complex scenarios', async () => {
  it('Ensures event handlers in objects as closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `import { MyComponent } from './component';
        // hs:no-module
        function _main() {
          const component = new MyComponent();
          component.eventHandlers['onBlur']();
          ht_return([
            ht_testResult(component.eventHandlers['onBlur'](), "Blur event triggered")
          ]);
        }
        `
      ),
      new HsTestFile('source/component.ts',
        `export class MyComponent {
          eventHandlers: Record<string, Function> = {};

          constructor() {
            this.eventHandlers['onBlur'] = this.handleBlur;
          }

          handleBlur() {
            return "Blur event triggered";
          }
        }
        `
      ),
    ]);
  });

  it('Ensures event handlers in arrays as closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `import { MyComponent } from './component';
        // hs:no-module
        function _main() {
          const component = new MyComponent();
          component.eventHandlers[0]();
          ht_return([
            ht_testResult(component.eventHandlers[0](), "Blur event triggered")
          ]);
        }
        `
      ),
      new HsTestFile('source/component.ts',
        `export class MyComponent {
          eventHandlers: Function[] = [];

          constructor() {
            this.eventHandlers.push(this.handleBlur);
          }

          handleBlur() {
            return "Blur event triggered";
          }
        }
        `
      ),
    ]);
  });

  it('ensures callbacks inside then() are not incorrectly marked as captured closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        import { MyPromise } from './MyPromise';

        function _main() {
          const promise = new MyPromise("Initial");

          const fulfilledCallback = (value) => {
            console.info("Fulfilled with:", value);
            return "Final Value";
          };

          const rejectedCallback = (error) => {
            console.info("Rejected with:", error);
          };

          promise.then(fulfilledCallback, rejectedCallback);

          ht_return([
            ht_testResult(true, true, "Callbacks in then() are handled correctly"),
          ]);
        }
        `
      ),
      new HsTestFile(
        'source/MyPromise.ts',
        `
        export class MyPromise<T> {
          private value: T;

          constructor(value: T) {
            this.value = value;
          }

          then(
            onFulfilled?: (value: T) => any,
            onRejected?: (reason: any) => any
          ) {
            const handleFulfilled = (value: T) => {
              console.info("Handling fulfilled:", value);
              if (onFulfilled) {
                return onFulfilled(value);
              }
            };

            const handleRejected = (error: any) => {
              console.info("Handling rejected:", error);
              if (onRejected) {
                return onRejected(error);
              }
            };

            handleFulfilled(this.value);
            handleRejected("Error message");
          }
        }
        `
      ),
    ]);
  });

  it('ensures function declarations inside then() are not incorrectly marked as captured closure 2', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        import { MyPromise } from './MyPromise';

        function _main() {
          const promise = new MyPromise();
          const fulfilledCallback = (value) => {
            console.info("Fulfilled with:", value);
            return value; // ✅ Ensure it returns the captured value
          };

          const result = promise.then(fulfilledCallback); // ✅ Ensure then() returns a value

          ht_return([
            ht_testResult(result, "Message", "Result should be 'Message'"),
          ]);
        }
        `
      ),
      new HsTestFile(
        'source/MyPromise.ts',
        `
        export class MyPromise<T> {
          then(
            onFulfilled?: (value: T) => any,
          ) {
            let result;
            const shouldNotCapture = (value: T) => {
              return value;
            };

            if (true){
              if (true) {
                // @ts-expect-error
                result = shouldNotCapture("Message"); // ✅ Return the result!
                return result;
              }
            }
              return result
          };
        }
        `
      ),
    ]);
  });
  //END Complex scenarios
});
