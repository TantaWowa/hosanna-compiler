import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('AsyncFunctionPointer - diagnostics', () => {
  it('emits HS-1094 for inline arrow in AsyncFunctionPointer slot', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module

        interface Payload { func: AsyncFunctionPointer; }

        function _main() {
          const p: Payload = { func: (x: number) => x };
        }
      `)
    ], [/AsyncFunctionPointerMustBeExported/]);
  });
});


