import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

const SG_API_FILE = new HsTestFile(
  'source/sg-api.ts',
  `export type roLongInteger = number & { __brand: 'roLongInteger' };`
);

describe('epoch multiplication 32-bit overflow prevention on Roku', () => {
  it('reproduces and matches TypeScript for millis(epoch) and runSample() in both operand orders', async () => {
    const millisTs = (epoch: number) => epoch * 1000;
    const millisLeftTs = (epoch: number) => 1000 * epoch;
    const runSampleTs = () => millisTs(1797462000);

    expect(runSampleTs()).toBe(1797462000000);

    const epochSource = new HsTestFile(
      'source/epoch.ts',
      `export function millis(epoch: number) { return epoch * 1000; }
export function millisLeft(epoch: number) { return 1000 * epoch; }
export function millisNegMul(epoch: number) { return epoch * -1000; }
export function millisNegMulLeft(epoch: number) { return -1000 * epoch; }
export function runSample() { return millis(1797462000); }
`
    );

    const mainSource = new HsTestFile(
      'source/main.ts',
      `// hs:no-module
import { millis, millisLeft, millisNegMul, millisNegMulLeft, runSample } from './epoch';

function _main() {
  // Dynamic 32-bit Integer inputs (via Number() and 9-digit int addition) reproduce
  // Roku 4850X 32-bit Integer * Integer overflow (-2129297024) inside brs-engine.
  const dynPos = Number("1797462000") || 0;
  const dynNeg = Number("-1797462000") || 0;
  const computedPos = 900000000 + 897462000;
  const maxInt32 = Number("2147483647") || 0;
  const minInt32Plus1 = Number("-2147483647") || 0;

  ht_return([
    ht_testResult(String(runSample()), "${String(runSampleTs())}", 'runSample() literal matches TS'),
    ht_testResult(String(millis(dynPos)), "${String(millisTs(1797462000))}", 'dynamic positive Integer * 1000 matches TS'),
    ht_testResult(String(millisLeft(dynPos)), "${String(millisLeftTs(1797462000))}", '1000 * dynamic positive Integer matches TS'),
    ht_testResult(String(millis(computedPos)), "${String(millisTs(1797462000))}", 'computed positive Integer * 1000 matches TS'),
    ht_testResult(String(millis(dynNeg)), "${String(millisTs(-1797462000))}", 'dynamic negative Integer * 1000 matches TS'),
    ht_testResult(String(millisLeft(dynNeg)), "${String(millisLeftTs(-1797462000))}", '1000 * dynamic negative Integer matches TS'),
    ht_testResult(String(millis(maxInt32)), "${String(millisTs(2147483647))}", 'INT32_MAX * 1000 matches TS'),
    ht_testResult(String(millisLeft(minInt32Plus1)), "${String(millisLeftTs(-2147483647))}", '1000 * -INT32_MAX matches TS'),
    ht_testResult(String(millisNegMul(dynPos)), "${String(1797462000 * -1000)}", 'dynamic positive Integer * -1000 matches TS'),
    ht_testResult(String(millisNegMulLeft(dynNeg)), "${String(-1000 * -1797462000)}", '-1000 * dynamic negative Integer matches TS'),
    ht_testResult(Number.isInteger(millis(dynPos)), true, 'integer epoch * 1000 remains integer'),
    ht_testResult(Number.isInteger(millisLeft(dynNeg)), true, '1000 * negative integer epoch remains integer'),
  ]);
}
`
    );

    const suite = await transpileAndRunBrs([epochSource, mainSource]);
    const epochBrs = getBrsFile(suite.files, 'source/epoch.brs');

    // Assert emitted BrightScript widens the literal so physical Roku avoids 32-bit wrap.
    expect(epochBrs).toMatch(/return epoch \* 1000&/);
    expect(epochBrs).toMatch(/return 1000& \* epoch/);
    expect(epochBrs).toMatch(/return epoch \* -1000&/);
    expect(epochBrs).toMatch(/return -1000& \* epoch/);
  });

  it('preserves fractional seconds in both operand orders', async () => {
    const cases: Array<{ label: string; value: number }> = [
      { label: 'large positive half-second', value: 1797462000.5 },
      { label: 'large negative half-second', value: -1797462000.5 },
      { label: 'large positive quarter-second', value: 1797462000.25 },
      { label: 'small positive fractional', value: 1.5 },
      { label: 'small negative fractional', value: -1.5 },
      { label: 'sub-second positive', value: 0.25 },
      { label: 'sub-second negative', value: -0.25 },
      { label: 'zero', value: 0 },
      { label: 'small positive integer', value: 42 },
      { label: 'small negative integer', value: -42 },
    ];

    const assertions = cases.flatMap(({ label, value }) => {
      const expectedRight = value * 1000;
      const expectedLeft = 1000 * value;
      return [
        `ht_testResult(millis(${value}), ${expectedRight}, '${label} (epoch * 1000)')`,
        `ht_testResult(millisLeft(${value}), ${expectedLeft}, '${label} (1000 * epoch)')`,
      ];
    });

    await transpileAndRunBrs([
      new HsTestFile(
        'source/epoch.ts',
        `export function millis(epoch: number) { return epoch * 1000; }
export function millisLeft(epoch: number) { return 1000 * epoch; }
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { millis, millisLeft } from './epoch';

function _main() {
  ht_return([
    ${assertions.join(',\n    ')}
  ]);
}
`
      ),
    ]);
  });

  it('handles parenthesized, separator, scientific, module-const, compound *=, time scales, and constant-overflow multiplications', async () => {
    const suite = await transpileAndRunBrs([
      SG_API_FILE,
      new HsTestFile(
        'source/scales.ts',
        `import { roLongInteger } from './sg-api';
const MS_PER_SECOND = 1000;

export function millisParen(epoch: number) { return epoch * (1000); }
export function millisParenLeft(epoch: number) { return (1000) * epoch; }
export function millisSep(epoch: number) { return epoch * 1_000; }
export function millisSci(epoch: number) { return epoch * 1e3; }
export function millisConst(epoch: number) { return epoch * MS_PER_SECOND; }
export function millisCompound(epoch: number) {
  let ms = epoch;
  ms *= 1000;
  return ms;
}
export function daysToMillis(days: number) { return days * 86400000; }
export function constOverflow() { return 1797462000 * 1000; }
export function alreadyLong(epoch: number) { return epoch * (1000 as roLongInteger); }
// hs:disable-next-line HS-1163
export function anyEpoch(epoch: any) { return epoch * 1000; }
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  millisParen,
  millisParenLeft,
  millisSep,
  millisSci,
  millisConst,
  millisCompound,
  daysToMillis,
  constOverflow,
  alreadyLong,
  anyEpoch,
} from './scales';

function _main() {
  const dynEpoch = Number("1797462000") || 0;
  const thirtyDays = Number("30") || 0;
  ht_return([
    ht_testResult(String(millisParen(dynEpoch)), "${String(1797462000 * 1000)}", 'parenthesized right'),
    ht_testResult(String(millisParenLeft(dynEpoch)), "${String(1000 * 1797462000)}", 'parenthesized left'),
    ht_testResult(String(millisSep(dynEpoch)), "${String(1797462000 * 1_000)}", 'numeric separator'),
    ht_testResult(String(millisSci(dynEpoch)), "${String(1797462000 * 1e3)}", 'scientific literal'),
    ht_testResult(String(millisConst(dynEpoch)), "${String(1797462000 * 1000)}", 'inlined module const'),
    ht_testResult(String(millisCompound(dynEpoch)), "${String(1797462000 * 1000)}", 'compound *='),
    ht_testResult(String(daysToMillis(thirtyDays)), "${String(30 * 86400000)}", 'days * 86400000 avoids 32-bit overflow'),
    ht_testResult(String(constOverflow()), "${String(1797462000 * 1000)}", 'constant-by-constant overflow widens'),
    ht_testResult(String(alreadyLong(dynEpoch)), "${String(1797462000 * 1000)}", 'explicit roLongInteger does not double &'),
    ht_testResult(String(anyEpoch(dynEpoch)), "${String(1797462000 * 1000)}", 'any * 1000 widens'),
  ]);
}
`
      ),
    ]);

    const scalesBrs = getBrsFile(suite.files, 'source/scales.brs');
    expect(scalesBrs).toContain('epoch * (1000&)');
    expect(scalesBrs).toContain('(1000&) * epoch');
    expect(scalesBrs).toContain('ms *= 1000&');
    expect(scalesBrs).toContain('days * 86400000&');
    expect(scalesBrs).not.toContain('&&');
    expect(scalesBrs).not.toContain('(1000)&');
  });

  it('preserves ordinary small numbers, decimals, non-multiply operators, and dynamic*dynamic without blanket widening', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/ordinary.ts',
        `export function doubleIt(x: number) { return x * 2; }
export function scaleSmall(x: number) { return 60 * x; }
export function scaleHundred(x: number) { return x * 100; }
export function scaleDecimal(x: number) { return x * 1.5; }
export function scaleLargeDecimal(x: number) { return x * 1000.5; }
export function mulDynamic(a: number, b: number) { return a * b; }
export function addThousand(x: number) { return x + 1000; }
export function subThousand(x: number) { return x - 1000; }
export function divThousand(x: number) { return x / 1000; }
export function smallConstProduct() { return 5 * 1000; }
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  doubleIt,
  scaleSmall,
  scaleHundred,
  scaleDecimal,
  scaleLargeDecimal,
  mulDynamic,
  addThousand,
  subThousand,
  divThousand,
  smallConstProduct,
} from './ordinary';

function _main() {
  const arr = [10, 20, 30, 40, 50];
  ht_return([
    ht_testResult(doubleIt(7), 14, 'small * 2'),
    ht_testResult(arr[doubleIt(2)], 50, 'small multiplication stays 32-bit Integer for array indexing'),
    ht_testResult(scaleSmall(3), 180, '60 * x'),
    ht_testResult(scaleHundred(4), 400, 'x * 100'),
    ht_testResult(scaleDecimal(4), 6, 'x * 1.5'),
    ht_testResult(scaleLargeDecimal(2), 2001, 'x * 1000.5'),
    ht_testResult(mulDynamic(6, 7), 42, 'dynamic a * b'),
    ht_testResult(addThousand(25), 1025, 'x + 1000'),
    ht_testResult(subThousand(1025), 25, 'x - 1000'),
    ht_testResult(divThousand(2500), 2.5, 'x / 1000'),
    ht_testResult(smallConstProduct(), 5000, '5 * 1000'),
  ]);
}
`
      ),
    ]);

    const ordinaryBrs = getBrsFile(suite.files, 'source/ordinary.brs');
    expect(ordinaryBrs).not.toContain('&');
    expect(ordinaryBrs).toContain('return x * 2');
    expect(ordinaryBrs).toContain('return 60 * x');
    expect(ordinaryBrs).toContain('return x * 100');
    expect(ordinaryBrs).toContain('return x * 1.5');
    expect(ordinaryBrs).toContain('return x * 1000.5');
    expect(ordinaryBrs).toContain('return a * b');
    expect(ordinaryBrs).toContain('return x + 1000');
    expect(ordinaryBrs).toContain('return x - 1000');
    expect(ordinaryBrs).toContain('return x / 1000');
    expect(ordinaryBrs).toContain('return 5 * 1000');
  });

  it('works identically when opt-in async/await transpilation is enabled', async () => {
    const suite = await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/epoch.ts',
          `export function millis(epoch: number) { return epoch * 1000; }
export function runSample() { return millis(1797462000); }
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { millis, runSample } from './epoch';

function _main() {
  const dynEpoch = Number("1797462000") || 0;
  ht_return([
    ht_testResult(String(runSample()), "1797462000000", 'opt-in async runSample()'),
    ht_testResult(String(millis(dynEpoch)), "1797462000000", 'opt-in async dynamic Integer epoch * 1000'),
    ht_testResult(millis(1797462000.5), 1797462000500, 'opt-in async fractional seconds'),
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

    const epochBrs = getBrsFile(suite.files, 'source/epoch.brs');
    expect(epochBrs).toMatch(/return epoch \* 1000&/);
  });
});
