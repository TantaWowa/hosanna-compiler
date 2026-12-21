import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Map key normalization', () => {
  it('sanity: keeps mixed keys distinct and in JavaScript order after updates, deletion and reinsertion', async () => {
    const keys = ['row', 'Row', 1, '1', false, 'false', '', '__proto__', 'constructor',
      'addReplace', 'delete', 'doesExist', 'clear', 'n:1', 's:row', 'null'];
    const expected = new Map(keys.map((key, index) => [key, index]));
    expected.set('Row', 40);
    expected.delete(1);
    expected.set(1, 50);
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          type Key = string | number | boolean | undefined;
          const keys: Key[] = ${JSON.stringify(keys)};
          const map = new Map<Key, number>();
          for (let i = 0; i < keys.length; i++) map.set(keys[i], i);
          map.set("Row", 40);
          const removed = map.delete(1);
          const absent = !map.has(1) && map.get(1) === undefined && !map.delete(1);
          const retained = map.get("1");
          map.set(1, 50);
          const entries = Array.from(map.entries());
          map.set(undefined, 60);
          const results = [
            ht_testResult(removed, true),
            ht_testResult(absent, true),
            ht_testResult(retained, ${expected.get('1')}),
            ht_testResult(entries, ${JSON.stringify([...expected])}),
            ht_testResult(map.get("null"), ${expected.get('null')}),
            ht_testResult(map.get(undefined), 60),
            ht_testResult(map.size, ${expected.size + 1})
          ];
          map.clear();
          map.set("a", 7);
          map.set("A", 8);
          results.push(ht_testResult(Array.from(map), [["a", 7], ["A", 8]]));
          ht_return(results);
        }`),
    ]);
  });

  it('sanity: shares numeric keys across boxed and unboxed values, signed zero and repeated NaN results', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const keys = [-42, -0, 12.5, 12345678];
          const map = new Map<number, string>();
          map.set(keys[0], "negative");
          map.set(keys[1], "zero");
          map.set(0, "updated");
          map.set(keys[2], "fraction");
          map.set(keys[3], "large");
          map.set(1.000001, "close");
          map.set(1.000002, "closer");
          map.set(3 / 3, "one");
          map.set(0xff102030, "wide");
          map.set(0xff102031, "adjacent");
          // hs:disable-next-line HS-1105
          const firstNaN = Number("missing");
          // hs:disable-next-line HS-1105
          const secondNaN = Number("invalid");
          map.set(firstNaN, "nan");
          map.set(secondNaN, "nan again");
          ht_return([
            ht_testResult(map.size, 10),
            ht_testResult(map.get(-42), "negative"),
            ht_testResult(map.get(-0), "updated"),
            ht_testResult(map.get(0), "updated"),
            ht_testResult(map.get(12.5), "fraction"),
            ht_testResult(map.get(12345678), "large"),
            ht_testResult(map.get(1.000001), "close"),
            ht_testResult(map.get(1.000002), "closer"),
            ht_testResult(map.get(1), "one"),
            ht_testResult(map.get(4279246896), "wide"),
            ht_testResult(map.get(4279246897), "adjacent"),
            ht_testResult(map.get(firstNaN), "nan again")
          ]);
        }`),
    ]);
  });

  it('sanity: separates string lookalikes from framework IDs and plain object references', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const a = { value: 1 };
          const b = { value: 1 };
          const identified = { _hid: "item", id: "other" };
          const array = [1];
          const map = new Map<object | string, number>();
          map.set(a, 1);
          map.set(b, 2);
          map.set(identified, 3);
          map.set({ _hid: "item" }, 4);
          map.set({ __oid: "item" }, 5);
          map.set({ id: "item" }, 6);
          map.set("__IHID__:item", 7);
          map.set("o:item", 8);
          map.set("i:item", 9);
          map.set("[object Object]", 10);
          a.value = 2;
          const first = map.get(a);
          const missing = map.has({ value: 1 });
          map.delete(a);
          const gone = map.get(a);
          map.set(a, 11);
          map.set(array, 12);
          array.push(2);
          const results = [
            ht_testResult(first, 1),
            ht_testResult(gone, undefined),
            ht_testResult(missing, false),
            ht_testResult(map.get(b), 2),
            ht_testResult(map.get(identified), 4),
            ht_testResult(map.get({ __oid: "item" }), 5),
            ht_testResult(map.get({ id: "item" }), 6),
            ht_testResult(map.get(array), 12),
            ht_testResult(map.has([1, 2]), false),
            ht_testResult(Array.from(map.values()), [2, 4, 5, 6, 7, 8, 9, 10, 11, 12])
          ];
          map.clear();
          results.push(ht_testResult(map.has(b), false));
          map.set(b, 13);
          results.push(ht_testResult(Array.from(map.values()), [13]));
          ht_return(results);
        }`),
    ]);
  });
});
