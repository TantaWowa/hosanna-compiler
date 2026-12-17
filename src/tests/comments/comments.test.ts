import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: comments', async () => {
  describe('basic', async () => {
    it('supports comments ', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              // This is a comment
              const v = 'Hello World';

              ht_return([
                ht_testResult(v, 'Hello World')
              ]);
            }
          `),
      ])
    );
    //END basic
  });

  describe('multi-line', async () => {
    it('supports multi-line comments ', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              /* This is a
                 multi-line comment */
              const v = 'Hello World';

              ht_return([
                ht_testResult(v, 'Hello World')
              ]);
            }
          `),
      ])
    );
    //END multi-line
  });

  describe('directives', async () => {
    it('does not transpile next line when // hs:exclude-from-platform roku comment is found ', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let v = 0;
              // hs:exclude-from-platform roku
              v = 1;

              ht_return([
                ht_testResult(v, 0)
              ]);
            }
          `),
      ])
    );
    //END directives
  });

  //END comment tests
});