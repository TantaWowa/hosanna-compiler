import { describe, expect, it } from 'vitest';
import { ProgramBuilder } from '../../ProgramBuilder.js';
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

  it('keeps adjacent warnings and suppression separate from Object.is representation errors', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([new HsTestFile('source/main.ts', `export function probe(n: number, a: null | undefined, b: null | undefined) {
  Object.freeze({});
  Object.is(1, 2);
  Object.is(n, 3);
  const x = Object.is(a, b);
  // hs:disable-next-line HS-1051
  const y = Object.is(-n, n);
  // hs:disable-next-line HS-1166
  const z = Object.is(n, 0);
  // hs:disable-next-line HS-1051
  Object.freeze({});
  return Infinity;
}`)]);
      const diagnostics = builder.program.getDiagnostics();
      expect(diagnostics.map(({ code, severity, range: { start, end } }) =>
        [code, severity, start.line, start.character, end.line, end.character])).toEqual([
        ['HS-1166', 1, 5, 12, 5, 27],
        ['HS-1166', 1, 7, 12, 7, 28],
        ['HS-1051', 2, 2, 2, 2, 19],
        ['HS-1038', 2, 12, 9, 12, 17],
      ]);
      expect(diagnostics[0].message).toContain('null and undefined');
      expect(diagnostics[1].message).toContain('+0 and -0');
      expect(diagnostics[2].message).toBe('ObjectStaticFunctionNotSupported: static object function "freeze" is not supported');
    } finally {
      builder.program?.cleanup();
    }
  });

  it.each([
    'const same = Object.is;',
    'const same = (Object.is as typeof Object.is);',
    'const { is: same } = Object;',
  ])('rejects an escaped Object.is function reference in %s', async binding => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `export function probe() { ${binding} return same(1, 1); }`)
    ], /NativeStaticFunctionReferenceNotSupported.*Object\.is/);
  });

  it('rejects a dynamic Object.is comparison against a rounded literal', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', 'export function probe(n: number) { return Object.is(n, 1.00000001); }')
    ], /ObjectIsUnsupported.*precision/);
  });

  it.each([
    ['Number("bad")', /NanReturningFunctionDangerousOnRoku/],
    ['Number.NaN', /NaN keyword is not supported/],
  ] as const)('retains the unsafe number error for Object.is(%s, 1)', async (input, error) => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `export function probe() { return Object.is(${input}, 1); }`)
    ], error);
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
