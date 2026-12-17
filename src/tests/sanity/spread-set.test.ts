import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Set array spread', () => {
  it('sanity: spreads Set values in insertion order instead of wrapper keys', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function stages() {
          return new Set(['splash', 'login', 'main', 'login']);
        }
        function _main() {
          const values = new Set(['z', 'a', 'z', 'b']);
          const spread = [...values];
          values.delete('a');
          values.add('a');
          ht_return([
            ht_testResult(spread, ['z', 'a', 'b']),
            ht_testResult([...values], ['z', 'b', 'a']),
            ht_testResult([...stages()], ['splash', 'login', 'main']),
            ht_testResult([0, ...new Set([2, 1, 2]), 3], [0, 2, 1, 3]),
            ht_testResult([...new Set<string>()], []),
            ht_testResult(JSON.parse(JSON.stringify([...stages()])), ['splash', 'login', 'main'])
          ]);
        }
      `),
    ]);
  });
});
