import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('unary tests', async () => {

  describe('unary if statements', async () => {
    it('supports nullable value as boolean in if statement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a: boolean | undefined = undefined;
          let res = 0;
          if (a) {
            res = 1;
          }
          ht_return([
            ht_testResult(a, undefined),
            ht_testResult(res, 0)
          ]);
        }
        `)
      ])
    });
    it('supports not on nullable value as boolean in if statement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a: boolean | undefined = undefined;
          let res = 0;
          if (!a) {
            res = 1;
          } else if (a) {
            res = 2;
          }
          ht_return([
            ht_testResult(res, 1)
          ]);
        }
        `)
      ])
    });

    it('supports ?. operator on potentially invalid value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a: {b: boolean} = undefined;
            let c = false;
            if (a?.b){
              c = true;
            }
            ht_return([
              ht_testResult(c, false)
            ]);
          }
          `)
      ])
    });
    it('supports not with ?. operator on potentially invalid value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a: {b: boolean} = undefined;
            let c = false;
            if (!a?.b){
              c = true;
            }
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });
  });

  describe('prefix and postfix unary expressions ++/-- tests', async () => {

    it(`++/--`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = 0;
          a++;
          a--;
          ht_return([
            ht_testResult(a, 0),
            ht_testResult(printVar(a++), 0),
            ht_testResult(printVar(a), 1),
            ht_testResult(printVar(++a), 2),
            ht_testResult(printVar(a), 2),
            ht_testResult(printVar(a--), 2),
            ht_testResult(printVar(a), 1),
            ht_testResult(printVar(--a), 0),
            ht_testResult(printVar(a), 0)
          ]);
        }

        function printVar(v: any) {
          console.info(v);
          return v;
        }
        `)
      ]);
    });

    it(`supports ++/-- postfix on a dotted get, in another statement`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = { b: 0 };
          let text = 'b ' + a.b++;
          let text2 = 'b ' + a.b--;
          ht_return([
            ht_testResult(text, 'b 0', 'text')
          ]);
        }

        function printVar(v: any) {
          console.info(v);
        }
        `)
      ])
    });

    it('preserves update values for direct instance fields', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        class Counter {
          value = 0;

          postfixIncrement() {
            return this.value++;
          }

          prefixIncrement() {
            return ++this.value;
          }

          postfixDecrement() {
            return this.value--;
          }

          prefixDecrement() {
            return --this.value;
          }
        }

        function _main(){
          const counter = new Counter();
          ht_return([
            ht_testResult(counter.postfixIncrement(), 0, 'postfix increment value'),
            ht_testResult(counter.value, 1, 'postfix increment mutation'),
            ht_testResult(counter.prefixIncrement(), 2, 'prefix increment value'),
            ht_testResult(counter.value, 2, 'prefix increment mutation'),
            ht_testResult(counter.postfixDecrement(), 2, 'postfix decrement value'),
            ht_testResult(counter.value, 1, 'postfix decrement mutation'),
            ht_testResult(counter.prefixDecrement(), 0, 'prefix decrement value'),
            ht_testResult(counter.value, 0, 'prefix decrement mutation')
          ]);
        }
        `)
      ])
    });

    it(`supports ++/-- prefix on a dotted get, in another statement`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = { b: 0 };
          let text = 'b ' + ++a.b;
          let text2 = 'b ' + --a.b;
          ht_return([
            ht_testResult(text, 'b 1', 'text')
          ]);
        }

        function printVar(v: any) {
          console.info(v);
        }
        `)
      ])
    });

    it(`supports ++/-- prefix on a non-dotted get; but only , as a standanolone statement`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = 0;
          ++a;
          let text = 'b ' + a;
          a--;
          let text2 = 'b ' + a;
          ht_return([
            ht_testResult(text, 'b 1', 'text'),
            ht_testResult(text2, 'b 0', 'text2')
          ]);
        }

        function printVar(v: any) {
          console.info(v);
        }
        `)
      ])
    });

    it(`supports ++/-- prefix on a dotted get, as stand alone statement`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = { b: 0 };
          ++a.b;
          let text = 'b ' + a.b;
          --a.b;
          let text2 = 'b ' + a.b;
          ht_return([
            ht_testResult(text, 'b 1', 'text')
          ]);
        }

        function printVar(v: any) {
          console.info(v);
        }
        `)
      ]);
    });

    it(`supports ++/-- prefix on a dotted get, in a function call`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = { b: 0 };
          printVar(++a.b);
          printVar(--a.b);
          ht_return([
            ht_testResult(a.b, 0)
          ]);
        }

        function printVar(v: any) {
          console.info(v);
        }
        `)
      ])
    });

    it(`supports ++/-- prefix on a dotted get, in a function call, with a return`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = { b: 0 };
          printVar(++a.b);
          printVar(--a.b);
          ht_return([
            ht_testResult(a.b, 0)
          ]);
        }

        function printVar(v: any) {
          console.info(v);
          return v;
        }
        `)
      ])
    });

    it('supports ++/-- prefix on a dotted get, in another statement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let a = { b: 0 };
          let text = 'b ' + ++a.b;
          let text2 = 'b ' + --a.b;
          ht_return([
            ht_testResult(text, 'b 1', 'text')
          ]);
        }

        function printVar(v: any) {
          console.info(v);
        }
        `)
      ])
    })
  });

});
