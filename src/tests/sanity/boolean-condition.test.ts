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

  it('sanity: keeps inner coercions for missing operands', async () => {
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
    expect(code).toContain('if (a = "first" and (flags[1] = true))');
    expect(code).toContain('if (hs_truthy(label) or a = "last")');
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

  it('sanity: removes only the outer coercion and preserves lazy mixed chains', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function mark(log: number[], input: any) {
        log.push(1);
        return input;
      }
      function score(a: any, b: any, log: number[]) {
        let n = 0;
        if (!a || b && mark(log, a)) n++;
        if (a && !b) n += 2;
        while (n < 3 && !a) n++;
        return n;
      }
      function _main() {
        const log: number[] = [];
        const values = [score(undefined, 1, log), score('NaN', 1, log), score(1, 0, log),
          score(1, 2, log), score(1 % 0, 2, log)];
        ht_return([ht_testResult(values, [3, 3, 2, 1, 3]), ht_testResult(log, [1])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if (not hs_truthy(a) or (hs_truthy(b) and hs_truthy(mark(log, a))))');
    expect(code).toContain('while (n < 3 and not hs_truthy(a))');
  });

  it('sanity: preserves fallback for unproven booleans and operand-valued chains', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function choose(flag: boolean, input: any) {
        if (flag && !input) return "empty";
        return input || "fallback";
      }
      function _main() {
        ht_return([ht_testResult(choose(false, 0), 'fallback'),
          ht_testResult(choose(true, ''), 'empty'), ht_testResult(choose(true, 'text'), 'text')]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if hs_truthy(flag and not hs_truthy(input))');
    expect(code).toContain('hs_logical_value_or(');
  });

  it('sanity: checks nested negations but keeps a raw boolean call guarded', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function read(flag: boolean) { return flag; }
      function check(input: any, flag: boolean) {
        let score = 0;
        if (!!input && !flag) score++;
        if (!!!input || flag === true) score += 2;
        if (!input || read(flag)) score += 4;
        return score;
      }
      function _main() {
        ht_return([ht_testResult(check('', false), 6), ht_testResult(check(1, false), 1),
          ht_testResult(check(1, true), 6)]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if (hs_truthy(input) and not (true = flag))');
    expect(code).toContain('if (not hs_truthy(input) or ');
    expect(code).toContain('if hs_truthy(not hs_truthy(input) or read(flag))');
  });
});
