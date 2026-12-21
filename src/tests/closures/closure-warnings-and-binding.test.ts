import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Function and closure tests', async () => {
  describe('binding and callback scenarios', async () => {

    describe('functions as vars', async () => {
      it(`simple function`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main(){
              let value = 10;
              const add =  function() {
                  return value + 10;
                };

              value = add();
              ht_return([ht_testResult(value, 20)]);
            }
          `),
        ]);
      });
      it(`simple arrow function`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main(){
              let value = 10;
              const add = () => {
                  return value + 10;
                };

              value = add();
              ht_return([ht_testResult(value, 20)]);
            }
          `),
        ]);
      });


    });

    describe('functions on objects', async () => {
      it(`no binding - will throw diagnostic- because we cannot have anon bindings`, async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main(){
            const obj = {
              value: 10,
              addValue: function(){
                this.value += 10;
              }
            };
            obj.addValue();
            ht_return([ht_testResult(obj.value, 20)]);
          }
        `),
        ], /FunctionExpressionOnAnonymousObject.*/)
      });
      it(`will bind arrow function to declaring this by default`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main(){
            // @ts-expect-error
            hs_native_roku(\`m.value = 30\`);
            // @ts-expect-error
            hs_native_roku(\`? "M IS : " m\`);
            // @ts-expect-error
            console.info ('this', this);
            const obj = {
              value: 10,
              addValue: () => {
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                console.info('addValue b4', this.value);
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                this.value += 10;
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                console.info('addValue after', this.value);
              }
            };
            obj.addValue();
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            ht_return([ht_testResult(this.value, 40)]);
          }
        `),
        ]);
      });

      it(`will NOT bind arrow function to another object - it is not possible`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main(){
            // @ts-expect-error
            hs_native_roku(\`m.value = 5\`);
            // @ts-expect-error
            hs_native_roku(\`? "M IS : " m\`);
            // @ts-expect-error
            console.info ('this', this);
            const obj = {
              value: 10,
              addValue: () => {
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                this.value += 10;
              }
            };
            const other = {
              value: 30
            }
            const add = obj.addValue.bind(other);
            obj.addValue();
            ht_return([
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.value, 15),
              ht_testResult(obj.value, 10),
              ht_testResult(other.value, 30)
            ]);
          }
        `),
        ]);
      });

      it(`will apply function with different contexts, for anon funcs`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main(){
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.value = 10;

              const f = function(amount){
                // @ts-expect-error
                // hs:disable-next-line ThisInNonArrowClosure, HS-1163
                this.value += amount;
              };
              const obj = {
                value: 0,
                addValue: f
              };

              const objA = { value: 10 };
              const objB = { value: 20 };

              obj.addValue.apply(objA, [5]);
              obj.addValue.apply(objB, [10]);

              ht_return([
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(this.value, 10),
                ht_testResult(objA.value, 15),
                ht_testResult(objB.value, 30)
              ]);
            }
          `),
        ]);
      });

      it(`apply does nothing on arrow functions`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main(){
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.value = 10;
              const obj = {
                value: 0,
                addValue: (amount) => {
                  // @ts-expect-error
                  // hs:disable-next-line HS-1163
                  this.value += amount;
                }
              };

              const objA = { value: 10 };
              const objB = { value: 20 };

              obj.addValue.apply(objA, [5]);
              obj.addValue.apply(objB, [10]);

              ht_return([
                ht_testResult(objA.value, 10),
                ht_testResult(objB.value, 20),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(this.value, 25)
                ]);
            }
          `),
        ]);
      });

      it(`will bind function to another object`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main(){
              const func = function (amount: number) {
                // @ts-expect-error
                // hs:disable-next-line ThisInNonArrowClosure, HS-1163
                this.value += amount;
              }
              const obj: {value: number, addValue: (v: number) =>number } = {
                value: 3,
                // @ts-expect-error
                addValue: func
              };

              const objA = { value: 10 };

              const boundAddValue: (v: number) => number = obj.addValue.bind(objA);
              boundAddValue(5);
              boundAddValue(-3);

              ht_return([
                ht_testResult(obj.value, 3),
                ht_testResult(objA.value, 12)
              ]);
            }
          `),
        ]);
      });

      it('will not wrap a boolean check on a function pointer in a closure', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main(){
              const addValue = function(){
                }
              const obj = {
                value: 10,
                addValue: addValue
              };
              const add = obj.addValue;
              if (add) {
              } else if (obj.addValue) {
               }
              if (add === undefined) {
              } else if (obj.addValue === undefined) {
               }
              ht_return([ht_testResult(obj.value, 10)]);
            }
          `),
        ]);
      });

      it('will not wrap a boolean check on a class method pointer in a closure', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { MyClass } from './MyClass';

            function _main(){
              const myClass = new MyClass();
              let isValid = false;
              if (myClass.addValue) {
                isValid = true;
              }
              ht_return([
                ht_testResult(isValid, true)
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

      it('can capture variables in an aa declaration', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main(){

              let cap = 10;
              const f = function(){
                return {
                  value: cap + 10
                };
              }

              ht_return([
                ht_testResult(f(), {value: 20})
              ]);

            }
          `),
        ]);
      });

      it('will not wrap a boolean check on a class method pointer in a closure - when passed as an interface', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { MyClass,IHosannaView } from './MyClass';

            function _main(){
              const myClass = new MyClass();
              let isValid = false;
              if (myClass.addValue) {
                isValid = true;
              }
              if (myClass.addValue !== undefined) {
                isValid = true;
              }
              testIf(myClass);

              ht_return([
                ht_testResult(isValid, true)
              ]);
            }

            function testIf(view: IHosannaView) {
              let isValid = false;
                if (view.addValue) {
                  isValid = true;
                }
                if (view.addValue !== undefined) {
                  isValid = true;
                }
              }
          `),
          new HsTestFile('source/MyClass.ts',

            `
            export interface IHosannaView {
              addValue(): void;
            }
            export class MyClass implements IHosannaView {
              value: number = 10;
              addValue() {
                this.value += 10;
              }
            }
          `),
        ]);
      });
      //END OF FUNCTIONS ON OBJECTS
    });

    it(`cannot rebind an arrow func`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            hs_native_roku(\`m.value = 5\`);

            const obj = {
              value: 10,
              addValue: () => {
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                this.value += 10;
              }
            };
            const other = {
              value: 40
            }
            // @ts-expect-error
            const add: (v: number) => number = obj.addValue.bind(other);
            // console.info('11111 add', add);
            // console.info('11111 add', obj.addValue);
            add(20);
            // @ts-expect-error
            ht_return([ht_testResult(m.value, 15)]);
            ht_return([ht_testResult(obj.value, 10)]);
            ht_return([ht_testResult(other.value, 40)]);
          }
        `),
      ]);
    });

  });

  // Tests for import type identifiers not being treated as closure variables.
  // The primary symptom is "Could not find owning node for closure var <TypeName>"
  // console.error during transpile. These tests verify runtime correctness;
  // the console.error is validated via the roku build (npm run roku:build).
  describe('type-only identifiers in closures', async () => {

    it('import type in class property arrow function params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MyClass } from './MyClass';

          function _main() {
            const obj = new MyClass();
            obj.doWork();
            ht_return([
              ht_testResult(obj.result, 10)
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `import type { IEventData } from './types';

          export class MyClass {
            result: number = 0;

            private onEvent = (event: IEventData): void => {
              this.result = event.count;
            };

            doWork() {
              this.onEvent({ count: 10, query: 'test' });
            }
          }
        `),
        new HsTestFile('source/types.ts',
          `export interface IEventData {
            count: number;
            query: string;
          }
        `),
      ]);
    });

    it('import type in closure params that also capture local variables', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MySearchClass } from './MySearchClass';

          function _main() {
            const searcher = new MySearchClass();
            searcher.doSearch();
            ht_return([
              ht_testResult(searcher.lastCount, 10)
            ]);
          }
        `),
        new HsTestFile('source/MySearchClass.ts',
          `import type { ISearchData } from './types';

          export class MySearchClass {
            lastCount: number = 0;
            private _loadId: number = 1;

            doSearch() {
              const myLoadId = this._loadId;
              const handler = (data: ISearchData) => {
                if (myLoadId !== this._loadId) return;
                this.lastCount = data.count;
              };
              handler({ count: 10, query: 'test' });
            }
          }
        `),
        new HsTestFile('source/types.ts',
          `export interface ISearchData {
            count: number;
            query: string;
          }
        `),
      ]);
    });

    it('import type in variable annotations and return types inside closures', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import type { IItem } from './types';

          function _main() {
            const baseId = 'item-1';
            const createItem = (name: string): IItem => {
              const item: IItem = { id: baseId, name: name };
              return item;
            };

            const result = createItem('test');
            ht_return([
              ht_testResult(result.id, 'item-1'),
              ht_testResult(result.name, 'test')
            ]);
          }
        `),
        new HsTestFile('source/types.ts',
          `export interface IItem {
            id: string;
            name: string;
          }
        `),
      ]);
    });
  });
});
