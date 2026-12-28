import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('two-operand || 0 defaults', () => {
  it('sanity: evaluates the operand once and preserves HSC truthiness and the selected value', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function read(input: any, calls: number[]) {
        calls.push(1);
        return input;
      }
      function pick(input: any, calls: number[]) {
        return read(input, calls) || 0;
      }
      function _main() {
        const calls: number[] = [];
        const values = [pick(undefined, calls), pick(0, calls), pick(-2.5, calls),
          pick('NaN', calls), pick('', calls), pick('text', calls), pick(false, calls),
          pick(true, calls), pick(1 % 0, calls), pick([3], calls)];
        ht_return([ht_testResult(values, [0, 0, -2.5, 0, 0, 'text', 0, true, 0, [3]]),
          ht_testResult(calls.length, 10)]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('return hs_or_zero(read(input, calls))');
    expect(code).not.toContain('hs_logical_chain(');
  });

  it('sanity: keeps local lifting and preserves grouping and lazy evaluation of longer chains', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function readNext(log: number[]) { log.push(1); return 4; }
      function pick(value: number, row: { position?: number }, log: number[]) {
        const local = value || 0;
        const typed: number = row.position || 0;
        const chain = value || readNext(log) || 0;
        return [local, typed, chain, (row.position || 0) + 1];
      }
      function _main() {
        const log: number[] = [];
        ht_return([ht_testResult(pick(2, { position: undefined }, log), [2, 0, 2, 1]),
          ht_testResult(pick(0, { position: 5 }, log), [0, 5, 4, 6]), ht_testResult(log, [1])]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('if not hs_truthy(local) then local = 0');
    expect(code).toContain('typed = hs_or_zero(row.position)');
    expect(code).toContain('chain = hs_logical_chain(');
    expect(code.match(/hs_or_zero\(/g)).toHaveLength(2);
  });

  it('sanity: leaves other defaults, boolean tests and shadowed helpers alone', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function pick(value: number) {
        const HS_OR_ZERO = 1;
        return (value || 0) + HS_OR_ZERO;
      }
      function other(value: number) {
        if (value || 0) return 1;
        return value || 7;
      }
      function _main() {
        ht_return([ht_testResult(pick(0), 1), ht_testResult(pick(5), 6),
          ht_testResult(other(0), 7), ht_testResult(other(5), 1)]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).not.toContain('hs_or_zero(');
    expect(code.match(/hs_logical_chain\(/g)).toHaveLength(2);
  });

  it.each([true, false])('sanity: respects conditional assignment optimization %s', async optimizeConditionalAssignments => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function pick(value: number) { return value || 0; }
      function _main() { ht_return([pick(-0), pick(3)]); }
    `);
    await transpileAndRunBrs([file], [0, 3], true, undefined, false, { transpileOptions: { optimizeConditionalAssignments } });
    const code = file.hsFile.transpiledCode;
    expect(code).toContain(optimizeConditionalAssignments ? 'hs_or_zero(value)' : 'hs_logical_chain(');
  });
});
