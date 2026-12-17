import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Strict equality with any uses hs_equal (AnyEqualityUsesHsEqual)', () => {
  it('left any, right typed: warns and emits correct equality', async () => {
    const source = `
        // hs:no-module
        interface PlainObject {
          value: number;
        }
        function _main() {
          const o: PlainObject = { value: 1 };
          const o2: PlainObject = { value: 1 };
          const sameRef = (o as any) === (o as PlainObject);
          const deepEqual = (o2 as any) === (o as PlainObject);
          ht_return([
            ht_testResult(sameRef, true, 'same reference'),
            ht_testResult(deepEqual, true, 'deep equal plain objects'),
          ]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });

  it('left any, right any: warns and emits correct equality', async () => {
    const source = `
        // hs:no-module
        function _main() {
          const a: any = { v: 1 };
          const b: any = { v: 1 };
          const deepEqual = (a as any) === (b as any);
          const sameRef = (a as any) === (a as any);
          ht_return([
            ht_testResult(deepEqual, true, 'deep equal'),
            ht_testResult(sameRef, true, 'same ref'),
          ]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });

  it('left typed, right any: warns and emits correct equality', async () => {
    const source = `
        // hs:no-module
        interface PlainObject {
          value: number;
        }
        function _main() {
          const o: PlainObject = { value: 1 };
          const o2: PlainObject = { value: 1 };
          const sameRef = (o as PlainObject) === (o as any);
          const deepEqual = (o as PlainObject) === (o2 as any);
          ht_return([
            ht_testResult(sameRef, true, 'same reference'),
            ht_testResult(deepEqual, true, 'deep equal plain objects'),
          ]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });
});

describe('JsonData[key] === unknown (indexed any vs param unknown)', () => {
  it('emits AnyEqualityUsesHsEqual when Record<string, any>[key] === value: unknown', async () => {
    const source = `
        // hs:no-module
        type JsonData = Record<string, any>;
        class C {
          private _state: JsonData = {};
          setField(key: string, value: unknown) {
            if (this._state[key] === value) {
              return;
            }
            this._state[key] = value;
          }
        }
        function _main() {
          const c = new C();
          c.setField('a', 1);
          ht_return([ht_testResult(true, true, 'smoke')]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });
});

describe('Strict equality with unknown uses hs_equal (AnyEqualityUsesHsEqual)', () => {
  it('left unknown, right typed: warns and emits correct equality', async () => {
    const source = `
        // hs:no-module
        interface PlainObject {
          value: number;
        }
        function _main() {
          const o: PlainObject = { value: 1 };
          const o2: PlainObject = { value: 1 };
          const u: unknown = o;
          const u2: unknown = o2;
          const sameRef = (u as unknown) === (o as PlainObject);
          const deepEqual = (u2 as unknown) === (o as PlainObject);
          ht_return([
            ht_testResult(sameRef, true, 'same reference'),
            ht_testResult(deepEqual, true, 'deep equal plain objects'),
          ]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });

  it('left unknown, right unknown: warns and emits correct equality', async () => {
    const source = `
        // hs:no-module
        function _main() {
          const a: unknown = { v: 1 };
          const b: unknown = { v: 1 };
          const deepEqual = (a as unknown) === (b as unknown);
          const sameRef = (a as unknown) === (a as unknown);
          ht_return([
            ht_testResult(deepEqual, true, 'deep equal'),
            ht_testResult(sameRef, true, 'same ref'),
          ]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });

  it('left typed, right unknown: warns and emits correct equality', async () => {
    const source = `
        // hs:no-module
        interface PlainObject {
          value: number;
        }
        function _main() {
          const o: PlainObject = { value: 1 };
          const o2: PlainObject = { value: 1 };
          const u: unknown = o;
          const u2: unknown = o2;
          const sameRef = (o as PlainObject) === (u as unknown);
          const deepEqual = (o as PlainObject) === (u2 as unknown);
          ht_return([
            ht_testResult(sameRef, true, 'same reference'),
            ht_testResult(deepEqual, true, 'deep equal plain objects'),
          ]);
        }
      `;
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', source)], /AnyEqualityUsesHsEqual/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], undefined, true);
  });
});
