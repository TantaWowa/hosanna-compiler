import { describe, expect, it } from 'vitest';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const STRICT_EQUALITY_ON: Partial<HsConfig> = {
  transpileOptions: { strictObjectEquality: true },
};

const STRICT_EQUALITY_OFF: Partial<HsConfig> = {
  transpileOptions: { strictObjectEquality: false },
};

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('strict object identity equality', () => {
  it('matches TypeScript for distinct records, empty arrays, aliases, and !==', async () => {
    const tsSame = (a: object, b: object) => a === b;
    const tsDifferent = (a: object, b: object) => a !== b;

    const r1 = { count: 1 };
    const r2 = { count: 1 };
    const r1Alias = r1;
    const empty1: Record<string, number> = {};
    const empty2: Record<string, number> = {};
    const emptyAlias = empty1;
    const arr1: number[] = [];
    const arr2: number[] = [];
    const arr1Alias = arr1;
    const list1 = [1, 2];
    const list2 = [1, 2];
    const list1Alias = list1;
    const probeRecord1 = { value: '__hs_id_probe_1__' };
    const probeRecord2 = { value: '__hs_id_probe_1__' };
    const probeArray1 = ['__hs_id_probe_1__'];
    const probeArray2 = ['__hs_id_probe_1__'];
    const shadowed1 = { delete: 1, count: 2, keys: 3, doesExist: 4 };
    const shadowed2 = { delete: 1, count: 2, keys: 3, doesExist: 4 };
    const undefVal1: { k: number | undefined } = { k: undefined };
    const undefVal2: { k: number | undefined } = { k: undefined };

    const expected = [
      tsSame(r1, r2),
      tsDifferent(r1, r2),
      tsSame(r1, r1Alias),
      tsDifferent(r1, r1Alias),
      tsSame(empty1, empty2),
      tsDifferent(empty1, empty2),
      tsSame(empty1, emptyAlias),
      tsDifferent(empty1, emptyAlias),
      tsSame(empty1, r1),
      tsSame(r1, empty1),
      tsSame(arr1, arr2),
      tsDifferent(arr1, arr2),
      tsSame(arr1, arr1Alias),
      tsDifferent(arr1, arr1Alias),
      tsSame(list1, list2),
      tsDifferent(list1, list2),
      tsSame(list1, list1Alias),
      tsDifferent(list1, list1Alias),
      tsSame(empty1, arr1),
      tsSame(probeRecord1, probeRecord2),
      tsSame(probeRecord1, probeRecord1),
      tsSame(probeArray1, probeArray2),
      tsSame(probeArray1, probeArray1),
      tsSame(shadowed1, shadowed2),
      tsSame(shadowed1, shadowed1),
      tsSame(undefVal1, undefVal2),
      tsSame(undefVal1, undefVal1),
    ];

    const suite = await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/same.ts',
          `export function same(a: object, b: object) { return a === b; }
export function different(a: object, b: object) { return a !== b; }
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { same, different } from './same';

function _main() {
  const r1 = { count: 1 };
  const r2 = { count: 1 };
  const r1Alias = r1;
  const empty1: Record<string, number> = {};
  const empty2: Record<string, number> = {};
  const emptyAlias = empty1;
  const arr1: number[] = [];
  const arr2: number[] = [];
  const arr1Alias = arr1;
  const list1 = [1, 2];
  const list2 = [1, 2];
  const list1Alias = list1;
  const probeRecord1 = { value: '__hs_id_probe_1__' };
  const probeRecord2 = { value: '__hs_id_probe_1__' };
  const probeArray1 = ['__hs_id_probe_1__'];
  const probeArray2 = ['__hs_id_probe_1__'];
  const shadowed1 = { delete: 1, count: 2, keys: 3, doesExist: 4 };
  const shadowed2 = { delete: 1, count: 2, keys: 3, doesExist: 4 };
  const undefVal1: { k: number | undefined } = { k: undefined };
  const undefVal2: { k: number | undefined } = { k: undefined };

  const actual = [
    same(r1, r2),
    different(r1, r2),
    same(r1, r1Alias),
    different(r1, r1Alias),
    same(empty1, empty2),
    different(empty1, empty2),
    same(empty1, emptyAlias),
    different(empty1, emptyAlias),
    same(empty1, r1),
    same(r1, empty1),
    same(arr1, arr2),
    different(arr1, arr2),
    same(arr1, arr1Alias),
    different(arr1, arr1Alias),
    same(list1, list2),
    different(list1, list2),
    same(list1, list1Alias),
    different(list1, list1Alias),
    same(empty1, arr1),
    same(probeRecord1, probeRecord2),
    same(probeRecord1, probeRecord1),
    same(probeArray1, probeArray2),
    same(probeArray1, probeArray1),
    same(shadowed1, shadowed2),
    same(shadowed1, shadowed1),
    same(undefVal1, undefVal2),
    same(undefVal1, undefVal1),
  ];

  // Confirm probe leaves compared containers intact
  const empty1KeysAfter = Object.keys(empty1).length;
  const arr1LenAfter = arr1.length;
  const shadowedCountAfter = shadowed1.count;
  const undefHasKeyAfter = Object.keys(undefVal1).length;

  ht_return([
    ht_testResult(actual, ${JSON.stringify(expected)}, 'strict object equality matches TS'),
    ht_testResult(empty1KeysAfter, 0, 'empty record stays empty after probe'),
    ht_testResult(arr1LenAfter, 0, 'empty array stays empty after probe'),
    ht_testResult(shadowedCountAfter, 2, 'shadowed keys stay intact after probe'),
    ht_testResult(undefHasKeyAfter, 1, 'undefined-valued key stays present after probe'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      STRICT_EQUALITY_ON
    );

    const sameBrs = getBrsFile(suite.files, 'source/same.brs');
    expect(sameBrs).toContain('hs_strict_equal(');
    expect(sameBrs).toContain('not hs_strict_equal(');
    expect(sameBrs).not.toContain('hs_equal(');
  });

  it('matches TypeScript for nested and cyclic records and arrays', async () => {
    const shared = { label: 'client1' };
    const nested1 = { child: { label: 'client1' } };
    const nested2 = { child: { label: 'client1' } };
    const sharedWrap1 = { child: shared };
    const sharedWrap2 = { child: shared };

    const sharedArr = [1];
    const nestedArr1 = [[1]];
    const nestedArr2 = [[1]];
    const sharedArrWrap1 = [sharedArr];
    const sharedArrWrap2 = [sharedArr];

    const cyclicObj1: any = { tag: 'client1' };
    cyclicObj1.self = cyclicObj1;
    const cyclicObj2: any = { tag: 'client1' };
    cyclicObj2.self = cyclicObj2;

    const mutual1: any = { tag: 'client1' };
    const mutual2: any = { tag: 'client1' };
    mutual1.other = mutual2;
    mutual2.other = mutual1;

    const cyclicArr1: any[] = [];
    cyclicArr1.push(cyclicArr1);
    const cyclicArr2: any[] = [];
    cyclicArr2.push(cyclicArr2);

    const expected = [
      nested1 === nested2,
      nested1 !== nested2,
      nested1 === nested1,
      sharedWrap1 === sharedWrap2,
      sharedWrap1.child === sharedWrap2.child,
      sharedWrap1.child !== sharedWrap2.child,
      nestedArr1 === nestedArr2,
      nestedArr1 !== nestedArr2,
      sharedArrWrap1 === sharedArrWrap2,
      sharedArrWrap1[0] === sharedArrWrap2[0],
      cyclicObj1 === cyclicObj2,
      cyclicObj1 !== cyclicObj2,
      cyclicObj1 === cyclicObj1,
      cyclicObj1 === cyclicObj1.self,
      cyclicObj1.self === cyclicObj2.self,
      mutual1 === mutual2,
      mutual1.other === mutual2,
      mutual2.other === mutual1,
      cyclicArr1 === cyclicArr2,
      cyclicArr1 !== cyclicArr2,
      cyclicArr1 === cyclicArr1,
      cyclicArr1 === cyclicArr1[0],
      cyclicArr1[0] === cyclicArr2[0],
    ];

    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const shared = { label: 'client1' };
  const nested1 = { child: { label: 'client1' } };
  const nested2 = { child: { label: 'client1' } };
  const sharedWrap1 = { child: shared };
  const sharedWrap2 = { child: shared };

  const sharedArr = [1];
  const nestedArr1 = [[1]];
  const nestedArr2 = [[1]];
  const sharedArrWrap1 = [sharedArr];
  const sharedArrWrap2 = [sharedArr];

  type CyclicRecord = { tag: string; self?: CyclicRecord; other?: CyclicRecord };
  const cyclicObj1: CyclicRecord = { tag: 'client1' };
  cyclicObj1.self = cyclicObj1;
  const cyclicObj2: CyclicRecord = { tag: 'client1' };
  cyclicObj2.self = cyclicObj2;

  const mutual1: CyclicRecord = { tag: 'client1' };
  const mutual2: CyclicRecord = { tag: 'client1' };
  mutual1.other = mutual2;
  mutual2.other = mutual1;

  const cyclicArr1: any[] = [];
  cyclicArr1.push(cyclicArr1);
  const cyclicArr2: any[] = [];
  cyclicArr2.push(cyclicArr2);

  const actual = [
    nested1 === nested2,
    nested1 !== nested2,
    nested1 === nested1,
    sharedWrap1 === sharedWrap2,
    sharedWrap1.child === sharedWrap2.child,
    sharedWrap1.child !== sharedWrap2.child,
    nestedArr1 === nestedArr2,
    nestedArr1 !== nestedArr2,
    sharedArrWrap1 === sharedArrWrap2,
    sharedArrWrap1[0] === sharedArrWrap2[0],
    cyclicObj1 === cyclicObj2,
    cyclicObj1 !== cyclicObj2,
    cyclicObj1 === cyclicObj1,
    cyclicObj1 === cyclicObj1.self,
    cyclicObj1.self === cyclicObj2.self,
    mutual1 === mutual2,
    mutual1.other === mutual2,
    mutual2.other === mutual1,
    cyclicArr1 === cyclicArr2,
    cyclicArr1 !== cyclicArr2,
    cyclicArr1 === cyclicArr1,
    cyclicArr1 === cyclicArr1[0],
    cyclicArr1[0] === cyclicArr2[0],
  ];

  ht_return([
    ht_testResult(actual, ${JSON.stringify(expected)}, 'nested and cyclic strict equality matches TS'),
    ht_testResult(cyclicObj1.tag, 'client1', 'cyclic object fields remain intact'),
    ht_testResult(cyclicArr1.length, 1, 'cyclic array length remains intact'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      STRICT_EQUALITY_ON
    );
  });

  it.each([false, true])(
    'notifies Solid-style signal subscribers on newly allocated records and empty arrays (enableAsyncAwait=%s)',
    async (enableAsyncAwait) => {
      const tsRun = () => {
        const makeSignal = <T>(initial: T) => {
          let current = initial;
          let notifications = 0;
          return {
            get: () => current,
            set: (next: T) => {
              if (current === next) {
                return;
              }
              current = next;
              notifications++;
            },
            count: () => notifications,
          };
        };

        const rec = { count: 1 };
        const recSig = makeSignal(rec);
        recSig.set(rec);
        recSig.set({ count: 1 });
        recSig.set(recSig.get());
        recSig.set({ count: 1 });

        const list: number[] = [];
        const listSig = makeSignal(list);
        listSig.set(list);
        listSig.set([]);
        listSig.set(listSig.get());
        listSig.set([]);

        const sameMixed = (a: { count: number } | string, b: { count: number } | string) => a === b;
        const diffMixed = (a: { count: number } | string, b: { count: number } | string) => a !== b;
        const sameNullable = (a: { count: number } | undefined, b: { count: number } | undefined) => a === b;

        const mixed1: { count: number } | string = { count: 1 };
        const mixed2: { count: number } | string = { count: 1 };
        const mixedStr1: { count: number } | string = 'ok';
        const mixedStr2: { count: number } | string = 'ok';
        const nullable1: { count: number } | undefined = undefined;
        const nullable2: { count: number } | undefined = undefined;
        const nullable3: { count: number } | undefined = { count: 1 };
        const nullable4: { count: number } | undefined = { count: 1 };

        const u1: unknown = { count: 1 };
        const u2: unknown = { count: 1 };
        const uZero: unknown = 0;
        const uZeroStr: unknown = '0';
        const uFalse: unknown = false;
        const fnA = () => 1;
        const fnB = () => 1;

        return {
          recNotifications: recSig.count(),
          listNotifications: listSig.count(),
          checks: [
            sameMixed(mixed1, mixed2),
            diffMixed(mixed1, mixed2),
            sameMixed(mixed1, mixed1),
            sameMixed(mixedStr1, mixedStr2),
            sameMixed(mixed1, mixedStr1),
            sameNullable(nullable1, nullable2),
            sameNullable(nullable1, nullable3),
            sameNullable(nullable3, nullable4),
            sameNullable(nullable3, nullable3),
            u1 === u2,
            u1 !== u2,
            u1 === u1,
            uZero === uZeroStr,
            uZero === uFalse,
            fnA === fnB,
            fnA === fnA,
          ],
        };
      };

      const expected = tsRun();

      await transpileAndRunBrs(
        [
          new HsTestFile(
            'source/main.ts',
            `// hs:no-module
class Signal<T> {
  current: T;
  notifications = 0;

  constructor(initial: T) {
    this.current = initial;
  }

  get(): T {
    return this.current;
  }

  set(nextValue: T): void {
    if (this.current === nextValue) {
      return;
    }
    this.current = nextValue;
    this.notifications++;
  }
}

function sameMixed(a: { count: number } | string, b: { count: number } | string): boolean {
  return a === b;
}

function diffMixed(a: { count: number } | string, b: { count: number } | string): boolean {
  return a !== b;
}

function sameNullable(a: { count: number } | undefined, b: { count: number } | undefined): boolean {
  return a === b;
}

function _main() {
  const rec = { count: 1 };
  const recSig = new Signal<{ count: number }>(rec);
  recSig.set(rec);
  recSig.set({ count: 1 });
  recSig.set(recSig.get());
  recSig.set({ count: 1 });

  const list: number[] = [];
  const listSig = new Signal<number[]>(list);
  listSig.set(list);
  listSig.set([]);
  listSig.set(listSig.get());
  listSig.set([]);

  const mixed1: { count: number } | string = { count: 1 };
  const mixed2: { count: number } | string = { count: 1 };
  const mixedStr1: { count: number } | string = 'ok';
  const mixedStr2: { count: number } | string = 'ok';
  const nullable1: { count: number } | undefined = undefined;
  const nullable2: { count: number } | undefined = undefined;
  const nullable3: { count: number } | undefined = { count: 1 };
  const nullable4: { count: number } | undefined = { count: 1 };

  const u1: unknown = { count: 1 };
  const u2: unknown = { count: 1 };
  const uZero: unknown = 0;
  const uZeroStr: unknown = '0';
  const uFalse: unknown = false;
  const fnA = () => 1;
  const fnB = () => 1;

  const checks = [
    sameMixed(mixed1, mixed2),
    diffMixed(mixed1, mixed2),
    sameMixed(mixed1, mixed1),
    sameMixed(mixedStr1, mixedStr2),
    sameMixed(mixed1, mixedStr1),
    sameNullable(nullable1, nullable2),
    sameNullable(nullable1, nullable3),
    sameNullable(nullable3, nullable4),
    sameNullable(nullable3, nullable3),
    u1 === u2,
    u1 !== u2,
    u1 === u1,
    uZero === uZeroStr,
    uZero === uFalse,
    fnA === fnB,
    fnA === fnA,
  ];

  ht_return([
    ht_testResult(recSig.notifications, ${expected.recNotifications}, 'signal notifies for distinct equal records'),
    ht_testResult(listSig.notifications, ${expected.listNotifications}, 'signal notifies for distinct empty arrays'),
    ht_testResult(checks, ${JSON.stringify(expected.checks)}, 'generic, union, unknown, and closure equality matches TS'),
  ]);
}
`
          ),
        ],
        undefined,
        true,
        undefined,
        false,
        { transpileOptions: { strictObjectEquality: true, enableAsyncAwait } }
      );
    }
  );

  it('preserves explicit value-comparison callers (hs_equal and hs_Set compare) and default opt-in behavior', async () => {
    const defaultSuite = await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/same.ts',
          `export function same(a: object, b: object) { return a === b; }
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { same } from './same';

function _main() {
  ht_return([
    ht_testResult(same({ count: 1 }, { count: 1 }), true, 'default mode preserves structural hs_equal'),
    ht_testResult(same([], []), true, 'default mode preserves structural empty array equality'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      STRICT_EQUALITY_OFF
    );

    const defaultSameBrs = getBrsFile(defaultSuite.files, 'source/same.brs');
    expect(defaultSameBrs).toContain('hs_equal(');
    expect(defaultSameBrs).not.toContain('hs_strict_equal(');

    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function hs_equal(a: any, b: any): boolean;

function _main() {
  const a = { count: 1 };
  const b = { count: 1 };
  const c = { count: 2 };
  const arrA = [1, 2];
  const arrB = [1, 2];
  const cyclic: any = { tag: 'client1' };
  // hs:disable-next-line HS-1163
  cyclic.self = cyclic;

  let setHasEqual = false;
  let setHasDifferent = false;
  let setDeletedEqual = false;
  let setSizeAfterDelete = -1;
  hs_native_roku(\`
    compareSet = hs_Set([a], "compare")
    setHasEqual = compareSet.has(b)
    setHasDifferent = compareSet.has(c)
    setDeletedEqual = compareSet.delete(b)
    setSizeAfterDelete = compareSet.size
  \`);

  ht_return([
    ht_testResult(a === b, false, 'strictObjectEquality === uses reference identity'),
    ht_testResult(hs_equal(a, b), true, 'explicit hs_equal keeps structural record comparison'),
    ht_testResult(hs_equal(a, c), false, 'explicit hs_equal detects differing record fields'),
    ht_testResult(hs_equal(arrA, arrB), true, 'explicit hs_equal keeps structural array comparison'),
    ht_testResult(hs_equal(cyclic, cyclic), true, 'explicit hs_equal short-circuits identical cyclic reference'),
    ht_testResult(setHasEqual, true, 'hs_Set compare mode matches equal record by value'),
    ht_testResult(setHasDifferent, false, 'hs_Set compare mode rejects differing record'),
    ht_testResult(setDeletedEqual, true, 'hs_Set compare mode deletes matching record by value'),
    ht_testResult(setSizeAfterDelete, 0, 'hs_Set compare mode size updates after delete'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      STRICT_EQUALITY_ON
    );
  });
});
