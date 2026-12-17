/**
 * Tests for for-in on associative arrays (objects) when the object is mutated
 * during iteration.
 *
 * These tests are intended to pin down JavaScript-like semantics:
 *
 *  - Normal iteration visits every key in insertion order.
 *  - Deleting a not-yet-visited key during iteration causes that key to be
 *    skipped (JS + Roku direct `for each key in aa` behavior).
 *  - Adding a new key during iteration may visit the new key (implementation-
 *    dependent; tests below do not assert visitation, only stability).
 *  - Reassigning an existing key's value during iteration reflects the new
 *    value when read via aa[key] later in the loop.
 *
 * NOTE: Lowering uses hs_for_in_rhs(rhs), which returns plain roAssociativeArray
 * unchanged (live iteration). Snapshot helpers like aa.keys() alone would
 * break delete-during-iteration semantics.
 */
import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('FOR-IN mutation-during-iteration semantics (AA)', () => {

  it('normal iteration visits every key in insertion order', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj = { a: 1, b: 2, c: 3 };
          const keys: string[] = [];
          const vals: number[] = [];
          for (const key in obj) {
            keys.push(key);
            vals.push((obj as Record<string, number>)[key]);
          }
          ht_return([
            ht_testResult(keys, ['a', 'b', 'c']),
            ht_testResult(vals, [1, 2, 3])
          ]);
        }
      `)
    ]);
  });

  it('delete of a not-yet-visited key during iteration skips that key', async () => {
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
      `)
    ]);
  });

  it('delete of the current key during iteration still visits it once', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj: Record<string, number> = { a: 1, b: 2, c: 3 };
          const visited: string[] = [];
          for (const key in obj) {
            visited.push(key);
            delete obj[key];
          }
          ht_return([
            ht_testResult(visited.length >= 1, true),
            ht_testResult(visited.indexOf('a') >= 0, true)
          ]);
        }
      `)
    ]);
  });

  it('add of a new key during iteration does not corrupt iteration', async () => {
    // JS specifies that newly added keys *may* be visited; both V8 and Roku
    // native `for each` often do not visit them. What we must guarantee is
    // that the iteration terminates, all pre-existing keys are visited, and
    // the newly added key is actually present on the object afterwards.
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj: Record<string, number> = { a: 1, b: 2 };
          const visited: string[] = [];
          let added = false;
          for (const key in obj) {
            visited.push(key);
            if (key === 'b' && !added) {
              obj.c = 3;
              added = true;
            }
          }
          ht_return([
            ht_testResult(visited.indexOf('a') >= 0, true),
            ht_testResult(visited.indexOf('b') >= 0, true),
            ht_testResult(obj.c, 3)
          ]);
        }
      `)
    ]);
  });

  it('reassigning a future key during iteration reads the updated value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj: Record<string, number> = { a: 1, b: 2, c: 3 };
          const vals: number[] = [];
          for (const key in obj) {
            if (key === 'a') {
              obj.c = 99;
            }
            vals.push(obj[key]);
          }
          ht_return([
            ht_testResult(vals, [1, 2, 99])
          ]);
        }
      `)
    ]);
  });

  it('empty object after deleting everything during iteration still terminates', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj: Record<string, number> = { a: 1, b: 2, c: 3 };
          let count = 0;
          for (const key in obj) {
            count++;
            delete obj.a;
            delete obj.b;
            delete obj.c;
          }
          ht_return([
            ht_testResult(count >= 1, true),
            ht_testResult(count <= 3, true)
          ]);
        }
      `)
    ]);
  });
});
