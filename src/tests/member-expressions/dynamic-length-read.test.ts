import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import type { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode(): HsTestFile {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('dynamic string and array length reads', () => {
  it('matches TypeScript for dynamic any values, empty values, optional chains, and objects with string or length fields', async () => {
    const tsSize = (value: any) => value.length;
    const tsRunSample = () => [tsSize('Live TV'), tsSize([1, 2, 3])];
    const tsOptionalSize = (value: any) => value?.length;
    const tsFieldSize = (item: any) => item.title.length;
    const tsOptionalFieldSize = (item: any) => item?.title?.length;
    const tsUnionSize = (value: string | number[]) => value.length;
    const tsOptionalUnionSize = (value: string | number[] | undefined) => value?.length;
    const tsOptionalString = (value: string | undefined) => value?.length;
    const tsOptionalArray = (value: number[] | undefined) => value?.length;
    const tsObjectStringField = (item: { title: string }) => item.title.length;
    const tsOptionalObjectStringField = (item: { title: string } | undefined) => item?.title.length;
    const tsOptionalObjectOptionalStringField = (item: { title?: string } | undefined) => item?.title?.length;
    const tsUnionObjectLength = (value: string | { length: number }) => value.length;

    const expected = {
      sample: tsRunSample(),
      emptyStr: tsSize(''),
      emptyArr: tsSize([]),
      objLength: tsSize({ length: 42 }),
      objNoLength: tsSize({ a: 1, b: 2 }),
      optStr: tsOptionalSize('Live TV'),
      optEmptyStr: tsOptionalSize(''),
      optArr: tsOptionalSize([1, 2, 3]),
      optEmptyArr: tsOptionalSize([]),
      optUndef: tsOptionalSize(undefined),
      fieldStr: tsFieldSize({ title: 'Live TV' }),
      fieldEmpty: tsFieldSize({ title: '' }),
      optFieldStr: tsOptionalFieldSize({ title: 'Live TV' }),
      optFieldEmpty: tsOptionalFieldSize({ title: '' }),
      optFieldMissing: tsOptionalFieldSize({}),
      optFieldUndef: tsOptionalFieldSize(undefined),
      unionStr: tsUnionSize('Live TV'),
      unionEmptyStr: tsUnionSize(''),
      unionArr: tsUnionSize([1, 2, 3]),
      unionEmptyArr: tsUnionSize([]),
      optUnionStr: tsOptionalUnionSize('Live TV'),
      optUnionArr: tsOptionalUnionSize([1, 2, 3]),
      optUnionUndef: tsOptionalUnionSize(undefined),
      optTypedStr: tsOptionalString('Live TV'),
      optTypedEmptyStr: tsOptionalString(''),
      optTypedStrUndef: tsOptionalString(undefined),
      optTypedArr: tsOptionalArray([1, 2, 3]),
      optTypedEmptyArr: tsOptionalArray([]),
      optTypedArrUndef: tsOptionalArray(undefined),
      objField: tsObjectStringField({ title: 'Live TV' }),
      objFieldEmpty: tsObjectStringField({ title: '' }),
      optObjField: tsOptionalObjectStringField({ title: 'Live TV' }),
      optObjFieldEmpty: tsOptionalObjectStringField({ title: '' }),
      optObjFieldUndef: tsOptionalObjectStringField(undefined),
      optObjOptField: tsOptionalObjectOptionalStringField({ title: 'Live TV' }),
      optObjOptFieldEmpty: tsOptionalObjectOptionalStringField({ title: '' }),
      optObjOptFieldMissing: tsOptionalObjectOptionalStringField({}),
      optObjOptFieldUndef: tsOptionalObjectOptionalStringField(undefined),
      unionObjStr: tsUnionObjectLength('hello'),
      unionObjLen: tsUnionObjectLength({ length: 9 }),
    };

    expect(expected.sample).toEqual([7, 3]);
    expect(expected.emptyStr).toBe(0);
    expect(expected.emptyArr).toBe(0);
    expect(expected.objLength).toBe(42);
    expect(expected.objNoLength).toBeUndefined();
    expect(expected.optUndef).toBeUndefined();
    expect(expected.optFieldMissing).toBeUndefined();
    expect(expected.optFieldUndef).toBeUndefined();
    expect(expected.optTypedStrUndef).toBeUndefined();
    expect(expected.optObjFieldUndef).toBeUndefined();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/sample.ts',
        `// hs:disable-next-line HS-1163
export function size(value: any) { return value.length; }
export function runSample() { return [size('Live TV'), size([1, 2, 3])]; }
// hs:disable-next-line HS-1163
export function optionalSize(value: any) { return value?.length; }
// hs:disable-next-line HS-1163
export function fieldSize(item: any) { return item.title.length; }
// hs:disable-next-line HS-1163
export function optionalFieldSize(item: any) { return item?.title?.length; }
export function unionSize(value: string | number[]) { return value.length; }
export function optionalUnionSize(value: string | number[] | undefined) { return value?.length; }
export function optionalString(value: string | undefined) { return value?.length; }
export function optionalArray(value: number[] | undefined) { return value?.length; }
export function objectStringField(item: { title: string }) { return item.title.length; }
export function optionalObjectStringField(item: { title: string } | undefined) { return item?.title.length; }
export function optionalObjectOptionalStringField(item: { title?: string } | undefined) { return item?.title?.length; }
export function unionObjectLength(value: string | { length: number }) { return value.length; }
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  size,
  runSample,
  optionalSize,
  fieldSize,
  optionalFieldSize,
  unionSize,
  optionalUnionSize,
  optionalString,
  optionalArray,
  objectStringField,
  optionalObjectStringField,
  optionalObjectOptionalStringField,
  unionObjectLength,
} from './sample';

function _main() {
  ht_return([
    ht_testResult(runSample(), [7, 3], 'runSample()'),
    ht_testResult(size(''), 0, 'size("")'),
    ht_testResult(size([]), 0, 'size([])'),
    ht_testResult(size({ length: 42 }), 42, 'size({ length: 42 })'),
    ht_testResult(size({ doesExist: 'yes', length: 6 }), 6, 'size({ doesExist: "yes", length: 6 })'),
    ht_testResult(size({ a: 1, b: 2 }), undefined, 'size({ a: 1, b: 2 })'),
    ht_testResult(optionalSize('Live TV'), 7, 'optionalSize("Live TV")'),
    ht_testResult(optionalSize(''), 0, 'optionalSize("")'),
    ht_testResult(optionalSize([1, 2, 3]), 3, 'optionalSize([1, 2, 3])'),
    ht_testResult(optionalSize([]), 0, 'optionalSize([])'),
    ht_testResult(optionalSize(undefined), undefined, 'optionalSize(undefined)'),
    ht_testResult(fieldSize({ title: 'Live TV' }), 7, 'fieldSize({ title: "Live TV" })'),
    ht_testResult(fieldSize({ title: '' }), 0, 'fieldSize({ title: "" })'),
    ht_testResult(optionalFieldSize({ title: 'Live TV' }), 7, 'optionalFieldSize({ title: "Live TV" })'),
    ht_testResult(optionalFieldSize({ title: '' }), 0, 'optionalFieldSize({ title: "" })'),
    ht_testResult(optionalFieldSize({}), undefined, 'optionalFieldSize({})'),
    ht_testResult(optionalFieldSize(undefined), undefined, 'optionalFieldSize(undefined)'),
    ht_testResult(unionSize('Live TV'), 7, 'unionSize("Live TV")'),
    ht_testResult(unionSize(''), 0, 'unionSize("")'),
    ht_testResult(unionSize([1, 2, 3]), 3, 'unionSize([1, 2, 3])'),
    ht_testResult(unionSize([]), 0, 'unionSize([])'),
    ht_testResult(optionalUnionSize('Live TV'), 7, 'optionalUnionSize("Live TV")'),
    ht_testResult(optionalUnionSize([1, 2, 3]), 3, 'optionalUnionSize([1, 2, 3])'),
    ht_testResult(optionalUnionSize(undefined), undefined, 'optionalUnionSize(undefined)'),
    ht_testResult(optionalString('Live TV'), 7, 'optionalString("Live TV")'),
    ht_testResult(optionalString(''), 0, 'optionalString("")'),
    ht_testResult(optionalString(undefined), undefined, 'optionalString(undefined)'),
    ht_testResult(optionalArray([1, 2, 3]), 3, 'optionalArray([1, 2, 3])'),
    ht_testResult(optionalArray([]), 0, 'optionalArray([])'),
    ht_testResult(optionalArray(undefined), undefined, 'optionalArray(undefined)'),
    ht_testResult(objectStringField({ title: 'Live TV' }), 7, 'objectStringField("Live TV")'),
    ht_testResult(objectStringField({ title: '' }), 0, 'objectStringField("")'),
    ht_testResult(optionalObjectStringField({ title: 'Live TV' }), 7, 'optionalObjectStringField("Live TV")'),
    ht_testResult(optionalObjectStringField({ title: '' }), 0, 'optionalObjectStringField("")'),
    ht_testResult(optionalObjectStringField(undefined), undefined, 'optionalObjectStringField(undefined)'),
    ht_testResult(optionalObjectOptionalStringField({ title: 'Live TV' }), 7, 'optionalObjectOptionalStringField("Live TV")'),
    ht_testResult(optionalObjectOptionalStringField({ title: '' }), 0, 'optionalObjectOptionalStringField("")'),
    ht_testResult(optionalObjectOptionalStringField({}), undefined, 'optionalObjectOptionalStringField({})'),
    ht_testResult(optionalObjectOptionalStringField(undefined), undefined, 'optionalObjectOptionalStringField(undefined)'),
    ht_testResult(unionObjectLength('hello'), 5, 'unionObjectLength("hello")'),
    ht_testResult(unionObjectLength({ length: 9 }), 9, 'unionObjectLength({ length: 9 })'),
  ]);
}
`
      ),
    ]);
  });

  it('keeps typed array, string, Uint8Array, and object length reads efficient in emitted BrightScript', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/typed.ts',
        `export function typedString(s: string): number {
  return s.length;
}
export function typedObjectStringField(item: { title: string }): number {
  return item.title.length;
}
export function typedArray(arr: number[]): number {
  return arr.length;
}
export function typedTuple(tuple: [string, number]): number {
  return tuple.length;
}
export function typedOptionalArray(arr: number[] | undefined): number | undefined {
  return arr?.length;
}
export function typedUint8(bytes: Uint8Array): number {
  return bytes.length;
}
export function typedObjectLength(rect: { width: number; length: number }): number {
  return rect.length;
}
export function structuralLength(item: { length: number }): number {
  return item.length;
}
export class MeasuredLine {
  private readonly span: number;
  constructor(span: number) {
    this.span = span;
  }
  get length(): number {
    return this.span;
  }
}
export function mutateObjectLength(rect: { width: number; length: number }): number {
  rect.length = 19;
  return rect.length;
}
export function narrowedDynamic(value: any): number {
  if (typeof value === 'string') {
    return value.length;
  }
  if (Array.isArray(value)) {
    return value.length;
  }
  // hs:disable-next-line HS-1163
  return value.length;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  typedString,
  typedObjectStringField,
  typedArray,
  typedTuple,
  typedOptionalArray,
  typedUint8,
  typedObjectLength,
  structuralLength,
  MeasuredLine,
  mutateObjectLength,
  narrowedDynamic,
} from './typed';

function _main() {
  const bytes = new Uint8Array(4);
  const dynamicBytes: any = bytes;
  const line: any = new MeasuredLine(14);
  ht_return([
    ht_testResult(typedString('Live TV'), 7, 'typedString'),
    ht_testResult(typedObjectStringField({ title: 'Live TV' }), 7, 'typedObjectStringField'),
    ht_testResult(typedArray([1, 2, 3]), 3, 'typedArray'),
    ht_testResult(typedTuple(['a', 1]), 2, 'typedTuple'),
    ht_testResult(typedOptionalArray([1, 2]), 2, 'typedOptionalArray present'),
    ht_testResult(typedOptionalArray(undefined), undefined, 'typedOptionalArray undefined'),
    ht_testResult(typedUint8(bytes), 4, 'typedUint8'),
    ht_testResult(typedObjectLength({ width: 2, length: 11 }), 11, 'typedObjectLength'),
    ht_testResult(structuralLength('Live TV'), 7, 'structuralLength string'),
    ht_testResult(structuralLength([1, 2, 3]), 3, 'structuralLength array'),
    ht_testResult(structuralLength({ length: 11 }), 11, 'structuralLength object'),
    ht_testResult(mutateObjectLength({ width: 2, length: 1 }), 19, 'mutateObjectLength'),
    ht_testResult(narrowedDynamic('Live TV'), 7, 'narrowedDynamic string'),
    ht_testResult(narrowedDynamic([1, 2, 3]), 3, 'narrowedDynamic array'),
    ht_testResult(narrowedDynamic({ length: 5 }), 5, 'narrowedDynamic object'),
    ht_testResult(narrowedDynamic(dynamicBytes), 4, 'narrowedDynamic Uint8Array'),
    ht_testResult(narrowedDynamic(line), 14, 'narrowedDynamic class getter'),
  ]);
}
`
      ),
    ]);

    const brs = getBrsFile(suite.files, 'source/typed.brs');
    expect(brs).toContain('return len(s)');
    expect(brs).toContain('return len(item.title)');
    expect(brs).toContain('return arr?.count?()');
    expect(brs).toContain('return tuple?.count?()');
    expect(brs).toContain('return bytes?.Count?()');
    expect(brs).toContain('return rect.length');
    expect(brs).toContain('return hs_length(item)');
    expect(brs).toContain('return len(value)');
    expect(brs).toContain('return value?.count?()');
    expect(brs).toContain('return hs_length(value)');
    expect(brs.match(/hs_length\(/g)).toHaveLength(2);
  });

  it('evaluates dynamic and optional receivers once', async () => {
    const runTs = () => {
      const log: string[] = [];
      const next = (label: string, value: any): any => {
        log.push(label);
        return value;
      };
      const nextStr = (label: string, value: string | undefined): string | undefined => {
        log.push(label);
        return value;
      };
      const nextObj = (label: string, value: { title?: string } | undefined): { title?: string } | undefined => {
        log.push(label);
        return value;
      };

      const values = [
        next('dynStr', 'Live TV').length,
        next('dynArr', [1, 2, 3]).length,
        next('dynEmptyStr', '').length,
        next('dynEmptyArr', []).length,
        next('dynOptUndef', undefined)?.length,
        next('dynOptStr', 'News')?.length,
        nextStr('optStrPresent', 'Guide')?.length,
        nextStr('optStrUndef', undefined)?.length,
        nextObj('optObjPresent', { title: 'Live TV' })?.title?.length,
        nextObj('optObjMissing', {})?.title?.length,
        nextObj('optObjUndef', undefined)?.title?.length,
      ];
      return { values, log };
    };

    const tsResult = runTs();
    expect(tsResult.values).toEqual([7, 3, 0, 0, undefined, 4, 5, undefined, 7, undefined, undefined]);
    expect(tsResult.log).toEqual([
      'dynStr',
      'dynArr',
      'dynEmptyStr',
      'dynEmptyArr',
      'dynOptUndef',
      'dynOptStr',
      'optStrPresent',
      'optStrUndef',
      'optObjPresent',
      'optObjMissing',
      'optObjUndef',
    ]);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/once.ts',
        `export function runOnce() {
  const log: string[] = [];
  const next = (label: string, value: any): any => {
    log.push(label);
    return value;
  };
  const nextStr = (label: string, value: string | undefined): string | undefined => {
    log.push(label);
    return value;
  };
  const nextObj = (label: string, value: { title?: string } | undefined): { title?: string } | undefined => {
    log.push(label);
    return value;
  };

  const values = [
    // hs:disable-next-line HS-1163
    next('dynStr', 'Live TV').length,
    // hs:disable-next-line HS-1163
    next('dynArr', [1, 2, 3]).length,
    // hs:disable-next-line HS-1163
    next('dynEmptyStr', '').length,
    // hs:disable-next-line HS-1163
    next('dynEmptyArr', []).length,
    // hs:disable-next-line HS-1163
    next('dynOptUndef', undefined)?.length,
    // hs:disable-next-line HS-1163
    next('dynOptStr', 'News')?.length,
    nextStr('optStrPresent', 'Guide')?.length,
    nextStr('optStrUndef', undefined)?.length,
    nextObj('optObjPresent', { title: 'Live TV' })?.title?.length,
    nextObj('optObjMissing', {})?.title?.length,
    nextObj('optObjUndef', undefined)?.title?.length,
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
    ht_testResult(result.values, [7, 3, 0, 0, undefined, 4, 5, undefined, 7, undefined, undefined], 'values match TS'),
    ht_testResult(result.log, [
      'dynStr',
      'dynArr',
      'dynEmptyStr',
      'dynEmptyArr',
      'dynOptUndef',
      'dynOptStr',
      'optStrPresent',
      'optStrUndef',
      'optObjPresent',
      'optObjMissing',
      'optObjUndef',
    ], 'each receiver evaluated once'),
  ]);
}
`
      ),
    ]);
  });

  it('reads dynamic lengths inside opt-in async functions', async () => {
    await transpileAndRunBrs(
      [
        getPromisesCode(),
        new HsTestFile(
          'source/async-length.ts',
          `import { HsPromise } from './promises';

async function fetchDynamic(value: any): Promise<any> {
  return value;
}

export async function runAsyncSample(): Promise<(number | undefined)[]> {
  const text: any = await fetchDynamic('Live TV');
  const items: any = await fetchDynamic([1, 2, 3]);
  const empty: any = await fetchDynamic('');
  const missing: any = await fetchDynamic(undefined);
  // hs:disable-next-line HS-1163
  return [text.length, items.length, empty.length, missing?.length];
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { HsPromise } from './promises';
import { runAsyncSample } from './async-length';

function _main() {
  const out: { value: any } = { value: undefined };
  runAsyncSample().then((value) => {
    out.value = value;
  });
  ht_asyncDrain();
  ht_return([
    ht_testResult(out.value, [7, 3, 0, undefined], 'async dynamic lengths'),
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
