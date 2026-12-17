import { it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

it('preserves TypeScript remainder for positive int32 operands and the general fallback', async () => {
  const inputs = [
    [0, 1], [5, 7], [16, 4], [17, 4], [16777217, 2], [2147483647, 3],
    [2147483647, 2147483646], [2147483647, 2147483647], [0, 2147483647],
    [-11, 3], [11, -3], [-11, -3], [5.5, 2], [11, 2.5], [11, 2147483647],
    [4294967297, 4294967296],
  ];
  const cases = inputs.map(([a, b]) =>
    `ht_testResult(remainderOf(${a}, ${b}), ${a % b}, '${a} % ${b}')`
  );
  await transpileAndRunBrs([
    new HsTestFile('source/main.ts', `// hs:no-module
declare function hs_remainder(a: any, b: any): any;
function remainderOf(a: number, b: number) {
  return a % b;
}
function _main() {
  ht_return([
    ${cases.join(',\n    ')},
    ht_testResult(remainderOf(1797462000, 2147483647) * 2, 3594924000, 'preserve double width for chained math'),
    ht_testResult(remainderOf(11, 0), 'NaN', 'zero divisor'),
    ht_testResult(hs_remainder('17', '4'), 1, 'numeric strings'),
    ht_testResult(hs_remainder('x', 4), 'NaN', 'invalid number'),
    ht_testResult(hs_remainder(true, 4), 1, 'boolean'),
    ht_testResult(hs_remainder(undefined, 4), 0, 'undefined'),
  ]);
}`),
  ]);
});
