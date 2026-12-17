import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('UnaryOperatorOnInvalidType diagnostic', async () => {
  it('emits diagnostic for unary minus on string type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const str: string = "hello";
  const result = -str; // should emit diagnostic
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], /UnaryOperatorOnInvalidType.*-/);
  });

  it('emits diagnostic for unary minus on boolean type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const bool: boolean = true;
  const result = -bool; // should emit diagnostic
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], /UnaryOperatorOnInvalidType.*-/);
  });

  it('does not emit diagnostic for unary minus on number type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const num: number = 42;
  const result = -num; // should NOT emit diagnostic
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], [], false); // expect no errors
  });

  it('does not emit diagnostic for logical not on string type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const str: string = "hello";
  const result = !str; // should NOT emit diagnostic (falls back to truthy coercion)
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], [], false); // expect no errors
  });

  it('does not emit diagnostic for logical not on number type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const num: number = 42;
  const result = !num; // should NOT emit diagnostic (falls back to truthy coercion)
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], [], false); // expect no errors
  });

  it('does not emit diagnostic for bitwise not on any type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const str: string = "hello";
  const result = ~str; // should NOT emit diagnostic (falls back to boolean coercion)
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], [], false); // expect no errors
  });
});
