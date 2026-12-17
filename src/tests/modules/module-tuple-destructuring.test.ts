import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('module-level tuple destructuring', () => {
  it('initializes module bindings once and makes them visible to module functions', async () => {
    let tsInitCalls = 0;
    function tsPair() {
      tsInitCalls += 1;
      return [7, 8] as const;
    }
    const [tsLeft, tsRight] = tsPair();
    const tsTotal = () => tsLeft + tsRight;
    const expectedFirst = tsTotal();
    const expectedSecond = tsTotal();
    const expectedInitCalls = tsInitCalls;

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/pair.ts',
        `let initCalls = 0;

function pair() {
  initCalls = initCalls + 1;
  return [7, 8] as const;
}

const [left, right] = pair();

export function total() {
  return left + right;
}

export function getInitCalls() {
  return initCalls;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { total, getInitCalls } from './pair';

function _main() {
  const first = total();
  const second = total();

  ht_return([
    ht_testResult(first, ${expectedFirst}),
    ht_testResult(second, ${expectedSecond}),
    ht_testResult(getInitCalls(), ${expectedInitCalls})
  ]);
}
`
      ),
    ]);

    const pairBrs = getBrsFile(suite.files, 'source/pair.brs');
    expect(pairBrs).not.toMatch(/m\.\s+hs_tmp_/);
    expect(pairBrs).toMatch(/m(?:\.left|\["left"\])\s*=\s*hs_tmp_\d+\[0\]/);
    expect(pairBrs).toMatch(/m(?:\.right|\["right"\])\s*=\s*hs_tmp_\d+\[1\]/);
  });

  it('supports a module-level tuple of callable values and ordinary function-local destructuring', async () => {
    function tsCreateSignal(initial: number): [() => number, (updated: number) => void] {
      const cell = { value: initial };
      return [
        () => cell.value,
        (updated: number) => {
          cell.value = updated;
        },
      ];
    }

    const [tsGetCount, tsSetCount] = tsCreateSignal(10);
    const tsBefore = tsGetCount();
    tsSetCount(25);
    const tsAfter = tsGetCount();

    function tsLocalSum() {
      const [a, b] = [3, 4] as const;
      return a + b;
    }

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/signals.ts',
        `function createSignal(initial: number): [() => number, (updated: number) => void] {
  const cell = { value: initial };
  return [
    () => cell.value,
    (updated: number) => {
      cell.value = updated;
    }
  ];
}

const [getCount, setCount] = createSignal(10);

export function readCount() {
  return getCount();
}

export function writeCount(updated: number) {
  setCount(updated);
  return getCount();
}

export function localSum() {
  const [a, b] = [3, 4] as const;
  return a + b;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { readCount, writeCount, localSum } from './signals';

function _main() {
  const before = readCount();
  const after = writeCount(25);

  ht_return([
    ht_testResult(before, ${tsBefore}),
    ht_testResult(after, ${tsAfter}),
    ht_testResult(localSum(), ${tsLocalSum()})
  ]);
}
`
      ),
    ]);

    const signalsBrs = getBrsFile(suite.files, 'source/signals.brs');
    expect(signalsBrs).toMatch(/m(?:\.getCount|\["getCount"\])\s*=\s*hs_tmp_\d+\[0\]/);
    expect(signalsBrs).toMatch(/m(?:\.setCount|\["setCount"\])\s*=\s*hs_tmp_\d+\[1\]/);
    expect(signalsBrs).toMatch(/\ba\s*=\s*hs_tmp_\d+\[0\]/);
    expect(signalsBrs).toMatch(/\bb\s*=\s*hs_tmp_\d+\[1\]/);
    expect(signalsBrs).not.toMatch(/m(?:\.a|\["a"\])\s*=\s*hs_tmp_\d+\[0\]/);
  });

  it('supports exported module-level tuple destructuring, holes, defaults, and rest elements', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/exported.ts',
        `function tupleValues() {
  return [10, 20, 30, 40];
}

export const [first, , third, ...tail] = tupleValues();
const [only, fallback = 99] = [5];

export function summary() {
  return first + third + tail.length + tail[0] + only + fallback;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { first, third, tail, summary } from './exported';

function _main() {
  ht_return([
    ht_testResult(first, 10),
    ht_testResult(third, 30),
    ht_testResult(tail.length, 1),
    ht_testResult(tail[0], 40),
    ht_testResult(summary(), 185)
  ]);
}
`
      ),
    ]);

    const exportedBrs = getBrsFile(suite.files, 'source/exported.brs');
    expect(exportedBrs).toMatch(/m(?:\.first|\["first"\])\s*=\s*hs_tmp_\d+\[0\]/);
    expect(exportedBrs).toMatch(/m(?:\.third|\["third"\])\s*=\s*hs_tmp_\d+\[2\]/);
    expect(exportedBrs).toMatch(/m(?:\.tail|\["tail"\])\s*=\s*hs_array_slice\(hs_tmp_\d+,\s*3\)/);
  });

  it('does not inline literal RHS onto destructured bindings and preserves module-init reads', async () => {
    const [tsFirstChar, tsSecondChar] = 'hi';
    const tsCombined = `${tsFirstChar}:${tsSecondChar}`;

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/chars.ts',
        `const [firstChar, secondChar] = 'hi';
const combined = firstChar + ':' + secondChar;

export function getFirstChar() {
  return firstChar;
}

export function getCombined() {
  return combined;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { getFirstChar, getCombined } from './chars';

function _main() {
  ht_return([
    ht_testResult(getFirstChar(), '${tsFirstChar}'),
    ht_testResult(getCombined(), '${tsCombined}')
  ]);
}
`
      ),
    ]);

    const charsBrs = getBrsFile(suite.files, 'source/chars.brs');
    expect(charsBrs).toMatch(/m\["firstChar"\]\s*=\s*hs_tmp_\d+\[0\]/);
    expect(charsBrs).toMatch(/m\["secondChar"\]\s*=\s*hs_tmp_\d+\[1\]/);
    expect(charsBrs).toMatch(/m\.combined\s*=\s*m\.firstChar\s*\+\s*":"\s*\+\s*m\.secondChar/);
  });
});
