import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('comparison conditions', () => {
  it('sanity: skips outer truthiness for comparison trees and preserves evaluation order', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function value(log: number[], n: number) {
        log.push(n);
        return n;
      }
      function choose(a: string, b: number, log: number[]) {
        if (a === 'first' || b > 0 && value(log, 1) === 1) return 1;
        else if (a !== 'last' && value(log, 2) !== 1) return 2;
        return 3;
      }
      function _main() {
        const log: number[] = [];
        const values = [choose('first', 1, log), choose('other', 1, log),
          choose('other', 0, log), choose('last', 0, log)];
        ht_return([ht_testResult(values, [1, 1, 2, 3]), ht_testResult(log, [1, 2])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if a = "first" or (b > 0 and value(log, 1) = 1)');
    expect(code).toContain('else if a <> "last" and value(log, 2) <> 1');
  });

  it('sanity: retains coercion when a logical operand can be missing', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function choose(a: string, flags: boolean[], label?: string) {
        if (a === 'first' && flags[1]) return 1;
        if (label || a === 'last') return 2;
        return 3;
      }
      function _main() {
        ht_return([
          ht_testResult(choose('first', []), 3),
          ht_testResult(choose('first', [false, true]), 1),
          ht_testResult(choose('last', []), 2),
          ht_testResult(choose('other', [], 'yes'), 2),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if hs_truthy(a = "first" and ');
    expect(code).toContain('if hs_truthy(hs_truthy(label) or a = "last")');
  });

  it('sanity: rechecks short-circuit comparisons in a while condition without a truthiness call', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function scan(values: string[]) {
        let i = 0;
        while (i < values.length && values[i] !== 'end') i++;
        return i;
      }
      function _main() {
        ht_return([ht_testResult([scan([]), scan(['a']), scan(['a', 'end', 'b'])], [0, 1, 1])]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode).not.toContain('while hs_truthy(');
  });
});
