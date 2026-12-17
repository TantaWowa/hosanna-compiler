import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('Type usages of Date', async () => {
  it('emits an error when using Date as a variable type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
         function _main() {
           let d: Date;
         }`)
    ], /.*DateTypeNotSupported.*/);
  });

  it('emits an error when using Date as a parameter type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
         function f(d: Date) {}
         function _main() {
           f(undefined as any);
         }`)
    ], /.*DateTypeNotSupported.*/);
  });
});


