import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Map constructor', () => {
  it('sanity: Map initializes computed tuples in insertion order, including undefined values', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const items = [
            { id: "all", label: "initial" },
            { id: "empty", label: undefined },
            { id: "all", label: "All topics" }
          ];
          const labels = new Map(items.map(item => [item.id, item.label]));
          ht_return([
            ht_testResult(labels.size, 2),
            ht_testResult(labels.get("all"), "All topics"),
            ht_testResult(Array.from(labels.keys()), ["all", "empty"]),
            ht_testResult(Array.from(labels.values()), ["All topics", undefined]),
            ht_testResult(labels.has("empty"), true),
            ht_testResult(labels.get("empty"), undefined),
            ht_testResult(labels.has("missing"), false)
          ]);
        }`),
    ]);
  });

  it('sanity: Map accepts empty input and uses set semantics for supported keys and internal entries', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        function _main() {
          const key = { _hid: 12 };
          const objectKey = { __oid: 12 };
          const itemKey = { id: "twelve" };
          const pairs: any = [[7, "seven"], [false, "false"], [key, undefined],
            [objectKey, "object"], [itemKey, "item"]];
          const map = new Map(pairs);
          // hs:disable-next-line HS-1163
          const copy = new Map((map as any).items());
          ht_return([
            ht_testResult(new Map().size, 0),
            ht_testResult(new Map([]).size, 0),
            ht_testResult(new Map(undefined).size, 0),
            ht_testResult(copy.size, 5),
            ht_testResult(copy.get(7), "seven"),
            ht_testResult(copy.get(false), "false"),
            ht_testResult(copy.get(objectKey), "object"),
            ht_testResult(copy.get(itemKey), "item"),
            ht_testResult(copy.has(key), true),
            ht_testResult(copy.get(key), undefined)
          ]);
        }`),
    ]);
  });
});
