import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Core Language Restrictions diagnostics', async () => {

  it('emits warning for Infinity usage', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const inf = Infinity; // should emit warning
  ht_return([ht_testResult(inf, 2147483647)]);
}
      `)
    ], /InfinityNotSupported/);
  });

  it('emits error for NaN keyword usage', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const nan = NaN; // should emit error
  ht_return([ht_testResult(nan, nan)]);
}
      `)
    ], undefined, false, /NaN/);
  });

  it('emits error for update expression operators on non-numeric types', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  let str: any = "hello";
  str++; // should emit error
  ht_return([ht_testResult(str, "test")]);
}
      `)
    ], /UnsupportedUpdateExpressionOperator/);
  });

  it('accepts local variable named "m" without colliding with Roku this', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const m = 5;
  ht_return([ht_testResult(m, 5)]);
}
      `)
    ]);
  });

  it('accepts function parameter named "m" without colliding with Roku this', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function echoM(m: number) {
  return m;
}
function _main() {
  ht_return([ht_testResult(echoM(5), 5)]);
}
      `)
    ]);
  });

  it('emits error for reserved word "m" as function name', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function m() { // should emit error - m is reserved in Roku (this in JS)
  return 5;
}
      `)
    ], /BrightscriptReservedWord/);
  });
});
