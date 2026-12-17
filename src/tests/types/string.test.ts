import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('string', async () => {
  describe('basic', async () => {
    it('transpiles string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 'Hello World';
              ht_return([
                ht_testResult(v, 'Hello World')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles empty string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = '';
              ht_return([
                ht_testResult(v, '')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles string with variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 'World';
              const v2 = 'Hello ' + v;
              ht_return([
                ht_testResult(v2, 'Hello World')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles string with expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 1;
              const v2 = 'Hello ' + (v + 1);
              ht_return([
                ht_testResult(v2, 'Hello 2')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles string with multiple expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 1;
              const v2 = 2;
              const v3 = 'Hello ' + v + ' ' + v2;
              ht_return([
                ht_testResult(v3, 'Hello 1 2')
              ]);
            }
          `),
      ], '', false);
    });

    it('escapes special chars in string (new line)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 'Hello\\nWorld';
              ht_return([
                ht_testResult(v === 'Hello\\nWorld', true)
              ]);
            }
          `),
      ], '', false);
    });


    it('escapes special chars in string (tab)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const v = 'Hello\\tWorld';
            ht_return([
              ht_testResult(v === 'Hello\\tWorld', true)
            ]);
          }
        `),
      ], '', false);
    });

    it('escapes special chars in string (backslash)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const v = 'Hello\\\\World';
            ht_return([
              ht_testResult(v === 'Hello\\\\World', true)
            ]);
          }
        `),
      ], '', false);
    });

    it('escapes special chars in string (carriage return + newline)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const v = 'Playlist body\\r\\nLine 2';
            // Verify the string contains carriage return (13) followed by newline (10)
            // Check that the 15th character (index 14, after 'Playlist body') is chr(13)
            // and the 16th character (index 15) is chr(10)
            const charCode14 = v.charCodeAt(14);
            const charCode15 = v.charCodeAt(15);
            ht_return([
              ht_testResult(charCode14 === 13, true, 'Should have carriage return at position 14'),
              ht_testResult(charCode15 === 10, true, 'Should have newline at position 15')
            ]);
          }
        `),
      ], '', false);
    });

    //END basic
  });

  describe('template string', async () => {

    it('transpiles template string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = \`Hello World\`;
              ht_return([
                ht_testResult(v, 'Hello World')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles template string with variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 'World';
              const v2 = \`Hello \${v}\`;
              ht_return([
                ht_testResult(v2, 'Hello World')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles template string with expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 1;
              const v2 = \`Hello \${v + 1}\`;
              ht_return([
                ht_testResult(v2, 'Hello 2')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles empty template string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = \`\`;
              ht_return([
                ht_testResult(v, '')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles template string with multiple expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 1;
              const v2 = 2;
              const v3 = \`Hello \${v} \${v2}\`;
              ht_return([
                ht_testResult(v3, 'Hello 1 2')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles template string with multiple expressions and strings', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 1;
              const v2 = 2;
              const v3 = \`Hello \${v} \${v2} World\`;
              ht_return([
                ht_testResult(v3, 'Hello 1 2 World')
              ]);
            }
          `),
      ], '', false);
    });

    it('transpiles template string with multiple lines', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = 1;
              const v2 = 2;
              const v3 = \`Hello \${v} \${v2}
              World\`;
              ht_return([
                // @ts-expect-error
                ht_testResult(v3 === 'Hello 1 2\\nWorld', true)
              ]);
            }
          `),
      ], '', false);
    });

  });
});