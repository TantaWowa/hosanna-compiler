import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('String member expressions', async () => {
  describe('standard', async () => {

    it('transpiles constructor.length to .count()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello';

              ht_return([
                ht_testResult(s.length, 5),
                ht_testResult('hello'.length, 5),
                ht_testResult("hello".length, 5),
                ht_testResult(\`hello\`.length, 5),
              ]);
            }
          `),
      ]);
    });


    it('converts [index] computed access to substr', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello';

              ht_return([
                ht_testResult(s[0], 'h'),
                ht_testResult(s[1], 'e'),
                ht_testResult(s[2], 'l'),
                ht_testResult(s[3], 'l'),
                ht_testResult(s[4], 'o'),
              ]);
            }
          `),
      ]);
    });

    it('converts [index] computed access to substr with expressions, with more complex expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello';

              ht_return([
                ht_testResult(s[1 + 1], 'l'),
                ht_testResult(s[1 + 2], 'l'),
                ht_testResult(s[1 + 3], 'o'),
                ht_testResult(s[1 + 4], ''),
              ]);
            }
          `),
      ]);
    });

    it('preserves values in || chain with optional chaining', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface Child {
            id?: string;
            pendingState?: { id?: string };
          }
          interface Parent {
            initialFocusId?: string;
            children: Child[];
          }
          function _main() {

            const p: Parent = {
              initialFocusId: undefined,
              children: [
                { id: undefined, pendingState: { id: "pending1" } }
              ]
            };
            const result = p.initialFocusId || p.children[0]?.id || p.children[0]?.pendingState?.id;
            ht_return([
              ht_testResult(result, "pending1")
            ]);
          }
          `),
      ]);
    });
  });
});