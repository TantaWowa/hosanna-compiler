import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Map/Set with IHsIdentifiable keys', async () => {
  it('warns and lowers WeakMap to hs_Map semantics on Roku', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const key: any = { id: "key" };
          const map = new WeakMap<any, number>();
          map.set(key, 7);
          ht_return([map.get(key)]);
        }
        `),
    ], /WeakMapConvertedToHsMap.*new WeakMap\(\)/);
  });

  it('WeakMap uses Map behavior at runtime', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const key: any = { id: "key" };
          const missing: any = { id: "missing" };
          const map = new WeakMap<any, number>();
          map.set(key, 7);
          ht_return([
            ht_testResult(map.has(key), true),
            ht_testResult(map.get(key), 7),
            ht_testResult(map.has(missing), false),
            ht_testResult(map.delete(key), true),
            ht_testResult(map.has(key), false),
          ]);
        }
        `),
    ]);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
    expect(mainSource).toContain('hs_Map()');
    expect(mainSource).not.toContain('WeakMap(');
  });

  it('Map basic operations with string keys', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const map = new Map<string, number>();
          map.set("a", 1);
          map.set("b", 2);
          map.set("a", 3); // overwrite
          const hadA = map.has("a");
          const hadC = map.has("c");
          const ga = map.get("a");
          const gb = map.get("b");
          const delB = map.delete("b");
          const delC = map.delete("c");
          const keysArr = Array.from(map.keys());
          const valuesArr = Array.from(map.values());
          // hs:disable-next-line HS-1163
          const items = (map as any).items();
          ht_return([
            ht_testResult(map.size, 1),
            ht_testResult(hadA, true),
            ht_testResult(hadC, false),
            ht_testResult(ga, 3),
            ht_testResult(gb, 2),
            ht_testResult(delB, true),
            ht_testResult(delC, false),
            ht_testResult(keysArr.length, 1),
            ht_testResult(valuesArr.length, 1),
            // hs:disable-next-line HS-1163
            ht_testResult(items.length, 1),
            // hs:disable-next-line HS-1163
            ht_testResult(items[0].key, "a"),
            // hs:disable-next-line HS-1163
            ht_testResult(items[0].value, 3),
          ]);
        }
        `),
    ]);
  });

  it('Map keys, values, and entries return stateful iterators', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const pendingRequests = new Map<string, number>();
          pendingRequests.set("request-1", 10);
          pendingRequests.set("request-2", 20);

          const keys = pendingRequests.keys();
          const firstKey = keys.next();
          const secondKey = keys.next();
          const finishedKeys = keys.next();

          const values = pendingRequests.values();
          const firstValue = values.next();
          const entries = pendingRequests.entries();
          const firstEntry = entries.next();

          ht_return([
            ht_testResult(firstKey.value, "request-1"),
            ht_testResult(firstKey.done, false),
            ht_testResult(secondKey.value, "request-2"),
            ht_testResult(secondKey.done, false),
            ht_testResult(finishedKeys.value, undefined),
            ht_testResult(finishedKeys.done, true),
            ht_testResult(firstValue.value, 10),
            ht_testResult(firstValue.done, false),
            ht_testResult(firstEntry.value, ["request-1", 10]),
            ht_testResult(firstEntry.done, false),
          ]);
        }
        `),
    ]);
  });

  it('Map.forEach follows the JavaScript callback contract', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const pendingRequests = new Map<string, string>();
          pendingRequests.set("request-1", "pending-1");
          pendingRequests.set("request-2", "pending-2");
          const requestIds: string[] = [];
          const pendingValues: string[] = [];
          const callbackMaps: Map<string, string>[] = [];

          pendingRequests.forEach((pending, requestId, callbackMap) => {
            requestIds.push(requestId);
            pendingValues.push(pending);
            callbackMaps.push(callbackMap);
          });

          ht_return([
            ht_testResult(requestIds, ["request-1", "request-2"]),
            ht_testResult(pendingValues, ["pending-1", "pending-2"]),
            ht_testResult(callbackMaps[0] === pendingRequests, true),
            ht_testResult(callbackMaps[1] === pendingRequests, true),
          ]);
        }
        `),
    ]);
  });

  it('Map iterators work with Array.from and for-of', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const map = new Map<string, number>();
          map.set("a", 1);
          map.set("b", 2);
          const iteratedKeys: string[] = [];
          const iteratedEntries: [string, number][] = [];
          const destructuredEntries: [string, number][] = [];

          for (const key of map.keys()) {
            iteratedKeys.push(key);
          }
          for (const entry of map.entries()) {
            iteratedEntries.push(entry);
          }
          for (const [key, value] of map.entries()) {
            destructuredEntries.push([key, value]);
          }

          ht_return([
            ht_testResult(Array.from(map), [["a", 1], ["b", 2]]),
            ht_testResult(Array.from(map.keys()), ["a", "b"]),
            ht_testResult(Array.from(map.values()), [1, 2]),
            ht_testResult(Array.from(map.entries()), [["a", 1], ["b", 2]]),
            ht_testResult(iteratedKeys, ["a", "b"]),
            ht_testResult(iteratedEntries, [["a", 1], ["b", 2]]),
            ht_testResult(destructuredEntries, [["a", 1], ["b", 2]]),
          ]);
        }
        `),
    ]);
  });

  it('Set iterators and forEach follow the JavaScript callback contract', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const set = new Set<string>(["a", "b"]);
          const values = set.values();
          const firstValue = values.next();
          const callbackValues: string[] = [];
          const callbackKeys: string[] = [];
          const callbackSets: Set<string>[] = [];

          set.forEach((value, key, callbackSet) => {
            callbackValues.push(value);
            callbackKeys.push(key);
            callbackSets.push(callbackSet);
          });

          ht_return([
            ht_testResult(firstValue.value, "a"),
            ht_testResult(firstValue.done, false),
            ht_testResult(Array.from(set.keys()), ["a", "b"]),
            ht_testResult(Array.from(set.values()), ["a", "b"]),
            ht_testResult(Array.from(set.entries()), [["a", "a"], ["b", "b"]]),
            ht_testResult(callbackValues, ["a", "b"]),
            ht_testResult(callbackKeys, ["a", "b"]),
            ht_testResult(callbackSets[0] === set, true),
            ht_testResult(callbackSets[1] === set, true),
          ]);
        }
        `),
    ]);
  });

  it('Set basic operations with primitive values', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main(){
          const s = new Set<number>();
          s.add(1);
          s.add(2);
          s.add(1); // duplicate ignored
          const had1 = s.has(1);
          const had3 = s.has(3);
          const del2 = s.delete(2);
          const del3 = s.delete(3);
          const valuesArr = Array.from(s.values());
          ht_return([
            ht_testResult(s.size, 1),
            ht_testResult(had1, true),
            ht_testResult(had3, false),
            ht_testResult(del2, true),
            ht_testResult(del3, false),
            ht_testResult(valuesArr.length, 1),
            ht_testResult(valuesArr[0], 1),
          ]);
        }
        `),
    ]);
  });

  it('Map treats objects with same _hid as the same key', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        interface IHsIdentifiable {
          id: string;
          _hid?: string;
        }
        function _main(){
          const a: IHsIdentifiable = { id: "a", _hid: '1' };
          const b: IHsIdentifiable = { id: "b", _hid: '1' }; // same _hid as a
          const c: IHsIdentifiable = { id: "c", _hid: '2' };
          const map = new Map<IHsIdentifiable, number>();
          map.set(a, 10);
          map.set(b, 20); // overwrites value for _hid '1'
          map.set(c, 30);
          ht_return([
            ht_testResult(map.size, 2),
            ht_testResult(map.get(a), 20),
            ht_testResult(map.get(b), 20),
            ht_testResult(map.get(c), 30),
            ht_testResult(map.has(a), true),
            ht_testResult(map.has(b), true),
            ht_testResult(map.delete(b), true),
            ht_testResult(map.has(a), false),
            ht_testResult(map.has(b), false),
            ht_testResult(map.size, 1),
          ]);
        }
        `),
    ]);
  });

  it('Set treats objects with same _hid as the same entry', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        interface IHsIdentifiable {
          id: string;
          _hid?: string;
        }
        function _main(){
          const a: IHsIdentifiable = { id: "a", _hid: '1' };
          const b: IHsIdentifiable = { id: "b", _hid: '1' }; // same _hid as a
          const c: IHsIdentifiable = { id: "c", _hid: '2' };
          const s = new Set<IHsIdentifiable>();
          s.add(a);
          s.add(b); // should not increase size
          s.add(c);
          ht_return([
            ht_testResult(s.size, 2),
            ht_testResult(s.has(a), true),
            ht_testResult(s.has(b), true),
            ht_testResult(s.has(c), true),
            ht_testResult(s.delete(b), true),
            ht_testResult(s.has(a), false),
            ht_testResult(s.has(b), false),
            ht_testResult(s.size, 1),
          ]);
        }
        `),
    ]);
  });

  it('Set treats objects with ifAssociativeArray+id as same entry (fake node / visited-list)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        declare function CreateObject(type: string, subtype?: string): any;
        function _main(){
          const n1: any = CreateObject('roAssociativeArray');
          // hs:disable-next-line HS-1163
          n1.id = 'v1';
          const n2: any = CreateObject('roAssociativeArray');
          // hs:disable-next-line HS-1163
          n2.id = 'v1'; // same id as n1 (no _hid, so id fallback applies)
          const n3: any = CreateObject('roAssociativeArray');
          // hs:disable-next-line HS-1163
          n3.id = 'v2';
          const visited = new Set<any>();
          visited.add(n1);
          visited.add(n2); // should not increase size (same id)
          visited.add(n3);
          ht_return([
            ht_testResult(visited.size, 2),
            ht_testResult(visited.has(n1), true),
            ht_testResult(visited.has(n2), true),
            ht_testResult(visited.has(n3), true),
            ht_testResult(visited.delete(n2), true),
            ht_testResult(visited.has(n1), false),
            ht_testResult(visited.size, 1),
          ]);
        }
        `),
    ]);
  });

  it('Map.clear and Set.clear reset state', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        interface IHsIdentifiable { id: string; _hid?: string; }
        function _main(){
          const map = new Map<IHsIdentifiable, number>();
          const a: IHsIdentifiable = { id: 'a', _hid: '1' };
          const b: IHsIdentifiable = { id: 'b', _hid: '2' };
          map.set(a, 1);
          map.set(b, 2);
          map.clear();
          const s = new Set<IHsIdentifiable>();
          s.add(a);
          s.add(b);
          s.clear();
          ht_return([
            ht_testResult(map.size, 0),
            ht_testResult(map.has(a), false),
            ht_testResult(map.has(b), false),
            ht_testResult(s.size, 0),
            ht_testResult(s.has(a), false),
            ht_testResult(s.has(b), false),
          ]);
        }
        `),
    ]);
  });
});
