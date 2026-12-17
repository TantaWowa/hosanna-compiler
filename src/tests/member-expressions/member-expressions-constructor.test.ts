import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Constructor Member expression', async () => {
  describe('standard', async () => {

    it('transpiles constructor.name to .constructorName', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Class, NoConstructor } from './Classes';
            function _main() {
              const c = new Class();
              const c2 = new NoConstructor();
              ht_return([
                ht_testResult(c.constructor.name, 'Class'),
                ht_testResult(c2.constructor.name, 'NoConstructor'),
              ]);
            }
          `),
        new HsTestFile('source/Classes.ts',
          `export class Class {
            constructor() {
            }
          }
          export class NoConstructor {
          }
          `),
      ]);
    });
  });

  describe('optional chaining', async () => {
    it('transpiles view?.constructor?.name to view?.constructorName', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Class } from './Classes';
            function _main() {
              const view: Class | undefined = new Class();
              const result = view?.constructor?.name;
              ht_return([ht_testResult(result, 'Class')]);
            }
          `),
        new HsTestFile('source/Classes.ts',
          `export class Class {
            constructor() {
            }
          }
          `),
      ]);
    });

    it('transpiles undefined?.constructor?.name correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Class } from './Classes';
            function _main() {
              const view: Class | undefined = undefined;
              const result = view?.constructor?.name;
              ht_return([ht_testResult(result, undefined)]);
            }
          `),
        new HsTestFile('source/Classes.ts',
          `export class Class {
            constructor() {
            }
          }
          `),
      ]);
    });
  });
});