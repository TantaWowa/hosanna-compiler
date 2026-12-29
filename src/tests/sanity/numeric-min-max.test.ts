import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

async function run(body: string) {
  const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', '// hs:no-module\n' + body)]);
  return result.files.find(file => file.path.endsWith('main.brs'))!.contents;
}

describe('sanity: numeric min/max statements', () => {
  it('compares simple locals directly and never overwrites the second input before selection', async () => {
    const code = await run(`
      function choose(a: number, b: number) {
        const hi = Math.max(a, b);
        b = Math.min(a, b);
        return [hi, b];
      }
      function _main() {
        let value = -8;
        value = Math.max(value, 0);
        const first = 4;
        const second = 9;
        const smallest = Math.min(first, second);
        ht_return([
          ht_testResult(value, 0, 'self'),
          ht_testResult(smallest, 4, 'stable'),
          ht_testResult(choose(3, 2)[1], 2, 'aliased right'),
          ht_testResult(choose(2, 3)[1], 2, 'aliased left'),
          ht_testResult(choose(2, undefined as number)[0], undefined, 'invalid second'),
          ht_testResult(choose(undefined as number, 2)[1], undefined, 'invalid first')
        ]);
      }`);
    expect(code).not.toMatch(/hs_Math_(?:min|max)/);
    expect(code).toContain('if 0 > value then value = 0');
    expect(code).not.toMatch(/(?:value|first|second) = invalid/);
    expect(code).toContain('if a = invalid or b = invalid');
  });

  it('inlines nested return selections in original order, including reversed bounds and missing operands', async () => {
    const code = await run(`
      function clip(v: number, lo: number, hi: number) {
        return Math.min(Math.max(v, lo), hi);
      }
      function flipped(v: number, lo: number, hi: number) {
        return Math.max(Math.min(v, hi), lo);
      }
      function floorAtZero(v: number) { return Math.max(0, v); }
      function _main() {
        const missing = undefined as number;
        ht_return([
          ht_testResult(clip(-1, 0, 3), 0, 'low'),
          ht_testResult(clip(2.5, 0, 3), 2.5, 'middle'),
          ht_testResult(clip(9, 0, 3), 3, 'high'),
          ht_testResult(clip(2, 7, 3), 3, 'reversed'),
          ht_testResult(flipped(2, 7, 3), 7, 'opposite order'),
          ht_testResult(clip(missing, 0, 1), undefined, 'value'),
          ht_testResult(clip(1, missing, 2), undefined, 'lower'),
          ht_testResult(clip(1, 0, missing), undefined, 'upper'),
          ht_testResult(floorAtZero(missing), undefined, 'nullable')
        ]);
      }`);
    expect(code).not.toMatch(/hs_Math_(?:max|min)|hs_spread_array/);
    expect(code).toContain('if v = invalid then return invalid');
    expect(code).not.toContain('0 = invalid');
  });

  it('elides spread only for proven marker-free fixed values and keeps array result representation', async () => {
    const code = await run(`
      function dynamicMin(n: number) { return Math.min(1, n, 8); }
      function _main() {
        const xs = [1, -5, 2];
        ht_return([
          ht_testResult(Math.min(-1, 2, -3), -3, 'literal min'),
          ht_testResult(Math.max(1, 4, 2.5), 4, 'literal max'),
          ht_testResult(dynamicMin(2), 1, 'dynamic'),
          ht_testResult(Math.min(...xs), -5, 'spread')
        ]);
      }`);
    expect(code).toContain('hs_Math_max([1, 4, 2.5])');
    expect(code).toContain('hs_Math_min([-1, 2, -3])');
    expect(code).toContain('hs_Math_min(hs_spread_array([1, n, 8]))');
    expect(code).toContain('hs_Math_min(hs_spread_array(["§H1", xs]))');
  });

  it('keeps evaluation order and the original receiver, setter and lazy boundaries', async () => {
    const code = await run(`
      class NumberHolder {
        reads = 0;
        writes = 0;
        data = 5;
        get current(): number { this.reads++; return this.data; }
        set current(v: number) { this.writes++; this.data = v; }
        change(): number { this.data = 1; return 2; }
      }
      class Fake { max(a: number, b: number) { return a + b; } }
      function fakeCall(Math: Fake, a: number, b: number) { return Math.max(a, b); }
      function _main() {
        const holder = new NumberHolder();
        holder.current = Math.max(holder.current, holder.change());
        const ok = false;
        const skipped = ok && Math.min(holder.current, 1) > 0;
        const values = [4, 3];
        const index = 1;
        const hi = Math.max(values[index], values[0]);
        ht_return([
          ht_testResult(holder.data, 5, 'first argument captured before mutation'),
          ht_testResult(holder.reads, 1, 'getter once'),
          ht_testResult(holder.writes, 1, 'setter once'),
          ht_testResult(skipped, false, 'lazy'),
          ht_testResult(hi, 4, 'indexed operands'),
          ht_testResult(fakeCall(new Fake(), 3, 4), 7, 'shadowed Math')
        ]);
      }`);
    expect(code).toContain('hs_Math_max2(');
    expect(code).toContain('hs_Math_min2(');
  });

  it('retains guards when an intervening statement may invalidate a local', async () => {
    const code = await run(`
      function maybe(change: boolean) {
        let n = 3;
        if (change) n = undefined as number;
        n = Math.max(n, 0);
        return n;
      }
      function _main() {
        ht_return([
          ht_testResult(maybe(true), undefined, 'invalid after write'),
          ht_testResult(maybe(false), 3, 'unchanged')
        ]);
      }`);
    expect(code).toContain('if n <> invalid and 0 > n then n = 0');
  });

  it('maps both comparisons to the original calls and operands', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
function clip(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi);
}
function _main() { return clip(1, 2, 3); }`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const lines = file.hsFile.transpiledCode.split('\n');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        for (const [statement, token, original] of [
          ['if lo > v', '>', 'Math.max'], ['if lo > v', 'lo', 'lo'],
          ['if hi < lo', '<', 'Math.min'], ['if hi < v', 'hi', 'hi']
        ]) {
          const row = lines.findIndex(line => line.includes(statement));
          const column = lines[row].indexOf(token);
          expect(map.originalPositionFor({ line: row + 1, column })).toMatchObject({
            line: 3, column: file.contents.split('\n')[2].indexOf(original)
          });
        }
      });
    } finally {
      builder.program?.cleanup();
    }
  });
});
