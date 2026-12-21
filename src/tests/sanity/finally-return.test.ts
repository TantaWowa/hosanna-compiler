import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: returns through finally', () => {
  it('runs recursive, local and bare returns without throwing on success', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function resolve(depth: number, log: number[]): number {
          if (depth > 0) {
            try {
              return resolve(depth - 1, log);
            } finally {
              log.push(depth);
            }
          }
          let value = 42;
          try {
            log.push(0);
            return value;
          } finally {
            value = 0;
            log.push(-1);
          }
        }

        function finishEarly(log: number[]) {
          try {
            return;
          } finally {
            log.push(3);
          }
        }

        function _main() {
          const log: number[] = [];
          const value = resolve(2, log);
          finishEarly(log);
          ht_return([
            ht_testResult(value, 42),
            ht_testResult(log.join(','), '0,-1,1,2,3'),
          ]);
        }
      `),
    ]);

    const brs = suite.files.find(file => file.path === 'source/main.brs').contents;
    expect(brs).not.toContain('__hsFinallyReturn');
    // Only the three genuine error paths may throw.
    expect(brs.match(/\bthrow\b/g)).toHaveLength(3);
  });

  it('keeps both benchmark paths free of pending-error flags and protects only the call', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function descend(depth: number, state: { cleanups: number }): number {
          if (depth > 0) {
            try {
              return descend(depth - 1, state);
            } finally {
              state.cleanups++;
            }
          }
          const value = 7;
          try {
            return value;
          } finally {
            state.cleanups++;
          }
        }
        function _main() {
          const state = { cleanups: 0 };
          const result = descend(3, state);
          ht_return([ht_testResult(result, 7), ht_testResult(state.cleanups, 4)]);
        }
      `),
    ]);
    const brs = suite.files.find(file => file.path === 'source/main.brs').contents;
    const body = brs.match(/function descend\([\s\S]*?end function/i)![0];
    expect(body.match(/\bcatch\b/gi)).toHaveLength(1);
    expect(body).not.toMatch(/__hsFinallyReturn|= (?:true|false)\b/i);
    expect(body).toMatch(/catch (\w+)\s+state\.cleanups = state\.cleanups \+ 1\s+throw \1\s+end try/i);
    expect(body).toMatch(/value = 7\s+state\.cleanups = state\.cleanups \+ 1\s+return value\b/i);
  });

  it('preserves the original result and propagates errors through recursive cleanup', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function fail(depth: number, state: { count: number }): number {
          if (depth === 0) throw new Error('child');
          try {
            return fail(depth - 1, state);
          } finally {
            state.count++;
          }
        }
        function snapshot(state: { count: number }): number {
          try {
            return state.count;
          } finally {
            state.count++;
          }
        }
        function mutable(): number {
          let value = 7;
          try {
            return value;
          } finally {
            value++;
          }
        }
        function _main() {
          const state = { count: 0 };
          let message = '';
          try {
            fail(3, state);
          } catch (error: any) {
            message = (error as Error).message;
          }
          const saved = snapshot(state);
          ht_return([
            ht_testResult(message, 'child'),
            ht_testResult(saved, 3),
            ht_testResult(state.count, 4),
            ht_testResult(mutable(), 7),
          ]);
        }
      `),
    ]);
  });

  it('runs cleanup once even when it replaces a result or a child error', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function cleanupKey(log: number[]): string {
          log.push(1);
          throw new Error('cleanup');
        }
        function choose(fail: boolean, log: number[]): number {
          const seen: Record<string, boolean> = {};
          try {
            if (fail) throw new Error('child');
            return 42;
          } finally {
            delete seen[cleanupKey(log)];
          }
        }
        function tryCleanup(fail: boolean, log: number[]): string {
          try {
            choose(fail, log);
            return 'missing error';
          } catch (error: any) {
            return (error as Error).message;
          }
        }
        function _main() {
          const log: number[] = [];
          const success = tryCleanup(false, log);
          const failure = tryCleanup(true, log);
          ht_return([
            ht_testResult(success, 'cleanup'),
            ht_testResult(failure, 'cleanup'),
            ht_testResult(log.length, 2),
          ]);
        }
      `),
    ]);
  });

  it('runs cleanup on loop exits and lets finally override a pending return or error', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function choose(limit: number, log: number[]): number {
          for (let i = 0; i < 4; i++) {
            try {
              if (i === 0) continue;
              if (i > limit) break;
              if (i === limit) return i;
              return 10;
            } finally {
              log.push(i);
            }
          }
          return -1;
        }

        function override(fail: boolean, log: number[]): number {
          try {
            if (fail) throw new Error('expected');
            return 3;
          } finally {
            log.push(4);
            return 5;
          }
        }

        function _main() {
          const log: number[] = [];
          ht_return([
            ht_testResult(choose(0, log), -1),
            ht_testResult(choose(1, log), 1),
            ht_testResult(choose(2, log), 10),
            ht_testResult(override(false, log), 5),
            ht_testResult(override(true, log), 5),
            ht_testResult(log.join(','), '0,1,0,1,0,1,4,4'),
          ]);
        }
      `),
    ]);
  });
});
