import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('hs:no-module top-level runtime diagnostics', () => {
  it('emits HS-1133 for top-level initialized constants in no-module files', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        const ROKU_GAME_SCREEN_WIDTH = 1920;
        function _main() {
          ht_return([ht_testResult(true, true)]);
        }
      `),
    ], /TopLevelRuntimeInNoModule|HS-1133/);
  });

  it('emits HS-1133 for top-level expression statements in no-module files', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        setup();
        function setup() {}
        function _main() {
          ht_return([ht_testResult(true, true)]);
        }
      `),
    ], /TopLevelRuntimeInNoModule|HS-1133/);
  });

  it('allows declarations that transpile to file-scope BrightScript functions', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function helper() {
          return true;
        }
        class RuntimeScreen {
          value() {
            return true;
          }
        }
        function _main() {
          ht_return([ht_testResult(helper(), true)]);
        }
      `),
    ]);
  });

  it('allows empty statements from trailing semicolons after declarations', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function helper() {
          return true;
        };
        function _main() {
          ht_return([ht_testResult(helper(), true)]);
        };
      `),
    ]);
  });

  it('allows top-level hs_native_roku declarations in no-module files', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        hs_native_roku(\`
          function onKeyEvent(key as string, pressed as boolean) as boolean
            return true
          end function
        \`);
        function _main() {
          ht_return([ht_testResult(true, true)]);
        }
      `),
    ]);
  });
});
