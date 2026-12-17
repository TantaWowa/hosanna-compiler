import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function runSampleTs(): number[] {
  const text = 'a b a';
  const words = ['a', 'b'];
  return [text.lastIndexOf('a', -1), text.lastIndexOf(''), words.lastIndexOf('a', -3)];
}

function runStringCasesTs(): number[] {
  const text = 'a b a';
  const empty = '';
  const undefPos: number | undefined = undefined;
  return [
    // Omitted and explicit undefined offsets search from the end
    text.lastIndexOf('a'),
    text.lastIndexOf('a', undefPos),
    'ababa'.lastIndexOf('aba'),
    // Explicit negative offsets clamp to 0 (distinguished from omitted)
    text.lastIndexOf('a', -1),
    text.lastIndexOf('b', -1),
    text.lastIndexOf('a', -100),
    text.lastIndexOf('a', -0.5),
    // Empty search string
    text.lastIndexOf(''),
    text.lastIndexOf('', undefPos),
    text.lastIndexOf('', -1),
    text.lastIndexOf('', 0),
    text.lastIndexOf('', 2),
    text.lastIndexOf('', 2.9),
    text.lastIndexOf('', 5),
    text.lastIndexOf('', 99),
    // Empty target string
    empty.lastIndexOf(''),
    empty.lastIndexOf('', -1),
    empty.lastIndexOf('', 0),
    empty.lastIndexOf('', 5),
    empty.lastIndexOf('a'),
    empty.lastIndexOf('a', -1),
    empty.lastIndexOf('a', 5),
    // Missing needle and needle longer than target
    text.lastIndexOf('z'),
    text.lastIndexOf('z', -1),
    text.lastIndexOf('z', 99),
    'a'.lastIndexOf('ab'),
    'a'.lastIndexOf('ab', 10),
    // Start beyond end and multi-character boundaries
    text.lastIndexOf('a', 99),
    text.lastIndexOf('a', 3.9),
    'abc'.lastIndexOf('bc', 2),
    'abc'.lastIndexOf('bc', 99),
    'abc'.lastIndexOf('bc', 0),
  ];
}

function runArrayCasesTs(): number[] {
  const words = ['a', 'b'];
  const repeated = ['a', 'b', 'a'];
  const empty: string[] = [];
  const withUndef: (string | undefined)[] = ['a', undefined, 'b'];
  const noUndef: (string | undefined)[] = ['a', 'b'];
  const undefPos: number | undefined = undefined;
  return [
    // Negative offsets before start return -1 without checking index 0
    words.lastIndexOf('a', -3),
    words.lastIndexOf('a', -1000),
    repeated.lastIndexOf('a', -4),
    // Valid negative offsets stay relative to length
    repeated.lastIndexOf('a', -1),
    repeated.lastIndexOf('a', -2),
    repeated.lastIndexOf('b', -2),
    repeated.lastIndexOf('a', -3),
    // Fractional negative offsets truncate toward zero
    words.lastIndexOf('b', -0.5),
    words.lastIndexOf('a', -0.5),
    words.lastIndexOf('a', -2.5),
    // Omitted vs explicit undefined
    repeated.lastIndexOf('a'),
    repeated.lastIndexOf('b', undefPos),
    repeated.lastIndexOf('a', undefPos),
    // Missing needle and empty array
    words.lastIndexOf('z'),
    words.lastIndexOf('z', 10),
    empty.lastIndexOf('a'),
    empty.lastIndexOf('a', -1),
    empty.lastIndexOf('a', 10),
    // Large starts are bounded by the actual item count
    words.lastIndexOf('b', 1000000000),
    words.lastIndexOf('missing', 1000000000),
    noUndef.lastIndexOf(undefined, 100),
    withUndef.lastIndexOf(undefined, 100),
  ];
}

function runUnionCasesTs(): number[] {
  const find = (value: string | string[], needle: string, fromIndex?: number) =>
    fromIndex === undefined ? value.lastIndexOf(needle) : value.lastIndexOf(needle, fromIndex);
  return [
    find('a b a', 'a', -1),
    find('a b a', ''),
    find('', ''),
    find('a b a', '', 99),
    find(['a', 'b'], 'a', -3),
    find(['a', 'b'], 'b', -0.5),
    find(['a', 'b'], 'missing', 1000000000),
  ];
}

