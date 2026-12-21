import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Roku counted loops', () => {
  it('sanity: lowers literal counts and routes break and continue through finally', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function steps() {
        const log: number[] = [];
        for (let i = 0; i < 6; i++) {
          try {
            if (i === 1) continue;
            if (i === 3) break;
            log.push(i);
          } finally {
            log.push(10 + i);
          }
        }
        for (let k = 0; k < 0; k++) log.push(-1);
        for (let k = 0; k < 1; ++k) log.push(k);
        return log;
      }
      function _main() {
        ht_return([ht_testResult(steps(), [0, 10, 11, 2, 12, 13, 0])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('for i = 0 to 5');
    expect(code).toContain('continue for');
    expect(code).toContain('exit for');
    expect(code).not.toContain('i = i + 1');
  });

  it('sanity: finishes fractional batches and bounds native iteration to exact counts', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function total(n: number) {
        let sum = 0;
        const count = n * 8;
        for (let i = 0; i < count; i++) {
          if (i === 0) sum += 10;
          sum += i;
        }
        return sum;
      }
      function _main() {
        ht_return([ht_testResult([total(0.75), total(0), total(-1), total(0.3125), total(0.03125), total(1), total(1.01)], [25, 0, 0, 13, 10, 38, 46])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if count <= 16777216');
    expect(code).toContain('for i = 0 to count - 1');
    expect(code).toMatch(/end for\s+else\s+i = 0\s+end if\s+while i < count/);
    expect(code).not.toContain('int(-count)');
  });

  it('sanity: matches every batch index around integer boundaries and uses the original loop for large counts', async () => {
    const samples = [-1, 0, 0.03125, 0.24999, 0.25, 0.25001, 0.375, 0.5, 1, 1.01, 4194305];
    const expected = samples.map(n => {
      const log: number[] = [];
      for (let i = 0; i < 4 * n && i < 6; i++) log.push(i);
      return log;
    });
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function record(log: number[], i: number) {
        if (log.length === 6) throw new Error('stop');
        log.push(i);
      }
      function trace(n: number) {
        const log: number[] = [];
        const count = 4 * n;
        try {
          for (let i = 0; i < count; i++) record(log, i);
        } catch (e) {
          return log;
        }
        return log;
      }
      function _main() {
        const all: number[][] = [];
        for (const n of ${JSON.stringify(samples)}) all.push(trace(n));
        ht_return([ht_testResult(all, ${JSON.stringify(expected)})]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode).toContain('for i = 0 to count - 1');
  });

  it('sanity: rechecks live bounds and honors writes to the index', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function size(log: number[]) {
        log.push(1);
        return 2;
      }
      function _main() {
        const log: number[] = [];
        const data = [1];
        const out: number[] = [];
        for (let i = 0; i < data.length; i++) {
          out.push(data[i]);
          if (i === 0) data.push(2);
        }
        let limit = 5;
        for (let j = 0; j < limit; j++) {
          out.push(j);
          limit = 1;
        }
        for (let k = 0; k < 5; k++) {
          k++;
          out.push(k);
        }
        for (let q = 0; q < size(log); q++) out.push(q);
        for (let p = 0; p < 2.5; p++) out.push(p);
        for (let r = 0; r < 16777217; r++) {
          out.push(r);
          break;
        }
        ht_return([ht_testResult(out, [1, 2, 0, 1, 3, 5, 0, 1, 0, 1, 2, 0]), ht_testResult(log.length, 3)]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode).not.toMatch(/\bfor \w+ = /);
  });

  it('sanity: uses renamed counters and stable integer snapshots across nested loops', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function steps(text: string) {
        const size = text.length;
        const repeat = 2;
        const result: number[] = [];
        for (let step = 0; step < size; ++step) {
          for (let k = 0; k < repeat; k++) {
            if (k === 0) continue;
            result.push(step * 10 + k);
          }
        }
        return result;
      }
      function _main() {
        ht_return([ht_testResult(steps('abc'), [1, 11, 21]), ht_testResult(steps(''), [])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('for hs_local_step = 0 to size - 1');
    expect(code).toContain('for k = 0 to 1');
    expect(code).not.toContain('while ');
  });

  it('sanity: leaves captured indices, parameters, small batches and changing strings on the original path', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function steps(n: number, text: string) {
        const out: number[] = [];
        const two = 2 * n;
        for (let i = 0; i < n; i++) out.push(i);
        for (let j = 0; j < two; j++) out.push(j);
        for (let k = 0; k < 2; k++) {
          const capture = () => out.push(k);
          capture();
        }
        for (let p = 0; p < text.length; p++) {
          text = '';
          out.push(p);
        }
        return out;
      }
      function _main() {
        ht_return([ht_testResult(steps(1.25, 'abc'), [0, 1, 0, 1, 2, 0, 1, 0])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).not.toMatch(/\bfor \w+ = |\btype\(/);
    expect(code).toContain('while p < len(text)');
  });
});
