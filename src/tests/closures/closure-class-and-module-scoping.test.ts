import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Function and closure tests', async () => {
  describe('class scoping', async () => {
    it('captures class fields from another class instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            // Create a closure capturing the class instance
            const adder = () => {
              instance.addValue();
              return instance.value;
            };

            ht_return([
              ht_testResult(adder(), 20), // Initial value is 10, adds 10, returns 20
              ht_testResult(adder(), 30)  // Adds 10 again, returns 30
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;

            addValue() {
              this.value += 10;
            }
          }
        `),

      ]);
    });

    it('can create closure in both constructor and method (the scope will be created)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            ht_return([
              ht_testResult(instance.add(), 30), // Initial value is 10, adds 10, returns 20
              ht_testResult(instance.add(), 40)  // Adds 10 again, returns 30
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;

            constructor() {
              const adder = () => {
                console.info('AAAAA', this.value);
                this.value += 10;
                console.info('AAAAA 2', this.value);
              };
              adder();
            }

            add() {
              const adder = () => {
                console.info('BBBBB', this.value);
                this.value += 10;
                console.info('BBBBB 2', this.value);
              };
              adder();
              console.info('CCCCC', this.value);
              return this.value;
            }
          }
        `),
      ]);
    });
    it('can declare closure as class field and call it (creates scope))', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            ht_return([
              ht_testResult(instance.value, 20),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            private adder = () => {
                console.info('BBBBB', this.value);
                this.value += 10;
                console.info('BBBBB 2', this.value);
              };

            constructor() {
              this.adder();
            }
          }
        `),
      ]);
    });
    it('can set closure field in constructor (creates scope))', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            ht_return([
              ht_testResult(instance.value, 22),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            private adder: () => void;

            constructor() {
            let cap = 2;
            this.adder = () => {
                console.info('BBBBB', this.value);
                this.value += 10 + cap;
                console.info('BBBBB 2', this.value);
              };
              this.adder();
            }
          }
        `),
      ]);
    });
    it('can declare closure field when there is no constructor (creates scope))', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            ht_return([
              ht_testResult(instance.value, 10),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            private adder =  () => {};
          }
        `),
      ]);
    });

    it('captures class method from another class instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            // Create a closure capturing the class instance
            const adder = () => {
              instance.addValue();
              return instance.value;
            };

            ht_return([
              ht_testResult(adder(), 20),
              ht_testResult(adder(), 30)
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;

            addValue() {
              this.value += 10;
            }
          }
        `),

      ]);
    });

    it('captures class field from this class instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            ht_return([
              ht_testResult(instance.add(), 20), // Initial value is 10, adds 10, returns 20
              ht_testResult(instance.add(), 30)  // Adds 10 again, returns 30
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;

            add(){
              const adder = () => {
                this.value += 10;
              }
              adder();
              return this.value;
            }
          }
        `),
      ]);
    });

    it('captures class fields in closure with this', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MyClass } from './MyClass';

          function _main() {
            const instance = new MyClass();
            instance.configure();
            ht_return([
              ht_testResult(instance.value, 20, "Value after configure"),
              ht_testResult(instance.isUpdated, true, "isUpdated set")
            ]);
          }
          `),
        new HsTestFile('source/MyClass.ts',
          `
          export class NavController {
            getText() {
              console.info('text');
              return 'text';
            }
          }
          export class MyClass {
            value: number = 10;
            isUpdated: boolean = false;

            configure() {
              const isOtherScope = true;
              const navController2 = new NavController();
              if (isOtherScope) {
                const navController = new NavController();
                const updater = () => {
                  this.value += 10;
                  this.isUpdated = true;
                  navController.getText();
                  navController2.getText();
                  };
                  updater();
                }
              }
          }
          `),
      ]);
    });
    it('stores closure as class method capturing closure as a func pointer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            ht_return([
              ht_testResult(instance.add(), 20), // Initial value is 10, adds 10, returns 20
              ht_testResult(instance.add(), 30)  // Adds 10 again, returns 30
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: Function;

            add(){
              this.adder = () => {
                // console.info('BBBBB', this.value);
                this.value += 10;
                // console.info('BBBBB 2', this.value);
              }
              // console.info('CCCCC', this.value);
              this.adder();
              // console.info('DDDDD', this.value);


              return this.value;
            }
          }
        `),
      ]);
    });
    it('invokes Function pointer on class instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.setAdder();
            ht_return([
              ht_testResult(instance.adder(), 20), // Initial value is 10, adds 10, returns 20
              ht_testResult(instance.adder(), 30)  // Adds 10 again, returns 30
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: Function;
            setAdder() {
              this.adder = () => {
                this.value += 10;
                return this.value;
              }
            }
          }
        `),
      ]);
    });

    it('invokes Function pointer on class instance, with params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.setAdder();
            ht_return([
              ht_testResult(instance.adder(2), 22), // Initial value is 10, adds 10, returns 22
              ht_testResult(instance.adder(5), 37)  // Adds 10 again, returns 37
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: Function;
            setAdder() {
              this.adder = (v: number) => {
                this.value += 10 + v;
                return this.value;
              }
            }
          }
        `),
      ]);
    });

    it('invokes Function pointer as identifier, with params, and checks conditional usage', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            console.info('....... 1');
            const instance = new MyClass();

            console.info('....... 2');
            instance.setAdder();
                      console.info('....... 3');


            // Assign the function pointer to an identifier
            const adderFunc = instance.adder;
            console.info('....... 4');
            // console.info('adderFunc', adderFunc);

            // Test 1: Invoke the function pointer via identifier
            const result1 = adderFunc(2); // Initial value is 10, adds 10 + 2, returns 22
            console.info('....... 5');
            const result2 = adderFunc(5); // Adds 10 + 5, returns 37
            console.info('....... 6');

            // Test 2: Use identifier in a conditional (truthiness test)
            let hasAdder = false;
            console.info('....... 7');
            if (adderFunc) { // Should not transpile as a closure call, just test existence
              hasAdder = true;
            }

            // Test 3: Logical operator with identifier
            console.info('....... 8');
            const stillHasAdder = adderFunc && true; // Should handle logical context

            console.info('....... 9');
            ht_return([
              ht_testResult(result1, 22),
              ht_testResult(result2, 37),
              ht_testResult(hasAdder, true),      // Expect true since adderFunc is defined
              ht_testResult(stillHasAdder, true)  // Expect true since adderFunc is truthy
            ]);
          }
          `),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
            value: number = 10;
            adder: Function;
            setAdder() {
              this.adder = (v: number) => {
                this.value += 10 + v;
                return this.value;
              }
            }
          }
          `),
      ]);
    });

    it('invokes Function pointer on class instance, with params, and checks conditional usage', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.setAdder();

            // Test 1: Invoke the function pointer
            const result1 = instance.adder(2); // Initial value is 10, adds 10 + 2, returns 22
            const result2 = instance.adder(5); // Adds 10 + 5, returns 37

            // Test 2: Use function pointer in a conditional (truthiness test)
            let hasAdder = false;
            if (instance.adder) { // Should not transpile as a closure call, just test existence
              hasAdder = true;
            }

            // Test 3: Logical operator with function pointer
            const stillHasAdder = instance.adder && true; // Should handle logical context

            ht_return([
              ht_testResult(result1, 22),
              ht_testResult(result2, 37),
              ht_testResult(hasAdder, true),      // Expect true since adder is defined
              ht_testResult(stillHasAdder, true)  // Expect true since adder is truthy
            ]);
          }
          `),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
            value: number = 10;
            adder: Function;
            setAdder() {
              this.adder = (v: number) => {
                this.value += 10 + v;
                return this.value;
              }
            }
          }
          `),
      ]);
    });

    it('invokes Function pointer on class instance with anon function, with params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.setAdder();
            ht_return([
              ht_testResult(instance.adder(2), 22), // Initial value is 10, adds 10, returns 22
              ht_testResult(instance.adder(5), 37)  // Adds 10 again, returns 37
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: Function;
            setAdder() {
              const that = this;
              this.adder = function (v: number) {
                that.value += 10 + v;
                return that.value;
              }
            }
          }
        `),
      ]);
    });
    it('invokes Function pointer on class instance with awwor function, with params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.setAdder();
            ht_return([
              ht_testResult(instance.adder(2), 22), // Initial value is 10, adds 10, returns 22
              ht_testResult(instance.adder(5), 37)  // Adds 10 again, returns 37
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: Function;
            setAdder() {
              this.adder = (v: number) => {
                this.value += 10 + v;
                return this.value;
              }
            }
          }
        `),
      ]);
    });

    it('invokes Function pointer on class instance with anon function, with params, bound to instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.adder = function (v: number) {
                return 10 + v;
            }
            // instance.adder = instance.adder.bind(instance);
            ht_return([
              ht_testResult(instance.adder(2), 12),
              ht_testResult(instance.adder(5), 15)
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: (v: number) => number;
          }
        `),
      ]);
    });

    it('invokes function pointer on class instance with arrow function, with params, set out of class, bound to instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const f = function (v: number) {
              // @ts-expect-error-error
              // hs:disable-next-line ThisInNonArrowClosure, HS-1163
              this.value += 10 + v;
              // @ts-expect-error-error
              // hs:disable-next-line ThisInNonArrowClosure, HS-1163
                return this.value;
            };
            const instance = new MyClass();
            instance.adder = f;
            instance.adder = instance.adder.bind(instance);
            ht_return([
              ht_testResult(instance.adder(2), 22), // Initial value is 10, adds 10, returns 22
              // ht_testResult(instance.adder(5), 37)  // Adds 10 again, returns 37
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: (v: number) => number;
          }
        `),
      ]);
    });

    it('binds a stored function to the instance and preserves the lexical receiver of an arrow', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();
            instance.setAdder(function(v: number) {
              // setAdder explicitly binds this function to the receiving instance.
              // hs:disable-next-line ThisInNonArrowClosure
              const receiver = this;
              receiver.value += 10 + v;
              return receiver.value;
            });

            const first = instance.adder(2);
            const second = instance.adder(5);
            const owner = new MyClass();
            instance.setAdder(owner.makeAdder());
            ht_return([
              ht_testResult(first, 22),
              ht_testResult(second, 37),
              ht_testResult(instance.adder(1), 11),
              ht_testResult(owner.value, 11),
              ht_testResult(instance.value, 37),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;
            adder: (v: number) => number;
            makeAdder() {
              return (v: number) => {
                this.value += v;
                return this.value;
              };
            }
            setAdder(func: (this: MyClass, v: number) => number) {
              this.adder = func.bind(this);
            }
          }
        `),
      ]);
    });



    it('captures class method from this class instance, when declared inline', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const instance = new MyClass();

            ht_return([
              ht_testResult(instance.add(), 20), // Initial value is 10, adds 10, returns 20
              ht_testResult(instance.add(), 30)  // Adds 10 again, returns 30
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `export class MyClass {
            value: number = 10;

            addValue() {
              this.value += 10;
            }

            add() {
              const adder = () => {
                this.addValue();
              }
              adder();
              return this.value;
            }
          }
        `),
      ]);
    });


    // END OF CLASS SCOPING
  });

  describe('module scoping', async () => {

    it('captures module function from another module', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { add } from './module';
          // hs:no-module
          function _main(){
            let a = 1;
            const outter = () => {
                let b = 2;
                // hs:disable-next-line HS-1163
                return () => a + b + add(a, b);
            };
            ht_return([ht_testResult(outter()(), 6)]);
          }
        `),
        new HsTestFile('source/module.ts',
          `export function add(a, b){
          // hs:disable-next-line HS-1163
          return a+b
          }
        `),
      ]);
    });

    it('captures module variable from another module', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { cap } from './module';
          // hs:no-module
          function _main(){
            let a = 1;
            const outter = () => {
                let b = 2;
                return () => a + b + cap;
            };
            ht_return([ht_testResult(outter()(), 5)]);
          }
        `),
        new HsTestFile('source/module.ts',
          `export const cap = 2;
        `),
      ]);
    });

    it('modfies my own module variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { cap, setCap } from './module';
          // hs:no-module
          function _main(){
            let a = 1;
            const outter = () => {
                let b = 2;
                return () => {
                setCap(a + b + 10);
                return cap;
            }

            };
            ht_return([ht_testResult(outter()(), 13)]);
          }
        `),
        new HsTestFile('source/module.ts',
          `
          export let cap = 2;
          export function setCap(value){
            cap = value;
            const b = 2 + cap;
            console.info('cap is', cap);
          }
        `),
      ]);
    });


    it('modifies my own module variable when it is an array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { cap, setCap } from './module';
          // hs:no-module
          function _main(){
            let a = 1;
            const outter = () => {
                let b = 2;
                return () => {
                setCap(a + b + 10);
                return cap;
            }

            };
            ht_return([ht_testResult(outter()(), [13])]);
          }
        `),
        new HsTestFile('source/module.ts',
          `
          export let cap = [2];
          export function setCap(value){
            cap[0] = value;
            const b = 2 + cap[0];
            console.info('cap is', cap);
          }
        `),
      ]);
    });


    it('modifies my own module variable when it is an object', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { cap, setCap } from './module';
            // hs:no-module
            function _main(){
              let a = 1;
              const outter = () => {
                  let b = 2;
                  return () => {
                  setCap(a + b + 10);
                  return cap;
              }

              };
              ht_return([ht_testResult(outter()(), { value: 13 })]);
            }
          `),
        new HsTestFile('source/module.ts',
          `
            export let cap = { value: 2 };
            export function setCap(value){
              cap.value = value;
              const b = 2 + cap.value;
              console.info('cap is', cap);
            }
          `),
      ]);
    });

    it('modifies my own module object variable when it is a boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { cap, setCap } from './module';
            // hs:no-module
            function _main(){
              let a = 1;
              const outter = () => {
                  let b = 2;
                  return () => {
                  setCap(a + b + 10 > 0);
                  return cap;
              }

              };
              ht_return([ht_testResult(outter()(), true)]);
            }
          `),
        new HsTestFile('source/module.ts',
          `
            export let cap = true;
            export function setCap(value: boolean){
              cap = value;
              console.info('cap is', cap);
            }
          `),
      ]);
    });
    //END OF MODULE SCOPING
  });

  describe('warnings', async () => {
    it('Warns if IIFE is detected', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = true;
            let prefix = "result:"; // Captured state
            // @ts-expect-error
            this.sideEffectCount = 0;

            let iife = ((arg) => a ? printVar(sideEffect(prefix + arg)) : sideEffect("fallback"))("true");

            ht_return([
              ht_testResult(true, true)
            ]);
          }

          function sideEffect(v: string){
            console.info('side effect');
            // @ts-expect-error
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }

          function printVar(v: any) {
            return v;
          }
          `)
      ], /IifeNotSupported.*/);
    });

  });
});
