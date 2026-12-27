import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

/**
 * Runtime coverage for hs_for_in_rhs used by for-in lowering: plain AA identity,
 * string index list, empty iteration for unsupported runtime values.
 */
describe('FOR-IN hs_for_in_rhs runtime', () => {
  it('visits poster dictionary keys and reads the corresponding URIs', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface ISGNPoster { uri: string }
        function _main() {
          const posters: Record<string, ISGNPoster> = { first: { uri: 'a' }, second: { uri: 'b' } };
          const visited: Record<string, string> = {};
          for (const key in posters) {
            visited[key] = posters[key].uri;
          }
          ht_return([ht_testResult(visited, { first: 'a', second: 'b' })]);
        }
      `),
    ], undefined, true, undefined, false, { diagnosticSeverityOverrides: { 'HS-1122': 'error' } });
  });

  it('plain object for-in still visits keys and supports delete-during-loop (live AA)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj: Record<string, number> = { a: 1, b: 2, c: 3 };
          const visited: string[] = [];
          for (const key in obj) {
            visited.push(key);
            if (key === 'b') {
              delete obj.c;
            }
          }
          ht_return([
            ht_testResult(visited, ['a', 'b'])
          ]);
        }
      `),
    ]);
  });

  it('for-in over string yields index strings', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const str = 'abc';
          const res: string[] = [];
          // hs:disable-next-line HS-1163
          for (const index in str as any) {
            res.push(index);
          }
          ht_return([
            ht_testResult(res, ['0', '1', '2'])
          ]);
        }
      `),
    ]);
  });

  it('for-in over runtime number yields no keys (unsupported → empty)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const n: any = 42;
          const res: string[] = [];
          // hs:disable-next-line HS-1163
          for (const k in n) {
            res.push(k);
          }
          ht_return([
            ht_testResult(res.length, 0)
          ]);
        }
      `),
    ]);
  });
});
