import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('switch statement', async () => {

  describe('simple cases', async () => {
    it('transpiles a simple switch statement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            let a = 1;
            switch (a) {
              case 1:
                ht_return([ht_testResult(1, 1)]);
                break;
              case 2:
                ht_return([ht_testResult(2, 2)]);
                break;
              default:
                ht_return([ht_testResult(0, 0)]);
            }
          }`)
      ]);
    });
  });

  describe('error cases', async () => {
    it('does not tranpile break as exit loop, if switch is inside loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            let a = 1;
            let c= 0;
            for (let i = 0; i < 10; i++) {
              switch (a) {
                case 1:
                  ht_return([ht_testResult(1, 1)]);
                  break;
                case 2:
                  ht_return([ht_testResult(2, 2)]);
                  break;
                default:
                  ht_return([ht_testResult(0, 0)]);
              }
              c ++;
            }

            ht_return([
              ht_testResult(c, 10)
            ]);
          }`)
      ]);
    });
  });

  describe('multiple cases same consequent', async () => {
    it('groups string cases sharing a consequent', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const inputs = ['apple', 'banana', 'carrot'];
            const outputs = [];
            for (let i = 0; i < inputs.length; i++) {
              switch (inputs[i]) {
                case 'apple':
                case 'banana':
                  outputs.push('fruit');
                  break;
                case 'carrot':
                  outputs.push('veg');
                  break;
                default:
                  outputs.push('other');
              }
            }

            ht_return([
              ht_testResult(outputs[0], 'fruit'),
              ht_testResult(outputs[1], 'fruit'),
              ht_testResult(outputs[2], 'veg')
            ]);
          }`)
      ]);
    });

    it('groups enum cases sharing a consequent', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          enum MyKind {
            Foo = 'foo',
            Bar = 'bar',
            Baz = 'baz'
          }

          function classify(kind: MyKind): string {
            switch (kind) {
              case MyKind.Foo:
              case MyKind.Bar:
                return 'alpha';
              case MyKind.Baz:
                return 'beta';
              default:
                return 'other';
            }
          }

          function _main() {
            ht_return([
              ht_testResult(classify(MyKind.Foo), 'alpha'),
              ht_testResult(classify(MyKind.Bar), 'alpha'),
              ht_testResult(classify(MyKind.Baz), 'beta')
            ]);
          }`)
      ]);
    });
  });

});
