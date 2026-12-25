import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

async function runStore(members: string, main: string, declaration = 'Store') {
  const result = await transpileAndRunBrs([
    new HsTestFile('source/store.ts', `export class ${declaration} { ${members} }`),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { Store } from './store';
      function _main() {
        const store = new Store();
        ${main}
      }
    `)
  ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait: true } });
  return result.files.find(file => file.path === 'source/store.brs')!.contents;
}

describe('private Map value loops', () => {
  it('takes a fresh ordered snapshot for each loop, even when nested', async () => {
    const code = await runStore(`
      private byId = new Map<string, number>();
      read() {
        const seen: number[] = [];
        this.byId.set('a', 1);
        this.byId.set('b', 2);
        this.byId.set('c', 3);
        this.byId.set('a', 4);
        this.byId.delete('b');
        this.byId.set('b', 5);
        for (const outer of this.byId.values()) {
          seen.push(outer);
          if (outer === 4) {
            this.byId.delete('c');
            this.byId.set('b', 6);
            this.byId.set('d', 7);
            for (const inner of this.byId.values()) { seen.push(inner); }
            this.byId.clear();
          }
        }
        for (const remaining of this.byId.values()) { seen.push(remaining); }
        return seen;
      }
    `, 'ht_return([ht_testResult(store.read(), [4, 4, 6, 7, 3, 5])]);');
    expect(code.match(/in m\.byId\.valuesArray\(\)/g)).toHaveLength(3);
    expect(code).not.toContain('hs_iterable_toArray');
  });

  it('keeps dispatch for exposed and replaced Maps, getters, parameters and Sets', async () => {
    const code = await runStore(`
      public visible = new Map<string, number>();
      private shared = new Map<string, number>();
      private replaced = new Map<string, number>();
      private tags = new Set<number>();
      private reads = 0;
      private get current() {
        this.reads++;
        return this.visible;
      }
      expose() { return this.shared; }
      reset(next: Map<string, number>) { this.replaced = next; }
      read(other: Map<string, number>) {
        const seen: number[] = [];
        for (const v of this.visible.values()) { seen.push(v); }
        for (const v of this.shared.values()) { seen.push(v); }
        for (const v of this.replaced.values()) { seen.push(v); }
        for (const v of this.tags.values()) { seen.push(v); }
        for (const v of this.current.values()) { seen.push(v); }
        for (const v of other.values()) { seen.push(v); }
        seen.push(this.reads);
        return seen;
      }
    `, `
      const other = new Map<string, number>();
      other.set('k', 3);
      store.visible.set('k', 1);
      store.expose().set('k', 2);
      store.reset(other);
      ht_return([ht_testResult(store.read(other), [1, 2, 3, 1, 3, 1])]);
    `);
    expect(code.match(/hs_iterable_toArray\(/g)).toHaveLength(6);
    expect(code).not.toContain('.valuesArray()');
  });

  it.each([
    ['direct assignment', "this.items.values = this.items['keys'];", ''],
    ['a local alias', "const alias = this.items; alias.values = alias['keys'];", ''],
    ['a forEach callback', "this.items.forEach((value, key, map) => { map.values = map['keys']; });", ''],
    ['indexed access in another file', '', "const alias = store['items']; alias.values = alias['keys'];"],
    ['a widened object', '', `
      const view: object = store;
      const alias = (view as { items: Map<number, number> }).items;
      alias.values = alias['keys'];
    `],
    ['an interface argument', '', `
      interface Reader { read(): number[] }
      const replace = (view: Reader) => {
        const alias = (view as unknown as { items: Map<number, number> }).items;
        alias.values = alias['keys'];
      };
      replace(store);
    `],
    ['a generic argument', '', `
      const replace = <T>(view: T) => {
        const alias = (view as unknown as { items: Map<number, number> }).items;
        alias.values = alias['keys'];
      };
      replace(store);
    `],
    ['an array alias', '', `
      const stores = [store];
      const views: object[] = stores;
      const alias = (views[0] as { items: Map<number, number> }).items;
      alias.values = alias['keys'];
    `],
    ['a logical expression assigned to an object', '', `
      const stores: Store[] = [];
      const source: object = stores[0] || store;
      const alias = (source as { items: Map<number, number> }).items;
      alias.values = alias['keys'];
    `],
    ['an object shorthand', '', `
      const box: { store: object } = { store };
      const alias = (box.store as { items: Map<number, number> }).items;
      alias.values = alias['keys'];
    `],
    ['a dynamic variable', '', `
      const source: any = store;
      const key: string = 'items';
      // hs:disable-next-line HS-1163
      const alias: Map<number, number> = source[key];
      alias.values = alias['keys'];
    `],
    ['an untyped argument', '', `
      const replace = (source: any) => {
        // hs:disable-next-line HS-1163
        const alias: Map<number, number> = source.items;
        alias.values = alias['keys'];
      };
      replace(store);
    `],
    ['a cast in another file', '', "const alias = (store as unknown as { items: Map<number, number> }).items; alias.values = alias['keys'];"],
    ['Object.assign in another file', '', `
      const replacement = new Map<number, number>();
      replacement.values = replacement['keys'];
      Object.assign(store, { items: replacement });
    `]
  ])('respects a values override through %s', async (_, setup, override) => {
    const code = await runStore(`
      private items = new Map<number, number>();
      read() {
        this.items.set(9, 4);
        ${setup}
        const seen: number[] = [];
        for (const v of this.items.values()) { seen.push(v); }
        return seen;
      }
    `, `
      ${override}
      ht_return([ht_testResult(store.read(), [9])]);
    `);
    expect(code).toContain('hs_iterable_toArray(m.items.values())');
  });

  it('recognizes indexed access on a generic instance', async () => {
    const code = await runStore(`
      private items = new Map<number, T>();
      read() {
        const seen: T[] = [];
        for (const v of this.items.values()) { seen.push(v); }
        return seen;
      }
    `, `
      const typed = new Store<number>();
      const alias = typed['items'];
      alias.set(9, 4);
      alias.values = alias['keys'];
      ht_return([ht_testResult(typed.read(), [9])]);
    `, 'Store<T>');
    expect(code).toContain('hs_iterable_toArray(m.items.values())');
  });

  it('keeps stored iterators, async loops and dynamic receivers on the iterator path', async () => {
    const code = await runStore(`
      private byId: Map<string, number> = new Map();
      read() {
        const seen: number[] = [];
        this.byId.set('k', 1);
        const saved = this.byId.values();
        this.byId.set('k', 2);
        for (const value of saved) { seen.push(value); }
        for (const value of saved) { seen.push(value); }
        for (const value of this.byId.values()) { seen.push(value); }
        return seen;
      }
      async sum() {
        let sum = 0;
        for (const value of this.byId.values()) {
          const item = await value;
          sum += item;
        }
        return sum;
      }
      fromDynamic(source: any) {
        const seen: number[] = [];
        for (const value of (source as Map<string, number>).values()) { seen.push(value); }
        return seen;
      }
      captured() {
        return () => {
          const seen: number[] = [];
          for (const value of this.byId.values()) { seen.push(value); }
          return seen;
        };
      }
    `, 'ht_return([ht_testResult(store.read(), [1, 2])]);');
    expect(code).toContain('saved = m.byId.values()');
    expect(code.match(/hs_iterable_toArray\(m\.byId\.values\(\)\)/g)).toHaveLength(2);
    expect(code).toContain('hs_iterable_toArray(source.values())');
    expect(code.match(/\.valuesArray\(\)/g)).toHaveLength(1);
  });
});
