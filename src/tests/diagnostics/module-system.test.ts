import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Module System diagnostics', async () => {

  it('emits error for export aliasing', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
export const originalName = "test";
export { originalName as aliasedName }; // should emit error
      `),
      new HsTestFile('source/user.ts', `
// hs:no-module
import { aliasedName } from './main';

function _main(){
  ht_return([ht_testResult(aliasedName, "test")]);
}
      `)
    ], /NoExportAliasing/);
  });

  it('emits error for module declaration', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
module MyModule { // should emit error
  export const value = "test";
}

// hs:no-module
function _main(){
  ht_return([ht_testResult(true, true)]);
}
      `)
    ], /TypeScript namespaces are not supported\./);
  });

  it('emits error for TypeScript module block', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
namespace MyNamespace { // should emit error
  export const value = "test";
}

// hs:no-module
function _main(){
  ht_return([ht_testResult(true, true)]);
}
      `)
    ], /TypeScript namespaces are not supported\./);
  });
});
