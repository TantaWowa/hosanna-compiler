import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Arrow function sanity tests', async () => {
  it('logs output with curly braces', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const logFunc = (msg: string) => {
            console.info(msg);
          };
          logFunc("Hello, world!");
          ht_return([]);
        }
        `),
    ]);
  });

  it('logs output without curly braces', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const logFunc = (msg: string) => console.info(msg);
          logFunc("Hello, world!");
          ht_return([]);
        }
        `),
    ]);
  });

  it('returns comparison of two strings', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const compareStrings = (a: string, b: string) => a === b;
          ht_return([
            ht_testResult(compareStrings("hello", "hello"), true),
            ht_testResult(compareStrings("hello", "world"), false)
          ]);
        }
        `),
    ]);
  });

  it('returns comparison of two booleans', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const compareBools = (a: boolean, b: boolean) => a === b;
          ht_return([
            ht_testResult(compareBools(true, true), true),
            ht_testResult(compareBools(true, false), false)
          ]);
        }
        `),
    ]);
  });
  it('handles if statement with bool argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const compareBools = (a: boolean, b: boolean) => {
            if (a) {
            return true;
            } else {
            return false;
            }
          };
          ht_return([
            ht_testResult(compareBools(true, true), true),
            ht_testResult(compareBools(false, false), false)
          ]);
        }
        `),
    ]);
  });
  it('handles if statement with nullable argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const compareBools = (a: boolean | undefined, b: boolean) => {
            if (a) {
            return true;
            } else {
            return false;
            }
          };
          ht_return([
            ht_testResult(compareBools(true, true), true),
            ht_testResult(compareBools(false, false), false)
          ]);
        }
        `),
    ]);
  });
  it('handles if statement with optional chain on argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const compareBools = (a: {b: boolean}) => {
          console.info('a', a);
          console.info('a.b', a?.b);
            if (a?.b) {
            return true;
            } else {
            return false;
            }
          };
          ht_return([
            ht_testResult(compareBools({b: true}), true),
            ht_testResult(compareBools(undefined), false),
            ht_testResult(compareBools({} as any), false),
            ht_testResult(compareBools({b: false}), false)
          ]);
        }
        `),
    ]);
  });

  it('returns comparison of two integers', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const compareInts = (a: number, b: number) => a === b;
          ht_return([
            ht_testResult(compareInts(1, 1), true),
            ht_testResult(compareInts(1, 2), false)
          ]);
        }
        `),
    ]);
  });

  it('returns object.member field', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { value: 42 };
          const getValue = () => obj.value;
          ht_return([ht_testResult(getValue(), 42)]);
        }
        `),
    ]);
  });

  it('returns object.member() value with shadowed name', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { getValue: () => 42 };
          const getValue = () => obj.getValue();
          ht_return([ht_testResult(getValue(), 42)]);
        }
        `),
    ]);
  });

  it('returns object.member() value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { getValue: () => 42 };
          const a = () => obj.getValue();
          ht_return([ht_testResult(a(), 42)]);
        }
        `),
    ]);
  });

  it('returns comparison of object.member field', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { value: 42 };
          const compareValue = (v: number) => obj.value === v;
          ht_return([
            ht_testResult(compareValue(42), true),
            ht_testResult(compareValue(43), false)
          ]);
        }
        `),
    ]);
  });

  it('returns comparison with object.member() value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { getValue: () => 42 };
          const compareValue = (v: number) => obj.getValue() === v;
          ht_return([
            ht_testResult(compareValue(42), true),
            ht_testResult(compareValue(43), false)
          ]);
        }
        `),
    ]);
  });

  it('handles object.value assignment', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { value: 0 };
          const setValue = (v: number) => obj.value = v;
          setValue(42);
          ht_return([ht_testResult(obj.value, 42)]);
        }
        `),
    ]);
  });

  it('handles object.nested.value assignment', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const obj = { nested: { value: 0 } };
          const setValue = (v: number) => obj.nested.value = v;
          setValue(42);
          ht_return([ht_testResult(obj.nested.value, 42)]);
        }
        `),
    ]);
  });

  it('handles array[0] assignment', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const arr = [0];
          const setValue = (v: number) => arr[0] = v;
          setValue(42);
          ht_return([ht_testResult(arr[0], 42)]);
        }
        `),
    ]);
  });

  it('handles array[0].object[0] assignment', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const arr = [{ object: [0] }];
          const setValue = (v: number) => arr[0].object[0] = v;
          setValue(42);
          ht_return([ht_testResult(arr[0].object[0], 42)]);
        }
        `),
    ]);
  });

  it('returns array[0]', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const arr = [42];
          const getValue = () => arr[0];
          ht_return([ht_testResult(getValue(), 42)]);
        }
        `),
    ]);
  });

  it('returns array[0].object[0]', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const arr = [{ object: [42] }];
          const getValue = () => arr[0].object[0];
          ht_return([ht_testResult(getValue(), 42)]);
        }
        `),
    ]);
  });

  it('handles array[0] === equality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const arr = [42];
          const compareValue = (v: number) => arr[0] === v;
          ht_return([
            ht_testResult(compareValue(42), true),
            ht_testResult(compareValue(43), false)
          ]);
        }
        `),
    ]);
  });


  it('supports regular arrow functions, with no closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => {
              return "hello " + v
            };
            ht_return([ht_testResult(f(5), "hello 5")]);
          }
        `),
    ]);
  });

  it('supports regular arrow functions, with no return value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => {
              console.info("hello " + v);
            };
            ht_return([]);
          }
        `),
    ]);
  });


  it('supports regular arrow functions, with no closure, array assignment, and no return value - and no curly brace', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const items = ['a'];
            const f = (v: any[]) => v[0] = 'b';
            f(items);
            ht_return([
              ht_testResult(items[0], 'b')
            ]);
          }
        `),
    ]);
  });

  it('supports regular arrow functions, with no closure, object assignment, and no return value - and no curly brace', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const dict = { key: 'a' };
            // hs:disable-next-line HS-1163
            const f = (v: any) => v.key = 'b';
            f(dict);
            ht_return([
              ht_testResult(dict.key, 'b')
            ]);
          }
        `),
    ]);
  });
  it('supports regular arrow functions, with no closure, simple statements, and no return value - and no curly brace', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => console.info("hello " + v);
            ht_return([]);
          }
        `),
    ]);
  });

  it('supports arrow function, with no curlies, and a default return', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => "hello " + v;
            ht_return([ht_testResult(f(5), "hello 5")]);
          }
        `),
    ]);
  });

  it('supports arrow with no curlies, and member expression on passed in object', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: { value: number }) => v.value;
            ht_return([ht_testResult(f({ value: 5 }), 5)]);
          }
        `),
    ]);
  });

  it('suports arrow with no curlies, and member call expresion on passed in object', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const obj = {
              isCalled: false,
              sayHello: (item: any) => {
                // hs:disable-next-line HS-1163
                item.isCalled = true;
                console.info("hello");
              }
            };
            const f = {
              greet: (o: {sayHello: (item: any) => void}) => o.sayHello(o)
            };
            f.greet(obj);
            ht_return([
              ht_testResult(obj.isCalled, true)
            ]);
          }
        `),
    ]);
  });

  it('supports arrow function with assignment expression, with no curlies', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          function _main(){
            const f = (v: number) => v + 1;
            ht_return([ht_testResult(f(5), 6)]);
          }
        `),
    ]);
  });

  it('supports arrow function returning a regular function pointer, with no curlies', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
          type ClickHandler = {
            onClick: (v: (v: number) => number) => void;
            func: ((v: number) => number) | undefined;
          };

          function _main(){
            console.info('AAAA');
            // @ts-expect-error
            const onClickSetter = function(v: (v: number) => number){
              // @ts-expect-error
              console.info('setting function on this');
              // @ts-expect-error
              // hs:disable-next-line ThisInNonArrowClosure, HS-1163
              this.func = v;
            };
            const o: ClickHandler = {
              func: undefined,
              onClick: onClickSetter
            };
            o.onClick = o.onClick.bind(o);

            // @ts-expect-error
            const proxyFunc = function(v: number){
              return add(v);
            };

              o.onClick(proxyFunc.bind(o));
              const v = o.func(10);

            ht_return([
              ht_testResult(v, 20),
              ht_testResult(o.func(5), 15),
              ht_testResult(o.func(30), 40)
            ]);
          }

          function add(a: number) {
            return a + 10;
          }
        `),
    ]);
  });

  it('call this method from arrow function returning a class function pointer, with no curlies, and no bind', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 10;
          add: (v: number) => number;

          configure() {
            this.add = (v: number) => this._add(v);
          }

          private _add(v: number) {
            return v + 10;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 20)]);
        }
          `),
    ]);
  });

  it('demonstrates intermediate tranpsilation of call this method from arrow function returning a class function pointer, with no curlies, and bind', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 10;
          add: (v: number) => number;

          configure() {
            this.setOnAdd((v: number) => this._add(v, null));
          }

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }

          private _add(v: number, second: number): number {
            return v + 10;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([
            ht_testResult(true, true),
            ht_testResult(instance.add(10), 20),
          ]);
        }
          `),
    ]);
  });

  //END Arrow func sanity tests
});
