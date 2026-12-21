import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('JavaScript 32-bit bitwise operations', () => {
  it('preserves the low bits of wide integers and coerces non-integer operands', async () => {
    const inputs = [
      0xff102030, 0x7fffffff, -0x80000000, 0xffffffff, 0x100000000, -0x100000001,
      1700000000123, Number.MAX_SAFE_INTEGER, -3.75, 1.9, true, false, undefined,
      '', 'xyz', '17', '-4294967297', '4279246896',
    ];
    const cases = inputs.map(value => {
      const x = Number(value);
      const expected = [x & 255, 255 & x, x | 4096, x ^ 0x12345678, ~x, x | 0, x >>> 0];
      return `ht_testResult(bits(${JSON.stringify(value)}), ${JSON.stringify(expected)}, 'bits ${value}')`;
    });
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function bits(value: number | string | boolean | undefined) {
  const x = value as number;
  return [x & 255, 255 & x, x | 4096, x ^ 0x12345678, ~x, x | 0, x >>> 0];
}
function _main() {
  const color = 0xff102030;
  ht_return([
    ht_testResult(color & 255, 48, 'low byte'),
    ht_testResult((0x7fffffff | 0) + 1, 2147483648, 'subsequent arithmetic does not wrap'),
    ht_testResult((0xffffffff >>> 0) + 1, 4294967296, 'unsigned result does not narrow'),
    ${cases.join(',\n    ')}
  ]);
}`),
    ]);
  });

  it('reduces wide fractional and exponential literals, including inlined constants', async () => {
    const values = [4294967295.75, -4294967297.75, 2 ** 63 + 4096, -(2 ** 63) - 4096, 1e24, 1e100];
    const expected = values.map(n => [n | 0, n >>> 0]);
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/constants.ts', `
export const WIDE = 4294967295.75;
export const HUGE = 1e24;
`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { WIDE, HUGE } from './constants';
function _main() {
  const results: number[][] = [];
  for (const value of ${JSON.stringify(values)}) {
    results.push([value | 0, value >>> 0]);
  }
  ht_return([
    ht_testResult(results, ${JSON.stringify(expected)}, 'Double conversions'),
    ht_testResult(WIDE & 255, 255, 'inlined fraction'),
    ht_testResult(HUGE >>> 0, ${1e24 >>> 0}, 'inlined exponent')
  ]);
}`),
    ]);
    const main = suite.files.find(file => file.path === 'source/main.brs')?.contents;
    expect(main).toContain('hs_bitwise_and(4294967295.75#, 255)');
    expect(main).toContain('hs_unsigned_right_shift(1D+24, 0)');
  });

  it('masks shift counts and preserves the sign only for arithmetic right shifts', async () => {
    const pairs = [
      [0xff102030, 8], [-1, 0], [-3, 1], [-0x80000000, 31], [0xffffffff, 1],
      [0x100000001, -1], [-0x100000001, 32], [0x7fffffff, 33], [3.75, 1.9],
      [-3.75, -1.9], [0x7fffffff, 31], [-2147483647, 0], [1, 0x10000001f], [1700000000123, 0xff102030],
    ];
    const cases = pairs.map(([x, n]) => {
      const expected = [x << n, x >> n, x >>> n];
      return `ht_testResult(shifts(${x}, ${n}), ${JSON.stringify(expected)}, 'shift ${x} by ${n}')`;
    });
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function shifts(x: number, n: number) {
  return [x << n, x >> n, x >>> n];
}
function _main() {
  let a = 0xffffffff;
  let b = 1;
  let c = 0xffffffff;
  a >>= 33;
  b <<= -1;
  c >>>= 31;
  ht_return([
    ht_testResult([a, b, c], [-1, -2147483648, 1], 'compound shifts'),
    ${cases.join(',\n    ')}
  ]);
}`),
    ]);
  });
});
