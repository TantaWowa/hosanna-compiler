import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

/**
 * In-emulator batch benchmarks for the async lowering tiers, timed with the
 * bridge's hs_perf_now_ms (roDateTime epoch ms). These measure RELATIVE cost
 * in brs-engine — device numbers will differ in absolute terms, but the
 * ratios between tiers are the design signal. Correctness sums are asserted;
 * timings are reported, not asserted (CI variance). Every async tier measures
 * enqueueing its complete batch plus draining all scheduled work. This is a
 * BrightScript runtime comparison, not a JavaScript-equivalent scheduling
 * benchmark.
 *
 * Tiers:
 *   sync-call          plain function call (baseline)
 *   fast1-enqueue+drain no-await async fn (fast path #1)
 *   tail1-enqueue+drain tail-await state machine, one continuation
 *   sm1-enqueue+drain   state machine, one scheduled continuation
 *   sm2-enqueue+drain   state machine, two scheduled continuations
 *   then2-enqueue+drain hand-written two-step .then chain
 *   smLocals-enqueue+drain state machine doing 20 local ops across an await
 *   syncLocals-call     the same 20 local ops in a plain function
 */
describe('async/await: performance tiers (engine-side)', async () => {
  it('measures enqueue-plus-drain µs/op for scheduled async tiers', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        declare function CreateObject(type: 'roTimespan'): { TotalMilliseconds(): number };

        function syncAdd(v: number) {
          return v + 1;
        }

        async function fastAdd(v: number) {
          return v + 1;
        }

        async function tailAdd(v: number) {
          const shaped = v;
          return await fastAdd(shaped);
        }

        async function sm1Add(v: number) {
          const r = await fastAdd(v);
          return r;
        }

        async function sm2Add(v: number) {
          const a = await fastAdd(v);
          const b = await fastAdd(a);
          return b;
        }

        function then2Add(v: number, acc: { total: number }) {
          return fastAdd(v).then((a) => {
            return fastAdd(a).then((b) => {
              acc.total = acc.total + b;
              return b;
            });
          });
        }

        function syncLocals(v: number) {
          const a1 = v + 1; const a2 = a1 + 1; const a3 = a2 + 1; const a4 = a3 + 1; const a5 = a4 + 1;
          const b1 = a5 + 1; const b2 = b1 + 1; const b3 = b2 + 1; const b4 = b3 + 1; const b5 = b4 + 1;
          const c1 = b5 + 1; const c2 = c1 + 1; const c3 = c2 + 1; const c4 = c3 + 1; const c5 = c4 + 1;
          const d1 = c5 + 1; const d2 = d1 + 1; const d3 = d2 + 1; const d4 = d3 + 1; const d5 = d4 + 1;
          return d5;
        }

        async function smLocals(v: number) {
          const a1 = v + 1; const a2 = a1 + 1; const a3 = a2 + 1; const a4 = a3 + 1; const a5 = a4 + 1;
          const b1 = a5 + 1; const b2 = b1 + 1; const b3 = b2 + 1; const b4 = b3 + 1; const b5 = b4 + 1;
          const mid = await 0;
          const c1 = b5 + 1; const c2 = c1 + 1; const c3 = c2 + 1; const c4 = c3 + 1; const c5 = c4 + 1;
          const d1 = c5 + 1; const d2 = d1 + 1; const d3 = d2 + 1; const d4 = d3 + 1; const d5 = d4 + 1;
          return d5 + mid;
        }

        function _main() {
          const clock = CreateObject('roTimespan');
          const NS = 20000;
          const NA = 250;
          const expectedChecksum = NS * 2 + NA * 2 + NA * 2 + NA * 2 + NA * 3 + NA * 3 + NA * 21 + NA * 21;
          const results: Array<{ tier: string; n: number; ms: number }> = [];
          let checksum = 0;

          let t = clock.TotalMilliseconds();
          let syncTotal = 0;
          for (let i = 0; i < NS; i++) {
            syncTotal = syncTotal + syncAdd(1);
          }
          results.push({ tier: 'sync-call', n: NS, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          const fast1Acc = { total: 0 };
          for (let i = 0; i < NA; i++) {
            fastAdd(1).then((v) => { fast1Acc.total = fast1Acc.total + v; });
          }
          ht_asyncDrain();
          results.push({ tier: 'fast1-enqueue+drain', n: NA, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          const tail1Acc = { total: 0 };
          for (let i = 0; i < NA; i++) {
            tailAdd(1).then((v) => { tail1Acc.total = tail1Acc.total + v; });
          }
          ht_asyncDrain();
          results.push({ tier: 'tail1-enqueue+drain', n: NA, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          const sm1Acc = { total: 0 };
          for (let i = 0; i < NA; i++) {
            sm1Add(1).then((v) => { sm1Acc.total = sm1Acc.total + v; });
          }
          ht_asyncDrain();
          results.push({ tier: 'sm1-enqueue+drain', n: NA, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          const sm2Acc = { total: 0 };
          for (let i = 0; i < NA; i++) {
            sm2Add(1).then((v) => { sm2Acc.total = sm2Acc.total + v; });
          }
          ht_asyncDrain();
          results.push({ tier: 'sm2-enqueue+drain', n: NA, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          const thenAcc = { total: 0 };
          for (let i = 0; i < NA; i++) {
            then2Add(1, thenAcc);
          }
          ht_asyncDrain();
          results.push({ tier: 'then2-enqueue+drain', n: NA, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          let syncLocalsTotal = 0;
          for (let i = 0; i < NA; i++) {
            syncLocalsTotal = syncLocalsTotal + syncLocals(1);
          }
          results.push({ tier: 'syncLocals-call', n: NA, ms: clock.TotalMilliseconds() - t });

          t = clock.TotalMilliseconds();
          const smLocalsAcc = { total: 0 };
          for (let i = 0; i < NA; i++) {
            smLocals(1).then((v) => { smLocalsAcc.total = smLocalsAcc.total + v; });
          }
          ht_asyncDrain();
          results.push({ tier: 'smLocals-enqueue+drain', n: NA, ms: clock.TotalMilliseconds() - t });

          checksum = syncTotal + fast1Acc.total + tail1Acc.total + sm1Acc.total + sm2Acc.total + thenAcc.total + syncLocalsTotal + smLocalsAcc.total;

          const report: any[] = [
            ht_testResult(syncTotal, NS * 2, 'sync baseline correct'),
            ht_testResult(fast1Acc.total, NA * 2, 'fast path #1 enqueue-plus-drain correct'),
            ht_testResult(tail1Acc.total, NA * 2, 'tail-await state machine enqueue-plus-drain correct'),
            ht_testResult(sm1Acc.total, NA * 2, 'state machine 1-await enqueue-plus-drain correct'),
            ht_testResult(sm2Acc.total, NA * 3, 'state machine 2-await enqueue-plus-drain correct'),
            ht_testResult(thenAcc.total, NA * 3, 'then-chain enqueue-plus-drain correct'),
            ht_testResult(syncLocalsTotal, NA * 21, 'sync locals correct'),
            ht_testResult(smLocalsAcc.total, NA * 21, 'state-machine locals enqueue-plus-drain correct'),
          ];
          for (const r of results) {
            report.push(ht_testResult(0, 0, 'timing|' + r.tier + '|' + r.n + '|' + r.ms));
          }
          report.push(ht_testResult(checksum, expectedChecksum, 'complete batch checksum'));
          ht_return(report);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);

    const items = suite.result.returnValue as any[];
    expect(Array.isArray(items)).toBe(true);
    const timings: Record<string, { n: number; ms: number }> = {};
    for (const item of items) {
      if (typeof item.d === 'string' && item.d.startsWith('timing|')) {
        const [, tier, n, ms] = item.d.split('|');
        timings[tier] = { n: Number(n), ms: Number(ms) };
      } else {
        expect(item.v, item.d).toEqual(item.e);
      }
    }
    const usPerOp = (t: { n: number; ms: number }) => (t.ms * 1000) / t.n;
    const base = usPerOp(timings['sync-call']);
    const tierWidth = Math.max(...Object.keys(timings).map((tier) => tier.length));
    const lines = Object.entries(timings).map(([tier, t]) =>
      `${tier.padEnd(tierWidth)} ${usPerOp(t).toFixed(2).padStart(8)} µs/op   ${(usPerOp(t) / base).toFixed(1).padStart(6)}x sync`);
    const table = `\nasync enqueue+drain perf tiers (brs-engine scheduler checkpoints):\n${lines.join('\n')}\n`;
    console.error(table);
    expect(Object.keys(timings).length).toBe(8);
  });
});