const SAMPLE_TS_SOURCE = `export function runSample(): number[] {
  const text = 'a b a';
  const words = ['a', 'b'];
  return [text.lastIndexOf('a', -1), text.lastIndexOf(''), words.lastIndexOf('a', -3)];
}

export function runStringCases(): number[] {
  const text = 'a b a';
  const empty = '';
  const undefPos: number | undefined = undefined;
  return [
    text.lastIndexOf('a'),
    text.lastIndexOf('a', undefPos),
    'ababa'.lastIndexOf('aba'),
    text.lastIndexOf('a', -1),
    text.lastIndexOf('b', -1),
    text.lastIndexOf('a', -100),
    text.lastIndexOf('a', -0.5),
    text.lastIndexOf(''),
    text.lastIndexOf('', undefPos),
    text.lastIndexOf('', -1),
    text.lastIndexOf('', 0),
    text.lastIndexOf('', 2),
    text.lastIndexOf('', 2.9),
    text.lastIndexOf('', 5),
    text.lastIndexOf('', 99),
    empty.lastIndexOf(''),
    empty.lastIndexOf('', -1),
    empty.lastIndexOf('', 0),
    empty.lastIndexOf('', 5),
    empty.lastIndexOf('a'),
    empty.lastIndexOf('a', -1),
    empty.lastIndexOf('a', 5),
    text.lastIndexOf('z'),
    text.lastIndexOf('z', -1),
    text.lastIndexOf('z', 99),
    'a'.lastIndexOf('ab'),
    'a'.lastIndexOf('ab', 10),
    text.lastIndexOf('a', 99),
    text.lastIndexOf('a', 3.9),
    'abc'.lastIndexOf('bc', 2),
    'abc'.lastIndexOf('bc', 99),
    'abc'.lastIndexOf('bc', 0),
  ];
}

export function runArrayCases(): number[] {
  const words = ['a', 'b'];
  const repeated = ['a', 'b', 'a'];
  const empty: string[] = [];
  const withUndef: (string | undefined)[] = ['a', undefined, 'b'];
  const noUndef: (string | undefined)[] = ['a', 'b'];
  const undefPos: number | undefined = undefined;
  return [
    words.lastIndexOf('a', -3),
    words.lastIndexOf('a', -1000),
    repeated.lastIndexOf('a', -4),
    repeated.lastIndexOf('a', -1),
    repeated.lastIndexOf('a', -2),
    repeated.lastIndexOf('b', -2),
    repeated.lastIndexOf('a', -3),
    words.lastIndexOf('b', -0.5),
    words.lastIndexOf('a', -0.5),
    words.lastIndexOf('a', -2.5),
    repeated.lastIndexOf('a'),
    repeated.lastIndexOf('b', undefPos),
    repeated.lastIndexOf('a', undefPos),
    words.lastIndexOf('z'),
    words.lastIndexOf('z', 10),
    empty.lastIndexOf('a'),
    empty.lastIndexOf('a', -1),
    empty.lastIndexOf('a', 10),
    words.lastIndexOf('b', 1000000000),
    words.lastIndexOf('missing', 1000000000),
    noUndef.lastIndexOf(undefined, 100),
    withUndef.lastIndexOf(undefined, 100),
  ];
}

export function runUnionCases(): number[] {
  const find = (value: string | string[], needle: string, fromIndex?: number) =>
    fromIndex === undefined ? value.lastIndexOf(needle) : value.lastIndexOf(needle, fromIndex);
  return [
    find('a b a', 'a', -1),
    find('a b a', ''),
    find('', ''),
    find('a b a', '', 99),
    find(['a', 'b'], 'a', -3),
    find(['a', 'b'], 'b', -0.5),
    find(['a', 'b'], 'missing', 1000000000),
  ];
}
`;

describe('lastIndexOf string and array bounds parity', () => {
  it('matches TypeScript for runSample()', async () => {
    const expectedSample = runSampleTs();
    expect(expectedSample).toEqual([0, 5, -1]);

    await transpileAndRunBrs([
      new HsTestFile('source/sample.ts', SAMPLE_TS_SOURCE),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runSample } from './sample';

function _main() {
  ht_return([
    ht_testResult(runSample(), ${JSON.stringify(expectedSample)}, 'runSample matches TS'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for string lastIndexOf bounds and empty searches', async () => {
    const expectedStrings = runStringCasesTs();

    await transpileAndRunBrs([
      new HsTestFile('source/sample.ts', SAMPLE_TS_SOURCE),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runStringCases } from './sample';

function _main() {
  ht_return([
    ht_testResult(runStringCases(), ${JSON.stringify(expectedStrings)}, 'string lastIndexOf bounds match TS'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for array lastIndexOf bounds and count-bounded starts', async () => {
    const expectedArrays = runArrayCasesTs();

    await transpileAndRunBrs([
      new HsTestFile('source/sample.ts', SAMPLE_TS_SOURCE),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runArrayCases } from './sample';

function _main() {
  ht_return([
    ht_testResult(runArrayCases(), ${JSON.stringify(expectedArrays)}, 'array lastIndexOf bounds match TS'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for union lastIndexOf bounds', async () => {
    const expectedUnions = runUnionCasesTs();

    await transpileAndRunBrs([
      new HsTestFile('source/sample.ts', SAMPLE_TS_SOURCE),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runUnionCases } from './sample';

function _main() {
  ht_return([
    ht_testResult(runUnionCases(), ${JSON.stringify(expectedUnions)}, 'union lastIndexOf bounds match TS'),
  ]);
}
`
      ),
    ]);
  });
});
