import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('reference conditions', () => {
  it('sanity: tests typed references against invalid and retains ambiguous truthiness', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Item { id: number; }
      interface State { item?: Item; list?: number[]; mixed?: Item | number; }
      function score(s: State) {
        let n = 0;
        if (s.item) n++;
        if (!s.list) n++;
        if (s.list && s.item) n++;
        if (s.mixed) n++;
        return n;
      }
      function other(input: any) {
        if (input) return 1;
        return 0;
      }
      function _main() {
        ht_return([
          ht_testResult(score({}), 1),
          ht_testResult(score({item: {id: 1}, list: [], mixed: 0}), 2),
          ht_testResult(score({item: {id: 1}, mixed: {id: 1}}), 3),
          ht_testResult(other(0), 0),
          ht_testResult(other(''), 0)
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('s.item <> invalid');
    expect(code).toContain('s.list = invalid');
    expect(code).toContain('s.list <> invalid');
    expect(code).toContain('hs_truthy(s.mixed)');
    expect(code).toContain('hs_truthy(input)');
  });

  it('sanity: preserves reference values and short-circuit evaluation', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Item { id: number; }
      function choose(item: Item | undefined, fallback: Item, log: number[]) {
        const selected = item || fallback;
        if (item && log.push(item.id) > 0) return selected.id;
        if (!item) return selected.id;
        return 0;
      }
      function _main() {
        const log: number[] = [];
        ht_return([
          ht_testResult(choose(undefined, {id: 7}, log), 7),
          ht_testResult(choose({id: 3}, {id: 7}, log), 3),
          ht_testResult(log, [3])
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if (item = invalid)');
    expect(code).toContain('item <> invalid');
    expect(code).toContain('hs_logical_value_or(');
  });

  it('sanity: keeps runtime checks for unset locals and primitive-compatible types', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Item { id: number; }
      interface Sized { length: number; }
      function score(value: Sized, input: Item | number) {
        let unset: Item;
        let n = 0;
        if (unset) n++;
        if (value) n++;
        if (!input) n++;
        return n;
      }
      function _main() {
        ht_return([ht_testResult(score('', 0), 1), ht_testResult(score('a', {id: 1}), 1)]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('hs_truthy(unset)');
    expect(code).toContain('hs_truthy(value)');
    expect(code).toContain('hs_truthy(input)');
  });

  it('sanity: checks declared and inferred collections directly, including empty collections', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function score(map?: Map<string, number>, set?: Set<string>) {
        let n = 0;
        if (map) n++;
        if (!set) n++;
        if (map && set) n++;
        return n;
      }
      function readOnly(map: ReadonlyMap<string, number>, set: ReadonlySet<string>) {
        if (map && set) return 1;
        return 0;
      }
      function _main() {
        const values = new Map();
        const keys = new Set();
        const inferred = new Map<string, number>();
        let n = 0;
        if (values) n++;
        if (!keys) n++;
        if (inferred) n++;
        ht_return([
          ht_testResult(n, 2),
          ht_testResult(score(), 1),
          ht_testResult(score(inferred), 2),
          ht_testResult(score(inferred, new Set<string>()), 2),
          ht_testResult(readOnly(inferred, new Set<string>()), 1)
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if (map <> invalid)');
    expect(code).toContain('if (set = invalid)');
    expect(code.match(/\(map <> invalid\) and \(set <> invalid\)/g)).toHaveLength(2);
    expect(code).toContain('if (values <> invalid)');
    expect(code).toContain('if (keys = invalid)');
    expect(code).toContain('if (inferred <> invalid)');
  });

  it('sanity: specializes records only when no primitive satisfies the declared type', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      type Dictionary = Record<string, number>;
      function score(dict?: Dictionary, named?: Record<'id', number>) {
        let n = 0;
        if (dict) n++;
        if (!named) n++;
        return n;
      }
      function fallback(indexed: Record<number, string>, sized: Record<'length', number>, empty: Record<never, number>) {
        let n = 0;
        if (indexed) n++;
        if (!sized) n++;
        if (empty) n++;
        return n;
      }
      function _main() {
        ht_return([
          ht_testResult(score(), 1),
          ht_testResult(score({}, {id: 1}), 1),
          ht_testResult(fallback('', '', false), 1),
          ht_testResult(fallback('a', 'a', 0), 1)
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if (dict <> invalid)');
    expect(code).toContain('if (named = invalid)');
    expect(code).toContain('hs_truthy(indexed)');
    expect(code).toContain('hs_truthy(sized)');
    expect(code).toContain('hs_truthy(empty)');
  });

  it('sanity: does not treat a locally named Map or Set as a standard collection', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function score(input: string) {
        interface Map { length: number; }
        type Set = { length: number };
        const map: Map = input;
        const set: Set = input;
        let n = 0;
        if (map) n++;
        if (!set) n++;
        return n;
      }
      function _main() {
        ht_return([ht_testResult(score(''), 1), ht_testResult(score('a'), 1)]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('hs_truthy(map)');
    expect(code).toContain('hs_truthy(set)');
  });

  it('sanity: handles primitive instantiations of generic records and dynamic initializers', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function keyed<K extends string>(record: Record<K, number>) {
        if (record) return 1;
        return 0;
      }
      function indexed<T>(entries: Record<number, T>) {
        if (!entries) return 1;
        return 0;
      }
      function sized<T>(item: {length: T}) {
        if (item) return 1;
        return 0;
      }
      function dynamicInput(input: any) {
        const cache: Map<string, number> = input;
        if (cache) return 1;
        return 0;
      }
      function _main() {
        ht_return([
          ht_testResult(keyed<'length'>(''), 0),
          ht_testResult(indexed<string>(''), 1),
          ht_testResult(sized<number>(''), 0),
          ht_testResult(dynamicInput(false), 0)
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    for (const value of ['record', 'entries', 'item', 'cache']) {
      expect(code).toContain('hs_truthy(' + value + ')');
    }
  });
});
