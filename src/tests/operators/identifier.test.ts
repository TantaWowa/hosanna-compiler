import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Identifiers', async () => {
  describe('Supported', async () => {

    describe('Infinity', async () => {
      it('transpiles infinity as MAX_ROKU_SAFE_INT', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const v = Infinity;
                const v2 = Number.POSITIVE_INFINITY;
                ht_return([
                  ht_testResult(v, 2147483647)
                ]);
              }
            `),
        ], '', false);
      });
    });
    //END supported
  });
  describe('Unsupported', async () => {

    it('NaN', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = NaN;
            }
            function main1() {
              const v = NaN;
            }
          `),
      ], /NaN.*/);
    });
  });

  describe('Class and type pointers', async () => {
    it('does not rename pointers to built in classes (Number, Date) when used in instance of', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const n = new Number(1);
              ht_return([
                ht_testResult(n instanceof Number, true, 'number')
              ]);
            }`)
      ]);
    });
    it('throws error when Date is used with instance of', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const n = new Number(1);
              ht_return([
                //THIS DOES NOT WORK
                ht_testResult(n instanceof Date, true, 'number')
              ]);
            }`)
      ], /.*DateNotSupported.*/);
    });

    it('does not rename pointers to custom class or interface when used in instanceof', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/CustomClass.ts',
          ` export interface ICustomClass {
          }
            export class CustomClass implements ICustomClass {
              constructor() {
              }
            }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { CustomClass, ICustomClass } from './CustomClass';
            function _main() {
              const c = new CustomClass();


              ht_return([
                ht_testResult(c instanceof CustomClass, true),
              ]);
            }`)
      ]);
    });
    it('does not rename pointers to custom class or interface when used in instanceof in if statement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/CustomClass.ts',
          ` export interface ICustomClass {
          }
            export class CustomClass implements ICustomClass {
              constructor() {
              }
            }
            export class HsPromise<T> {
              constructor() {
              }
            }


            `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { CustomClass, HsPromise, ICustomClass } from './CustomClass';
            function _main() {
              const c = new CustomClass();
              const d = new HsPromise();
              let isInstance = false;
              if (c instanceof CustomClass) {
                isInstance = true;
              }
              let isInstance2 = false;
              if (d instanceof HsPromise) {
                isInstance2 = true;
              }

              ht_return([
                ht_testResult(isInstance, true),
              ]);
            }`)
      ]);
    });
    it('does not rename pointers to own import', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/CustomClass.ts',
          `
            export class HsPromise<T> {
              constructor() {
              }
              isPromise(other: any): boolean {
                if (other instanceof HsPromise) {
                  console.info('is promise');
                  return true;
                }
                return other instanceof HsPromise;
                }
            }


            `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import {  HsPromise } from './CustomClass';
            function _main() {
              const d = new HsPromise();
              const e = new HsPromise();

              ht_return([
                ht_testResult(d.isPromise(e), true),
              ]);
            }`)
      ]);
    });
  });
});
