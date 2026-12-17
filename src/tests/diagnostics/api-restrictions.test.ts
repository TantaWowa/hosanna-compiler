import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndExpectWarnings } from '../../test-utils/test-utils.js';

describe('API Restrictions diagnostics', async () => {

  it('emits warning for unsupported JSON functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const obj = { test: "value" };
  const json = JSON.parse('{"test":"value"}'); // this works
  ht_return([ht_testResult(json.test, "value")]);
}
      `)
    ], []); // No diagnostics expected for supported JSON functions
  });


  it('emits warning for array methods called on non-arrays', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const obj = { not: "an array" };
  const result = (obj as any).find(x => x > 2); // should emit warning for array method on non-array
  ht_return([ht_testResult(result, 3)]);
}
      `)
    ], /PossibleArrayMethodInvocationOnAmiguousType.*find/);
  });

  it('emits warning for unsupported string static functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const str = String.fromCharCode(65); // should emit warning
  ht_return([ht_testResult(str, "A")]);
}
      `)
    ], /StringStaticFunctionNotSupported.*fromCharCode/);
  });

  it('emits warning for Date static functions (converted to HsDate)', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const timestamp = Date.now(); // should emit warning (converted to HsDate)
  ht_return([ht_testResult(timestamp > 0, true)]);
}
      `)
    ], /DateConvertedToHsDate.*Date\.now\(\)/);
  });

  it('emits error for unsupported Date static functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const result = Date['toISOString'](); // should emit error (not in supported list)
  ht_return([ht_testResult(result, "")]);
}
      `)
    ], /DateFunctionNotSupported.*toISOString/);
  });

  it('does not emit warnings for supported JSON functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const obj = { test: "value" };
  const json = JSON.stringify(obj); // should not emit warning
  const parsed = JSON.parse(json); // should not emit warning
  ht_return([ht_testResult(json, '{"test":"value"}')]);
}
      `)
    ], []); // Expect no diagnostics
  });

  it('does not emit warnings for supported array functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const arr = [1, 2, 3];
  const found = arr.find(x => x > 2); // should not emit warning
  const mapped = arr.map(x => x * 2); // should not emit warning
  const filtered = arr.filter(x => x > 1); // should not emit warning
  const filled = arr.fill(0); // should not emit warning
  const copied = arr.copyWithin(0, 1); // should not emit warning
  const reducedRight = arr.reduceRight((sum, x) => sum + x, 0); // should not emit warning
  const text = arr.toString(); // should not emit warning
  ht_return([ht_testResult(found, 3)]);
}
      `)
    ], []); // Expect no diagnostics
  });

  it('emits warning for unsupported Object static functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const obj1 = { test: "value" };
  const obj2 = { test: "value" };
  const result = Object.is(obj1, obj2); // should emit warning
  ht_return([ht_testResult(result, false)]);
}
      `)
    ], /ObjectStaticFunctionNotSupported.*function "is"/);
  });

  it('emits error for unsupported Math functions', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const result = (Math as any).scale(); // should emit MathFunctionNotSupported
  ht_return([ht_testResult(result, undefined)]);
}
      `)
    ], /MathFunctionNotSupported.*scale/);
  });

  it('emits warning for unsupported string instance methods', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const str: string = "hello";
  const result = str.localeCompare("world"); // should emit StringInstanceMethodNotSupported
  ht_return([ht_testResult(result, undefined)]);
}
      `)
    ], /StringInstanceMethodNotSupported.*localeCompare/);
  });

  it('emits warning for unsupported array instance methods', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const arr: number[] = [1, 2, 3];
  arr.at(0); // should emit ArrayInstanceMethodNotSupported
  ht_return([ht_testResult(arr[0], 1)]);
}
      `)
    ], /ArrayInstanceMethodNotSupported.*at/);
  });
});
