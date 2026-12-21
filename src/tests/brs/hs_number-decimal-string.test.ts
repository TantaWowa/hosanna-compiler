import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

const SG_API_FILE = new HsTestFile('source/sg-api.ts', `export type roLongInteger = number;`);

describe('Number() decimal integer string conversion (hs_Number)', () => {
  it('reproduces and matches TypeScript for the 13-digit millisecond timestamp ticket example', async () => {
    function asMillisTs(value: string) {
      return Number(value) || 0;
    }
    function sampleTs() {
      return asMillisTs('1700000000123');
    }

    const expected = sampleTs();
    expect(expected).toBe(1700000000123);

    const suite = await transpileAndRunBrs([
      SG_API_FILE,
      new HsTestFile(
        'source/millis.ts',
        `export function asMillis(value: string) {
  return Number(value) || 0;
}
export function sample() {
  return asMillis("1700000000123");
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { roLongInteger } from './sg-api';
import { asMillis, sample } from './millis';

function _main() {
  const s = sample();
  const expectedLong = 1700000000123 as roLongInteger;
  const neg = asMillis("-1700000000123");
  const diff = s - asMillis("1700000000000");
  const cancelled = s + neg;
  ht_return([
    ht_testResult(String(s), "${String(expected)}", 'sample() decimal string matches TS'),
    ht_testResult(s === expectedLong, true, 'sample() equals 1700000000123'),
    ht_testResult(Number.isInteger(s), true, 'sample() is integer'),
    ht_testResult(String(neg), "${String(asMillisTs('-1700000000123'))}", 'negative timestamp matches TS'),
    ht_testResult(diff, 123, 'timestamp subtraction preserves low digits'),
    ht_testResult(cancelled, 0, 'positive + negative timestamp cancels to 0'),
  ]);
}
`
      ),
    ]);

    const millisBrs = getBrsFile(suite.files, 'source/millis.brs');
    expect(millisBrs).toContain('hs_Number(value)');

    // Verify opt-in async builds also emit the fixed hs_Number helper.
    const asyncSuite = await transpileAndRunBrs(
      [
        SG_API_FILE,
        new HsTestFile(
          'source/millis.ts',
          `export function asMillis(value: string) {
  return Number(value) || 0;
}
export function sample() {
  return asMillis("1700000000123");
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { asMillis, sample } from './millis';

function _main() {
  ht_return([
    ht_testResult(String(sample()), "${String(expected)}", 'opt-in async build sample() matches TS'),
    ht_testResult(String(asMillis("-1700000000123")), "${String(asMillisTs('-1700000000123'))}", 'opt-in async build negative timestamp matches TS'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { transpileOptions: { enableAsyncAwait: true } }
    );
    expect(getBrsFile(asyncSuite.files, 'source/millis.brs')).toContain('hs_Number(value)');
  });

  it('preserves exact values across signed 32-bit boundaries, negative timestamps, and JS safe integer limits', async () => {
    const cases: Array<{ input: string; label: string }> = [
      { input: '2147483646', label: 'INT32_MAX - 1' },
      { input: '2147483647', label: 'INT32_MAX' },
      { input: '2147483648', label: 'INT32_MAX + 1' },
      { input: '-2147483647', label: 'INT32_MIN + 1' },
      { input: '-2147483648', label: 'INT32_MIN' },
      { input: '-2147483649', label: 'INT32_MIN - 1' },
      { input: '1700000000123', label: 'positive 13-digit timestamp' },
      { input: '-1700000000123', label: 'negative 13-digit timestamp' },
      { input: '  1700000000123  ', label: 'whitespace-padded timestamp' },
      { input: '\t-1700000000123\n', label: 'tab/newline-padded negative timestamp' },
      { input: '+1700000000123', label: 'plus-prefixed timestamp' },
      { input: '0001700000000123', label: 'leading-zero timestamp' },
      { input: '-0002147483649', label: 'leading-zero INT32_MIN - 1' },
      { input: '0002147483647', label: 'leading-zero INT32_MAX' },
      { input: '-0002147483648', label: 'leading-zero INT32_MIN' },
      { input: '9007199254740991', label: 'Number.MAX_SAFE_INTEGER' },
      { input: '-9007199254740991', label: 'Number.MIN_SAFE_INTEGER' },
      { input: '8640000000000000', label: 'max JS Date timestamp' },
      { input: '-8640000000000000', label: 'min JS Date timestamp' },
    ];

    const tsExpected = cases.map(({ input, label }) => ({
      input,
      label,
      expectedStr: String(Number(input)),
      expectedIsInt: Number.isInteger(Number(input)),
    }));

    const checksCode = tsExpected
      .map(
        ({ input, label, expectedStr, expectedIsInt }, idx) => `
          const v${idx} = Number(${JSON.stringify(input)}) || 0;
          results.push(ht_testResult(String(v${idx}), ${JSON.stringify(expectedStr)}, ${JSON.stringify(label)}));
          results.push(ht_testResult(Number.isInteger(v${idx}), ${expectedIsInt}, ${JSON.stringify(`${label} isInteger`)}));
        `
      )
      .join('\n');

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const results: any[] = [];
  ${checksCode}
  const stepUp = (Number("2147483648") || 0) - (Number("2147483647") || 0);
  const stepDown = (Number("-2147483648") || 0) - (Number("-2147483649") || 0);
  const maxSafeDiff = (Number("9007199254740991") || 0) - (Number("9007199254740990") || 0);
  const minSafeDiff = (Number("-9007199254740990") || 0) - (Number("-9007199254740991") || 0);
  results.push(ht_testResult(stepUp, 1, 'INT32_MAX + 1 - INT32_MAX = 1'));
  results.push(ht_testResult(stepDown, 1, 'INT32_MIN - (INT32_MIN - 1) = 1'));
  results.push(ht_testResult(maxSafeDiff, 1, 'MAX_SAFE_INTEGER precision to last bit'));
  results.push(ht_testResult(minSafeDiff, 1, 'MIN_SAFE_INTEGER precision to last bit'));
  ht_return(results);
}
`
      ),
    ]);
  });

  it('keeps ordinary small integers, decimal values, whitespace, and invalid inputs working', async () => {
    const validCases: Array<{ input: string; label: string }> = [
      { input: '0', label: 'zero' },
      { input: '-0', label: 'negative zero' },
      { input: '+0', label: 'positive zero' },
      { input: '00000000000', label: 'many zeros' },
      { input: '-00000000000', label: 'negative many zeros' },
      { input: '42', label: 'small positive int' },
      { input: '-42', label: 'small negative int' },
      { input: '+42', label: 'plus-prefixed small int' },
      { input: '000000000042', label: 'leading-zero small int' },
      { input: '  42  ', label: 'whitespace-padded small int' },
      { input: '', label: 'empty string -> 0' },
      { input: '   ', label: 'spaces-only string -> 0' },
      { input: '\t\n', label: 'tab/newline string -> 0' },
      { input: '2.5', label: 'positive decimal' },
      { input: '-3.5', label: 'negative decimal' },
      { input: '  2.5  ', label: 'whitespace-padded decimal' },
      { input: '.5', label: 'leading-dot decimal' },
      { input: '5.', label: 'trailing-dot decimal' },
      { input: '1e5', label: 'scientific notation integer' },
      { input: '-1e5', label: 'negative scientific notation integer' },
    ];

    const invalidCases: Array<{ input: string; label: string }> = [
      { input: 'abc', label: 'alpha string' },
      { input: '1700000000123abc', label: 'trailing alpha on timestamp' },
      { input: '12 34', label: 'embedded space' },
      { input: '+', label: 'lone plus' },
      { input: '-', label: 'lone minus' },
      { input: '--1', label: 'double sign' },
      { input: '1.2.3', label: 'multiple dots' },
      { input: 'NaN', label: 'NaN text' },
    ];

    const validChecks = validCases
      .map(({ input, label }, idx) => {
        const expected = Number(input);
        return `
          const ok${idx} = Number(${JSON.stringify(input)}) ?? -999;
          results.push(ht_testResult(ok${idx}, ${expected}, ${JSON.stringify(label)}));
        `;
      })
      .join('\n');

    const invalidChecks = invalidCases
      .map(
        ({ input, label }, idx) => `
          const isBad${idx} = Number.isNaN(Number(${JSON.stringify(input)}));
          const fallback${idx} = Number(${JSON.stringify(input)}) || 0;
          results.push(ht_testResult(isBad${idx}, ${Number.isNaN(Number(input))}, ${JSON.stringify(`${label} isNaN`)}));
          results.push(ht_testResult(fallback${idx}, ${Number(input) || 0}, ${JSON.stringify(`${label} || 0`)}));
        `
      )
      .join('\n');

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const results: any[] = [];
  ${validChecks}
  ${invalidChecks}
  ht_return(results);
}
`
      ),
    ]);
  });

  it('keeps 32-bit integers as Integer, promotes wider integers to LongInteger, and falls back to Double beyond INT64_MAX', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
declare function hs_Number(v: any): any;
declare function hs_isLong(v: any): boolean;
declare function hs_isDouble(v: any): boolean;

function _main() {
  const overInt64Pos = hs_Number('10000000000000000000');
  const overInt64Neg = hs_Number('-10000000000000000000');
  ht_return([
    ht_testResult(hs_isLong(hs_Number('42')), false, '42 stays Integer'),
    ht_testResult(hs_isLong(hs_Number('000000000042')), false, 'leading-zero 42 stays Integer'),
    ht_testResult(hs_isLong(hs_Number('2147483647')), false, 'INT32_MAX stays Integer'),
    ht_testResult(hs_isLong(hs_Number('-2147483648')), false, 'INT32_MIN stays Integer'),
    ht_testResult(hs_isLong(hs_Number('2147483648')), true, 'INT32_MAX + 1 promotes to LongInteger'),
    ht_testResult(hs_isLong(hs_Number('-2147483649')), true, 'INT32_MIN - 1 promotes to LongInteger'),
    ht_testResult(hs_isLong(hs_Number('1700000000123')), true, 'timestamp promotes to LongInteger'),
    ht_testResult(hs_isLong(hs_Number('-1700000000123')), true, 'negative timestamp promotes to LongInteger'),
    ht_testResult(hs_isLong(hs_Number('9007199254740991')), true, 'MAX_SAFE_INTEGER promotes to LongInteger'),
    ht_testResult(hs_isDouble(overInt64Pos), true, 'beyond INT64_MAX falls back to Double'),
    // hs:disable-next-line HS-1163
    ht_testResult(overInt64Pos > 0, true, 'beyond INT64_MAX stays positive'),
    ht_testResult(hs_isDouble(overInt64Neg), true, 'negative beyond INT64_MAX falls back to Double'),
    // hs:disable-next-line HS-1163
    ht_testResult(overInt64Neg < 0, true, 'negative beyond INT64_MAX stays negative'),
  ]);
}
`
      ),
    ]);
  });
});
