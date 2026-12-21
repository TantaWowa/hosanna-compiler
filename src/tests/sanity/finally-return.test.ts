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
