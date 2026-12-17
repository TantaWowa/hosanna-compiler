import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Tests for the mistranspilation of `Number(x) || 0` inside a ternary.
 * When used in a value context (e.g. array destructuring), the || should return
 * the actual number value, not a boolean. The bug was emitting hs_truthy() which
 * converts to boolean, breaking arithmetic like x += ctx.
 */
describe('logical OR value in ternary (Number(x) || 0)', () => {
  it('returns numeric values from Number(ct[0]) || 0 in ternary array destructuring', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const ct = [10, 20];
  const [ctx, cty] = Array.isArray(ct) ? [Number(ct[0]) || 0, Number(ct[1]) || 0] : [0, 0];
  ht_return([
    ht_testResult(ctx, 10),
    ht_testResult(cty, 20)
  ]);
}
`)
    ]);
    // verify() ensures ctx=10, cty=20 (numbers, not booleans)
  });

  it('returns 0 when Number() yields 0 or NaN (falsy fallback)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const ct = [0, 0];
  const [ctx, cty] = Array.isArray(ct) ? [Number(ct[0]) || 0, Number(ct[1]) || 0] : [0, 0];
  let x = 5;
  let y = 7;
  x += ctx;
  y += cty;
  ht_return([
    ht_testResult(x, 5),
    ht_testResult(y, 7)
  ]);
}
`)
    ]);

    // x += 0 should give 5, y += 0 should give 7 (not 6 or 8 from boolean true)
  });

  it('must NOT emit hs_truthy for value-producing || in array', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const ct = [10, 20];
  const [ctx, cty] = Array.isArray(ct) ? [Number(ct[0]) || 0, Number(ct[1]) || 0] : [0, 0];
  ht_return([ht_testResult(ctx, 10)]);
}
`)
    ]);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // Should use hs_logical_value_or / hs_logical_chain for value semantics, NOT hs_truthy
    expect(mainSource).not.toMatch(/hs_truthy\s*\(\s*hs_Number\s*\(/);
    expect(mainSource).not.toMatch(/hs_truthy\s*\(\s*0\s*\)/);
  });

  it('returns 0 when Number() returns NaN string (hs_truthy should treat "NaN" as falsy)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const width = "invalid";
  const result = Number(width) || 0;
  ht_return([
    ht_testResult(result, 0, 'Number("invalid") || 0 should return 0, not "NaN"')
  ]);
}
`)
    ]);
  });
});
