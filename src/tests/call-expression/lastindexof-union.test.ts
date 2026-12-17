import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import type { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode(): HsTestFile {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

function getBrsFile(files: HsTestFile[], targetPath: string): string {
  return files.find((file) => file.path === targetPath)?.contents ?? '';
}

describe('lastIndexOf dispatch for string and array unions', () => {
  it('matches TypeScript for both union orders, multi-character array entries, and optional/empty edge cases', async () => {
    const tsFindSpace = (value: string | string[]) => value.lastIndexOf(' ', 6);
    const tsFindSpaceReversed = (value: string[] | string) => value.lastIndexOf(' ', 6);
    const tsRunSample = () => [tsFindSpace('a b c d e'), tsFindSpace(['X', ' '])];
    const tsFindNoFrom = (value: string | string[], needle: string) => value.lastIndexOf(needle);
    const tsFindWithFrom = (value: string[] | string, needle: string, fromIndex: number) => value.lastIndexOf(needle, fromIndex);
    const tsFindReadonly = (value: string | readonly string[], needle: string, fromIndex: number) => value.lastIndexOf(needle, fromIndex);
    const tsFindTuple = (value: string | [string, string], needle: string) => value.lastIndexOf(needle);
    const tsFindGeneric = <T extends string | string[]>(value: T, needle: string, fromIndex: number) => value.lastIndexOf(needle, fromIndex);
    const tsFindOptional = (value: string | string[] | undefined, needle: string, fromIndex: number) => value?.lastIndexOf(needle, fromIndex);
    const tsFindExplicitUndefFrom = (value: string | string[], needle: string, fromIndex: number | undefined) => value.lastIndexOf(needle, fromIndex);

    const expected = {
      sample: tsRunSample(),
      reversedSample: [tsFindSpaceReversed('a b c d e'), tsFindSpaceReversed(['X', ' '])],
      multiCharExact: tsFindWithFrom(['alpha', 'beta gamma', 'alpha'], 'beta gamma', 6),
      multiCharSubstringMiss: tsFindWithFrom(['alpha', 'beta gamma'], 'beta', 6),
      multiCharClamped: tsFindWithFrom(['alpha', 'beta', 'alpha'], 'alpha', 1),
      multiCharNoFromArr: tsFindNoFrom(['alpha', 'beta', 'alpha'], 'alpha'),
      multiCharNoFromStr: tsFindNoFrom('alpha beta alpha', 'alpha'),
      multiCharStrWithFrom: tsFindWithFrom('ab cd ab', 'ab', 5),
      multiCharStrAtEnd: tsFindWithFrom('ab cd ab', 'ab', 6),
      readonlyArr: tsFindReadonly(['word one', 'word two', 'word one'], 'word two', 5),
      readonlyStr: tsFindReadonly('word one word two', 'word', 10),
      tupleArr: tsFindTuple(['first item', 'second item'], 'second item'),
      tupleStr: tsFindTuple('first item second item', 'item'),
      genericArr: tsFindGeneric(['foo', 'bar baz', 'foo'], 'bar baz', 4),
      genericStr: tsFindGeneric('foo bar baz', 'bar', 8),
      optionalStr: tsFindOptional('a b c d e', ' ', 6),
      optionalArr: tsFindOptional(['X', ' '], ' ', 6),
      optionalUndef: tsFindOptional(undefined, ' ', 6),
      emptyStr: tsFindSpace(''),
      emptyArr: tsFindSpace([]),
      negFromArrMatch: tsFindWithFrom(['alpha', 'beta', 'alpha'], 'alpha', -2),
      negFromArrOutOfRange: tsFindWithFrom(['alpha', 'beta'], 'alpha', -5),
      negFromStrAtZero: tsFindWithFrom('a b c', 'a', -5),
      negFromStrMiss: tsFindWithFrom('a b c', ' ', -1),
      explicitUndefFromStr: tsFindExplicitUndefFrom('a b c', ' ', undefined),
      explicitUndefFromArrMiss: tsFindExplicitUndefFrom(['X', ' '], ' ', undefined),
      explicitUndefFromArrHit: tsFindExplicitUndefFrom([' ', 'X'], ' ', undefined),
    };

    expect(expected.sample).toEqual([5, 1]);
    expect(expected.reversedSample).toEqual([5, 1]);
    expect(expected.multiCharExact).toBe(1);
    expect(expected.multiCharSubstringMiss).toBe(-1);
    expect(expected.multiCharClamped).toBe(0);
    expect(expected.multiCharNoFromArr).toBe(2);
    expect(expected.multiCharNoFromStr).toBe(11);
    expect(expected.multiCharStrWithFrom).toBe(0);
    expect(expected.multiCharStrAtEnd).toBe(6);
    expect(expected.readonlyArr).toBe(1);
    expect(expected.readonlyStr).toBe(9);
    expect(expected.tupleArr).toBe(1);
    expect(expected.tupleStr).toBe(18);
    expect(expected.genericArr).toBe(1);
    expect(expected.genericStr).toBe(4);
    expect(expected.optionalStr).toBe(5);
    expect(expected.optionalArr).toBe(1);
    expect(expected.optionalUndef).toBeUndefined();
    expect(expected.emptyStr).toBe(-1);
    expect(expected.emptyArr).toBe(-1);
    expect(expected.negFromArrMatch).toBe(0);
    expect(expected.negFromArrOutOfRange).toBe(-1);
    expect(expected.negFromStrAtZero).toBe(0);
    expect(expected.negFromStrMiss).toBe(-1);
    expect(expected.explicitUndefFromStr).toBe(3);
    expect(expected.explicitUndefFromArrMiss).toBe(-1);
    expect(expected.explicitUndefFromArrHit).toBe(0);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/sample.ts',
        `export function findSpace(value: string | string[]) { return value.lastIndexOf(' ', 6); }
export function findSpaceReversed(value: string[] | string) { return value.lastIndexOf(' ', 6); }
export function runSample() { return [findSpace('a b c d e'), findSpace(['X', ' '])]; }
export function findNoFrom(value: string | string[], needle: string) { return value.lastIndexOf(needle); }
export function findWithFrom(value: string[] | string, needle: string, fromIndex: number) { return value.lastIndexOf(needle, fromIndex); }
export function findReadonly(value: string | readonly string[], needle: string, fromIndex: number) { return value.lastIndexOf(needle, fromIndex); }
export function findTuple(value: string | [string, string], needle: string) { return value.lastIndexOf(needle); }
export function findGeneric<T extends string | string[]>(value: T, needle: string, fromIndex: number) { return value.lastIndexOf(needle, fromIndex); }
export function findOptional(value: string | string[] | undefined, needle: string, fromIndex: number) { return value?.lastIndexOf(needle, fromIndex); }
export function findExplicitUndefFrom(value: string | string[], needle: string, fromIndex: number | undefined) { return value.lastIndexOf(needle, fromIndex); }
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  findSpace,
  findSpaceReversed,
  runSample,
  findNoFrom,
  findWithFrom,
  findReadonly,
  findTuple,
  findGeneric,
  findOptional,
  findExplicitUndefFrom,
} from './sample';

function _main() {
  ht_return([
    ht_testResult(runSample(), ${JSON.stringify(expected.sample)}, 'runSample matches TS'),
    ht_testResult([findSpaceReversed('a b c d e'), findSpaceReversed(['X', ' '])], ${JSON.stringify(expected.reversedSample)}, 'reversed union order matches TS'),
    ht_testResult(findWithFrom(['alpha', 'beta gamma', 'alpha'], 'beta gamma', 6), ${expected.multiCharExact}, 'multi-char array exact match'),
    ht_testResult(findWithFrom(['alpha', 'beta gamma'], 'beta', 6), ${expected.multiCharSubstringMiss}, 'multi-char array does not match substring'),
    ht_testResult(findWithFrom(['alpha', 'beta', 'alpha'], 'alpha', 1), ${expected.multiCharClamped}, 'multi-char array respects fromIndex'),
    ht_testResult(findNoFrom(['alpha', 'beta', 'alpha'], 'alpha'), ${expected.multiCharNoFromArr}, 'multi-char array without fromIndex'),
    ht_testResult(findNoFrom('alpha beta alpha', 'alpha'), ${expected.multiCharNoFromStr}, 'multi-char string without fromIndex'),
    ht_testResult(findWithFrom('ab cd ab', 'ab', 5), ${expected.multiCharStrWithFrom}, 'multi-char string with fromIndex 5'),
    ht_testResult(findWithFrom('ab cd ab', 'ab', 6), ${expected.multiCharStrAtEnd}, 'multi-char string with fromIndex 6'),
    ht_testResult(findReadonly(['word one', 'word two', 'word one'], 'word two', 5), ${expected.readonlyArr}, 'readonly array union (array)'),
    ht_testResult(findReadonly('word one word two', 'word', 10), ${expected.readonlyStr}, 'readonly array union (string)'),
    ht_testResult(findTuple(['first item', 'second item'], 'second item'), ${expected.tupleArr}, 'tuple union (tuple)'),
    ht_testResult(findTuple('first item second item', 'item'), ${expected.tupleStr}, 'tuple union (string)'),
    ht_testResult(findGeneric(['foo', 'bar baz', 'foo'], 'bar baz', 4), ${expected.genericArr}, 'constrained generic (array)'),
    ht_testResult(findGeneric('foo bar baz', 'bar', 8), ${expected.genericStr}, 'constrained generic (string)'),
    ht_testResult(findOptional('a b c d e', ' ', 6), ${expected.optionalStr}, 'optional union (string)'),
    ht_testResult(findOptional(['X', ' '], ' ', 6), ${expected.optionalArr}, 'optional union (array)'),
    ht_testResult(findOptional(undefined, ' ', 6), undefined, 'optional union (undefined)'),
    ht_testResult(findSpace(''), ${expected.emptyStr}, 'empty string'),
    ht_testResult(findSpace([]), ${expected.emptyArr}, 'empty array'),
    ht_testResult(findWithFrom(['alpha', 'beta', 'alpha'], 'alpha', -2), ${expected.negFromArrMatch}, 'negative fromIndex match'),
    ht_testResult(findWithFrom(['alpha', 'beta'], 'alpha', -5), ${expected.negFromArrOutOfRange}, 'negative fromIndex out of range'),
    ht_testResult(findWithFrom('a b c', 'a', -5), ${expected.negFromStrAtZero}, 'negative fromIndex on string clamps to 0'),
    ht_testResult(findWithFrom('a b c', ' ', -1), ${expected.negFromStrMiss}, 'negative fromIndex on string misses later char'),
    ht_testResult(findExplicitUndefFrom('a b c', ' ', undefined), ${expected.explicitUndefFromStr}, 'explicit undefined fromIndex on string'),
    ht_testResult(findExplicitUndefFrom(['X', ' '], ' ', undefined), ${expected.explicitUndefFromArrMiss}, 'explicit undefined fromIndex miss on array'),
    ht_testResult(findExplicitUndefFrom([' ', 'X'], ' ', undefined), ${expected.explicitUndefFromArrHit}, 'explicit undefined fromIndex hit on array'),
  ]);
}
`
      ),
    ]);
  });

  it('evaluates receiver and arguments once', async () => {
    const runTs = () => {
      const log: string[] = [];
      const nextTarget = (label: string, value: string | string[]): string | string[] => {
        log.push(label);
        return value;
      };
      const nextNeedle = (label: string, value: string): string => {
        log.push(label);
        return value;
      };
      const nextFrom = (label: string, value: number): number => {
        log.push(label);
        return value;
      };

      const values = [
        nextTarget('t1', 'a b c d e').lastIndexOf(nextNeedle('n1', ' '), nextFrom('f1', 6)),
        nextTarget('t2', ['alpha', ' ', 'beta']).lastIndexOf(nextNeedle('n2', ' '), nextFrom('f2', 6)),
        nextTarget('t3', ['one', 'two', 'one']).lastIndexOf(nextNeedle('n3', 'one')),
      ];
      return { values, log };
    };

    const tsResult = runTs();
    expect(tsResult.values).toEqual([5, 1, 2]);
    expect(tsResult.log).toEqual(['t1', 'n1', 'f1', 't2', 'n2', 'f2', 't3', 'n3']);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/once.ts',
        `export function runOnce() {
  const log: string[] = [];
  const nextTarget = (label: string, value: string | string[]): string | string[] => {
    log.push(label);
    return value;
  };
  const nextNeedle = (label: string, value: string): string => {
    log.push(label);
    return value;
  };
  const nextFrom = (label: string, value: number): number => {
    log.push(label);
    return value;
  };

  const values = [
    nextTarget('t1', 'a b c d e').lastIndexOf(nextNeedle('n1', ' '), nextFrom('f1', 6)),
    nextTarget('t2', ['alpha', ' ', 'beta']).lastIndexOf(nextNeedle('n2', ' '), nextFrom('f2', 6)),
    nextTarget('t3', ['one', 'two', 'one']).lastIndexOf(nextNeedle('n3', 'one')),
  ];
  return { values, log };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runOnce } from './once';

function _main() {
  const result = runOnce();
  ht_return([
    ht_testResult(result.values, [5, 1, 2], 'values match TS'),
    ht_testResult(result.log, ['t1', 'n1', 'f1', 't2', 'n2', 'f2', 't3', 'n3'], 'receiver and arguments evaluated once'),
  ]);
}
`
      ),
    ]);
  });

  it('keeps specialized helpers for known string and array types and emits hs_lastIndexOf for unions', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/codegen.ts',
        `export function knownString(s: string) { return s.lastIndexOf(' ', 6); }
export function knownArray(a: string[]) { return a.lastIndexOf(' ', 6); }
export function unionStrArr(v: string | string[]) { return v.lastIndexOf(' ', 6); }
export function unionArrStr(v: string[] | string) { return v.lastIndexOf(' ', 6); }
export function narrowedUnion(v: string | string[]) {
  if (typeof v === 'string') {
    return v.lastIndexOf(' ', 6);
  }
  return v.lastIndexOf(' ', 6);
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { knownString, knownArray, unionStrArr, unionArrStr, narrowedUnion } from './codegen';

function _main() {
  ht_return([
    ht_testResult(knownString('a b c d e'), 5, 'knownString'),
    ht_testResult(knownArray(['X', ' ']), 1, 'knownArray'),
    ht_testResult(unionStrArr('a b c d e'), 5, 'unionStrArr str'),
    ht_testResult(unionStrArr(['X', ' ']), 1, 'unionStrArr arr'),
    ht_testResult(unionArrStr('a b c d e'), 5, 'unionArrStr str'),
    ht_testResult(unionArrStr(['X', ' ']), 1, 'unionArrStr arr'),
    ht_testResult(narrowedUnion('a b c d e'), 5, 'narrowedUnion str'),
    ht_testResult(narrowedUnion(['X', ' ']), 1, 'narrowedUnion arr'),
  ]);
}
`
      ),
    ]);

    const brs = getBrsFile(suite.files, 'source/codegen.brs');
    expect(brs).toContain('return hs_string_lastIndexOf(s, " ", 6)');
    expect(brs).toContain('return hs_array_lastIndexOf(a, " ", 6)');
    expect(brs).toContain('return hs_string_lastIndexOf(v, " ", 6)');
    expect(brs).toContain('return hs_array_lastIndexOf(v, " ", 6)');
    expect(brs.match(/return hs_lastIndexOf\(v, " ", 6\)/g)).toHaveLength(2);
    expect(brs.match(/hs_string_lastIndexOf\(/g)).toHaveLength(2);
    expect(brs.match(/hs_array_lastIndexOf\(/g)).toHaveLength(2);
  });

  it('preserves diagnostics for ambiguous receivers on lastIndexOf', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const x: any = 'a b c';
  ht_return([ht_testResult(x.lastIndexOf(' ', 6), 3)]);
}
`
        ),
      ],
      /PossibleArrayMethodInvocationOnAmiguousType.*lastIndexOf/
    );
  });

  it('dispatches union lastIndexOf inside opt-in async functions', async () => {
    await transpileAndRunBrs(
      [
        getPromisesCode(),
        new HsTestFile(
          'source/async-lastindexof.ts',
          `import { HsPromise } from './promises';

async function fetchValue(value: string | string[]): Promise<string | string[]> {
  return value;
}

export async function runAsyncSample(): Promise<number[]> {
  const strVal = await fetchValue('a b c d e');
  const arrVal = await fetchValue(['hello', ' ']);
  return [strVal.lastIndexOf(' ', 6), arrVal.lastIndexOf(' ', 6)];
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { HsPromise } from './promises';
import { runAsyncSample } from './async-lastindexof';

function _main() {
  const out: { value: any } = { value: undefined };
  runAsyncSample().then((value) => {
    out.value = value;
  });
  ht_asyncDrain();
  ht_return([
    ht_testResult(out.value, [5, 1], 'async union lastIndexOf'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      ASYNC_ON
    );
  });
});
