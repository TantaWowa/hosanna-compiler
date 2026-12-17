import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('tests for capture', async () => {


  it('cross scope references with nested closures - one var', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          let a = 1;
          console.info('main a is ', a);
          const outter = () => {
          console.info('outter a is ', a);
          const inner = () => {
            console.info('inner a is ', a);
              return () => a;
            };
            return inner();
          };
          ht_return([
            ht_testResult(outter()(), 1)
          ]);
        }
        `),
    ]);
  });


  it('can declare an aa with shorthand properties, with a captured variable', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          let a = 1;
          let b = 2;
          let c = 3;
          const f = () => {
          const obj = { a: a,
              b,
              c
            };
            return obj;
        };
          const o = f();
          const r = o.a + o.b + o.c;
          ht_return([ht_testResult(r, 6)]);
        }
        `),
    ]);
  });

  it('cross scope references with nested closures - var from inner closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const outter = () => {
            let a = 1;
            console.info('outter a is ', a);
          const inner = () => {
            console.info('inner a is ', a);
              return () => a;
            };
            return inner();
          };
          ht_return([
            ht_testResult(outter()(), 1)
          ]);
        }
        `),
    ]);
  });

  it('cross scope references with nested closures - var from inner closure arg', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const outter = (a: number) => {
            console.info('outter a is ', a);
          const inner = () => {
            console.info('inner a is ', a);
              return () => a;
            };
            return inner();
          };
          ht_return([
            ht_testResult(outter(3)(),3)
          ]);
        }
        `),
    ]);
  });

  it('cross scope references with nested closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          let a = 1;
          let f = a;
          const outter = () => {
            let b = 2;
            let e = b;
            const inner = () => {
              let c = 3;
              let d = c;
              return () => a + b + c;
              return () => a;
            };
            return inner();
          };
          ht_return([ht_testResult(outter()(), 6)]);
        }
        `),
    ]);
  });

  it('cross scope references with nested closures - one var', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          let a = 1;
          console.info('main a is ', a);
          const outter = () => {
          console.info('outter a is ', a);
          const inner = () => {
            console.info('inner a is ', a);
              return () => a;
            };
            return inner();
          };
          ht_return([
            ht_testResult(outter()(), 1)
          ]);
        }
        `),
    ]);
  });

  //END sanity tests for captuure
});

describe('closure scope and args in boolean comparisons', async () => {
  it('correctly adds = true to boolean args', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();

          // Create a closure capturing the class instance
          const checker = (instance: MyClass) => {
            if (instance?.isValid()) {
              return true;
            } else if (!instance?.isValid()) {
            return 0;
            }
          };

          ht_return([
            ht_testResult(checker(instance), true),
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          value: number = 10;
          isValid() : boolean {
            return true;
          }
          addValue() {
            this.value += 10;
          }
        }
      `),

    ]);
  });
  it('correctly adds hs_truthy to non-boolean args', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();

          // Create a closure capturing the class instance
          const checker = (instance: MyClass) => {
            if (instance?.getState()) {
              return true;
            } else if (!instance?.getState()){
            return 0;
            }
          };

          ht_return([
            ht_testResult(checker(instance), true),
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          value: number = 10;
          getState() : {isValid: boolean} {
            return {isValid: true};
          }
          addValue() {
            this.value += 10;
          }
        }
      `),

    ]);
  });
  it('correctly adds = true to boolean captured variable', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();

          // Create a closure capturing the class instance
          const checker = () => {
            if (instance?.isValid()) {
              return true;
            } else if (!instance?.isValid()) {
            return 0;
            }
          };

          ht_return([
            ht_testResult(checker(), true),
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          value: number = 10;
          isValid() : boolean {
            return true;
          }
          addValue() {
            this.value += 10;
          }
        }
      `),

    ]);
  });
  it('correctly adds hs_truthy to non-boolean captured variable', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();

          // Create a closure capturing the class instance
          const checker = () => {
            if (instance?.getState()) {
              return true;
            } else if (!instance?.getState()){
            return 0;
            }
          };

          ht_return([
            ht_testResult(checker(), true),
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          value: number = 10;
          getState() : {isValid: boolean} {
            return {isValid: true};
          }
          addValue() {
            this.value += 10;
          }
        }
      `),

    ]);
  });
});

