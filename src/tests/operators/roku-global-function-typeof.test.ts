import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Roku global function typeof diagnostics', () => {
  it('emits HS-1124 for typeof GetGlobalAA guard', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          if (typeof GetGlobalAA !== "function") {
            return [];
          }
          ht_return([ht_testResult(true, true)]);
        }
      `),
    ], /TypeofRokuGlobalFunction|HS-1124/);
  });

  it('emits HS-1124 for typeof CreateObject aliases with the same global name', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const CreateObject = (globalThis as any).CreateObject;
          if (typeof CreateObject === "function") {
            ht_return([ht_testResult(true, true)]);
          }
          ht_return([ht_testResult(false, true)]);
        }
      `),
    ], /TypeofRokuGlobalFunction|HS-1124/);
  });

  it('emits HS-1124 for globalThis member access', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          if (typeof (globalThis as any).GetGlobalAA === "function") {
            ht_return([ht_testResult(true, true)]);
          }
          ht_return([ht_testResult(false, true)]);
        }
      `),
    ], /TypeofRokuGlobalFunction|HS-1124/);
  });

  it('does not emit HS-1124 for ordinary callback guards', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const callback = () => true;
          const isFunction = typeof callback === "function";
          ht_return([ht_testResult(isFunction, true)]);
        }
      `),
    ]);
  });

  it('does not emit HS-1124 for object properties with the same name', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const obj = {
            GetGlobalAA: () => true
          };
          const isFunction = typeof obj.GetGlobalAA === "function";
          ht_return([ht_testResult(isFunction, true)]);
        }
      `),
    ]);
  });
});
