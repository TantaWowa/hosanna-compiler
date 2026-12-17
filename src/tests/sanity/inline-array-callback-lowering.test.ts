import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

async function transpileMainBrs(snippet: string): Promise<string> {
  const builder = new ProgramBuilder();
  await builder.runTestFiles([...getBridgeFiles(), new HsTestFile('source/main.ts', snippet)], false);
  const errors = builder.program.getDiagnostics().filter((d) => d.severity === 1);
  expect(errors, `Unexpected transpile errors: ${errors.map((e) => e.message).join('; ')}`).toHaveLength(0);
  const mainHsFile = Object.values(builder.program.files).find(
    (f) => f.srcPath?.endsWith('main.ts') || f.srcPath?.includes('main.ts')
  );
  expect(mainHsFile, 'main.ts HsFile should exist').toBeDefined();
  return mainHsFile!.transpiledCode || '';
}

describe('inline array callback lowering (map, filter, forEach)', () => {
  it('sanity: lowers inline map, filter, and forEach without hs_function_create or hs_function_scope_create', async () => {
    const snippet = `// hs:no-module
      function _main() {
        const prefix = 'item-';
        const nums: number[] = [1, 2, 3, 4];
        const x = 999;

        const doubled = nums.map((x, idx, arr) => {
          const factor = 2;
          return x * factor + idx + arr.length;
        });

        const evens = nums.filter((x) => x % 2 === 0);

        const chained = nums
          .filter((n) => n > 1)
          .map((n, i) => prefix + (n + i));

        const acc = { total: 0 };
        nums.forEach((n, idx) => {
          const delta = n + idx;
          acc.total = acc.total + delta;
        });

        const maybeNums: number[] | undefined = undefined;
        const optMapped = maybeNums?.map((n) => n + 1);
        const optFiltered = maybeNums?.filter((n) => n > 0);
        maybeNums?.forEach((n) => {
          acc.total = acc.total + n;
        });

        ht_return([
          ht_testResult(doubled, [6, 9, 12, 15], 'inline map block + 3 params'),
          ht_testResult(evens, [2, 4], 'inline filter'),
          ht_testResult(chained, ['item-2', 'item-4', 'item-6'], 'chained filter + map with outer capture'),
          ht_testResult(acc.total, 16, 'inline forEach block + 2 params'),
          ht_testResult(x, 999, 'outer local x preserved without shadowing'),
          ht_testResult(optMapped, undefined, 'optional map on undefined'),
          ht_testResult(optFiltered, undefined, 'optional filter on undefined'),
        ]);
      }
    `;

    const brs = await transpileMainBrs(snippet);
    expect(brs).not.toMatch(/hs_function_create\s*\(/);
    expect(brs).not.toMatch(/hs_function_scope_create\s*\(/);
    expect(brs).not.toMatch(/hs_array_(map|filter|forEach)\s*\(/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', snippet)], undefined, true);
  });

  it('sanity: supports inline array callbacks inside methods and outer closures using this and outer captures', async () => {
    const snippet = `// hs:no-module
      class Formatter {
        private tag = 'T';

        format(items: number[], minVal: number): string[] {
          const kept = items.filter((n) => n >= minVal);
          return kept.map((n) => this.tag + ':' + n);
        }

        makeClosure(offset: number): (items: number[]) => string[] {
          return (items: number[]) => {
            const localBias = offset + 1;
            return items
              .filter((n) => n > 0)
              .map((n) => this.tag + ':' + (n + localBias));
          };
        }
      }

      function _main() {
        const f = new Formatter();
        const direct = f.format([1, 3, 5], 3);
        const runner = f.makeClosure(10);
        const fromClosure = runner([-1, 2, 4]);

        ht_return([
          ht_testResult(direct, ['T:3', 'T:5'], 'class method inline filter + map'),
          ht_testResult(fromClosure, ['T:13', 'T:15'], 'outer closure inline filter + map'),
        ]);
      }
    `;

    const brs = await transpileMainBrs(snippet);
    // Only the explicit outer closure returned by makeClosure should call hs_function_create.
    expect((brs.match(/hs_function_create\s*\(/g) ?? []).length).toBe(1);
    expect(brs).not.toMatch(/hs_array_(map|filter|forEach)\s*\(/);
    await transpileAndRunBrs([new HsTestFile('source/main.ts', snippet)], undefined, true);
  });

  it('sanity: preserves short-circuit evaluation and falls back cleanly for early returns and callback references', async () => {
    const snippet = `// hs:no-module
      function _main() {
        const hits = { count: 0 };
        const nums: number[] = [1, 2, 3];
        const flag = false;
        const skipped = flag ? nums.map((n) => {
          hits.count = hits.count + 1;
          return n * 10;
        }) : [];

        const earlyReturn = nums.map((n) => {
          if (n === 2) {
            return 20;
          }
          return n;
        });

        const doubleFn = (n: number) => n * 2;
        const viaRef = nums.map(doubleFn);

        ht_return([
          ht_testResult(skipped, [], 'short-circuit branch skipped'),
          ht_testResult(hits.count, 0, 'callback body not evaluated on false branch'),
          ht_testResult(earlyReturn, [1, 20, 3], 'early return callback fallback'),
          ht_testResult(viaRef, [2, 4, 6], 'callback reference fallback'),
        ]);
      }
    `;

    await transpileAndRunBrs([new HsTestFile('source/main.ts', snippet)], undefined, true);
  });

  it('sanity: handles module top-level, else-if, multi-declarator, for-init, and optional-chain forEach safely', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/mod.ts', `
        const BASE_ITEMS: { count: number }[] = [{ count: 3 }, { count: 5 }];
        export const MAPPED_ITEMS = BASE_ITEMS.map((item) => ({ ...item, count: 1 }));
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { MAPPED_ITEMS } from './mod';

        class Worker {
          ran = 0;
          doWork(): void {
            this.ran = this.ran + 1;
          }
        }

        function _main() {
          const nums: number[] = [1, 2, 3];
          const elseIfHits = { count: 0 };
          let branch = 0;
          if (true) {
            branch = 1;
          } else if (nums.filter((n) => {
            elseIfHits.count = elseIfHits.count + 1;
            return n > 0;
          }).length > 0) {
            branch = 2;
          }

          const a = nums.map((n) => n + 1), b = a.map((n) => n * 2);

          const flag = false;
          const forHits = { count: 0 };
          let res: number[] = [];
          if (flag) for (res = nums.map((n) => {
            forHits.count = forHits.count + 1;
            return n + 1;
          }); res.length > 0; res.pop()) {
            branch = 99;
          }

          const w1 = new Worker();
          const workers: Array<Worker | undefined> = [w1, undefined];
          workers.forEach((w) => w?.doWork());

          // Slow-path ternary & nullish helpers referencing inline callback params
          const fmt = (n: number) => 'v' + n;
          const labels = [0, 2, -1].map((n) => n > 0 ? fmt(n) : 'none');
          const optVals: Array<number | undefined> = [undefined, 5];
          const coalesced = optVals.map((n) => n ?? (fmt(9).length));

          // for..of inside callback falls back cleanly without breaking loop header
          const matrix: number[][] = [[1, 2], [3, 4]];
          const sums = matrix.map((row) => {
            let s = 0;
            for (const v of row) {
              s = s + v;
            }
            return s;
          });

          // for..of over .map() does not duplicate the hoisted loop
          const mapCounter = { calls: 0 };
          const bump = (n: number) => {
            mapCounter.calls = mapCounter.calls + 1;
            return n * 10;
          };
          const seen: number[] = [];
          for (const val of [1, 2].map((n) => bump(n))) {
            seen.push(val);
          }

          ht_return([
            ht_testResult(MAPPED_ITEMS.length, 2, 'module-level map count'),
            ht_testResult(MAPPED_ITEMS[0].count, 1, 'module-level map value'),
            ht_testResult(branch, 1, 'else-if branch not taken'),
            ht_testResult(elseIfHits.count, 0, 'else-if filter short-circuited'),
            ht_testResult(b, [4, 6, 8], 'multi-declarator order preserved'),
            ht_testResult(forHits.count, 0, 'for-init inside false if not hoisted'),
            ht_testResult(w1.ran, 1, 'optional-chain concise forEach ran'),
            ht_testResult(labels, ['none', 'v2', 'none'], 'ternary helper captures inline param'),
            ht_testResult(coalesced, [2, 5], 'nullish helper captures inline param'),
            ht_testResult(sums, [3, 7], 'for..of inside callback preserves loop var'),
            ht_testResult(seen, [10, 20], 'for..of over map result'),
            ht_testResult(mapCounter.calls, 2, 'for..of over map does not duplicate loop'),
          ]);
        }
      `),
    ], undefined, true);
  });
});