describe('closure destructuring', async () => {
  it('correctly destructures a closure argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        // hs:no-module
        function _main() {
          const item= {isValid: true};
          const itemWrapper1 = {
            item,
            id: 1
          };

          // Create a closure capturing the class instance
          const checker = (item: any) => {
            const itemWrapper2 = {
              item,
              id: 1
            }
              return itemWrapper2;
          };

          ht_return([
            ht_testResult(checker(item), itemWrapper1),
          ]);
        }
      `),


    ]);
  }
  );

  // this.items.map((item, index) =>
  //                ComboBoxCard({
  //   item,
  //   focusUri: this.getItemFocusUri(index),
  //   styleKey: 'controls.ComboBoxItem.default',
  //   width: this.width,
  //   height: this.height,
  //   customData: index,
  // })
});

describe('NonNullOperatorOnCallExpressionIsNotSupported', async () => {

  it('NonNullOperatorOnCallExpressionIsNotSupported when ! is used in call expression on pointer', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();
          const pointer = instance.sayHello;
          pointer!();
          pointer();
          pointer?.();

          ht_return([
            ht_testResult(instance.text, 'hello'), // does not crash
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          text = '';
          sayHelloPointer?: () => void = this.sayHello.bind(this);

          sayHello(){
            this.text = 'hello';
          }
        }
      `),
    ], /NonNullOperatorOnCallExpressionIsNotSupported.*/);
  });

  it('does not throw NonNullOperatorOnCallExpressionIsNotSupported when  is used on the member expression', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();
          instance.sayHello!();

          ht_return([
            ht_testResult(instance.text, 'hello'), // does not crash
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          text = '';
          sayHelloPointer?: () => void = this.sayHello.bind(this);

          sayHello(){
            this.text = 'hello';
          }
        }
      `),
    ], /NonNullOperatorOnCallExpressionIsNotSupported.*/);
  });

  it('does not throws NonNullOperatorOnCallExpressionIsNotSupported when ! is used in part of class member expression', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();
          instance!.sayHello();

          ht_return([
            ht_testResult(instance.text, 'hello'), // does not crash
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          text = '';
          sayHelloPointer?: () => void = this.sayHello.bind(this);

          sayHello(){
            this.text = 'hello';
          }
        }
      `),
    ]);
  });
  it('does not throws NonNullOperatorOnCallExpressionIsNotSupported when ! is used in part of dotted member expression to a pointer', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `
        import { MyClass } from './MyClass';
        // hs:no-module
        function _main() {
          const instance = new MyClass();
          const thing = {} as {sayHello: () => void};
          thing.sayHello = instance.sayHello;
          thing?.sayHello();
          thing!.sayHello();

          ht_return([
            ht_testResult(instance.text, 'hello'), // does not crash
          ]);
        }
      `),
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          text = '';
          sayHelloPointer?: () => void = this.sayHello.bind(this);

          sayHello(){
            this.text = 'hello';
          }
        }
      `),
    ]);
  });

  describe('it handles arguments in closure where the arguments are an ArrayPattern', async () => {
    it('handles ArrayPattern in closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const f = ([a, b]: [number, number]) => a + b;
            const result = f([1, 2]);
            ht_return([ht_testResult(result, 3)]);
          }
          `),
      ]);
    });
    it('throws diagnostic for complex ArrayPattern (i.e rest elements)', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const f = ([a, ...rest]: [number, ...number[]]) => a + rest.reduce((acc, val) => acc + val, 0);
            const result = f([1, 2, 3, 4]);
            ht_return([ht_testResult(result, 10)]);
          }
          `),
      ], /UnsupportedArrayPatternElementInClosure.*/);
    });

    it('supports object destructuring in closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const f = ({ a, b }: { a: number, b: number }) => a + b;
            const result = f({ a: 1, b: 2 });
            ht_return([ht_testResult(result, 3)]);
          }
          `),
      ]);
    });
  });
});

describe('closure map and pointer support', async () => {

  it('allows shorthand function passing into a closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const a = [1,2,3].map(Number).join(',')

          ht_return([ht_testResult(a, '1,2,3')]);
        }
        `),
    ]);
  });

  it('allows mapping global function pointer to closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const v = [1, 2, 3].map(asString);
          ht_return([
            ht_testResult(v, ['1', '2', '3'])
          ]);
        }

        function asString(v: number): string {
          return v.toString();
        }

        `),
    ]);
  });

  it('allows mapping a constructor for a custom class to a closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `export class MyClass {
          constructor(public value: number) {}
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { MyClass } from './MyClass';
        function _main() {
          const instances: MyClass[] = [1, 2, 3].map((v) => new MyClass(v)) as any as MyClass[];
          ht_return([
            ht_testResult(instances[0].value, 1),
            ht_testResult(instances[1].value, 2),
            ht_testResult(instances[2].value, 3)
          ]);
        }
      `),
    ]);
  });
});