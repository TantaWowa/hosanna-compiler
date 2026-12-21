import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

/**
 * Sanity perf workloads for the ?? lowering tiers. These run hot loops in the brs
 * emulator so the sanity wall-clock (tracked against perf-baselines.json) reflects
 * the runtime cost of the generated code for each tier:
 *
 *  1. fast path        - hs_coalesce(left, right): no calls, right does not reference left
 *  2. IIFE slow path   - right side contains calls, forcing the lazy closure form
 *  3. statement form   - assignment context, lowered to inline if/else
 *
 * Values are chosen so results are stable regardless of truthy-vs-invalid condition
 * semantics (left is either invalid or truthy, never falsy-but-valid).
 */
describe('Sanity: nullish coalescing performance', () => {

  it('sanity: ?? lowering tiers under load (fast path, IIFE, statement form)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function fallbackNum(): number {
  return 7;
}
function _main() {
  const N = 10000;
  const missing = { value: undefined as any, name: "x" };
  const present = { value: 3 as any, name: "y" };

  // Tier 1: fast path - hs_coalesce in expression context (object literal)
  let fastSum = 0;
  for (let i = 0; i < N; i++) {
    const a = { v: missing.value ?? 7 };
    const b = { v: present.value ?? 7 };
    // hs:disable-next-line HS-1163
    fastSum += a.v + b.v;
  }

  // Tier 2: IIFE slow path - call on the right forces the lazy closure form
  let slowSum = 0;
  for (let i = 0; i < N; i++) {
    const a = { v: missing.value ?? fallbackNum() };
    const b = { v: present.value ?? fallbackNum() };
    // hs:disable-next-line HS-1163
    slowSum += a.v + b.v;
  }

  // Tier 3: optimized statement form - assignment context lowers to inline if/else
  let stmtSum = 0;
  for (let i = 0; i < N; i++) {
    let a: number = 0;
    a = missing.value ?? fallbackNum();
    let b: number = 0;
    b = present.value ?? fallbackNum();
    stmtSum += a + b;
  }

  ht_return([
    ht_testResult(fastSum, N * 10, 'fast path sum'),
    ht_testResult(slowSum, N * 10, 'IIFE slow path sum'),
    ht_testResult(stmtSum, N * 10, 'statement form sum')
  ]);
}
`)
    ]);
  });

  it('sanity: ?? IIFE with this.method() fallback in class under load', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Builder.ts', `
export class Builder {
  resolveColor(): string {
    return "#000000";
  }

  build(config: any): any {
    return {
      // hs:disable-next-line HS-1163
      clearColor: config.clearColor ?? this.resolveColor()
    };
  }
}
`),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { Builder } from './Builder';
function _main() {
  const N = 10000;
  const builder = new Builder();
  let fallbackCount = 0;
  let valueCount = 0;
  const withColor = { clearColor: "#ffffff" as any };
  const withoutColor = { clearColor: undefined as any };
  for (let i = 0; i < N; i++) {
    const a = builder.build(withoutColor);
    const b = builder.build(withColor);
    // hs:disable-next-line HS-1163
    if (a.clearColor === "#000000") { fallbackCount++; }
    // hs:disable-next-line HS-1163
    if (b.clearColor === "#ffffff") { valueCount++; }
  }
  ht_return([
    ht_testResult(fallbackCount, N, 'fallback count'),
    ht_testResult(valueCount, N, 'value count')
  ]);
}
`)
    ]);
  });
});
