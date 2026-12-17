import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Regression for the device asset-bundle crash: a ternary whose condition is
// a logical && / || condition lowers into an IIFE taking __hsCondition. The
// condition argument must remain invalid-safe or BRS rejects it
// ('roInvalid is used in IF-clause').

describe('ternary with logical-expression condition', () => {
  it('runs the && chain ternary when the operand is undefined (the bundle-crash shape)', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function normalizeBaseDir(baseDir: string | undefined): string {
  return baseDir && baseDir.length > 0 ? baseDir : 'cachefs:/default';
}
function _main() {
  const fromUndefined = normalizeBaseDir(undefined);
  const fromValue = normalizeBaseDir('tmp:/x');
  const fromEmpty = normalizeBaseDir('');
  ht_return([
    ht_testResult(fromUndefined, 'cachefs:/default'),
    ht_testResult(fromValue, 'tmp:/x'),
    ht_testResult(fromEmpty, 'cachefs:/default'),
  ]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // The nearest consumer is the ternary test, so Boolean lowering is valid,
    // but the IIFE condition argument must still be invalid-safe.
    expect(mainSource).toMatch(/__hsCondition[\s\S]*hs_truthy\(hs_truthy\(baseDir\) and len\(baseDir\) > 0\)/);
  });

  it('runs an || chain ternary whose operands can be invalid', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function pick(primary: string | undefined, fallback: string | undefined): string {
  return primary || fallback ? (primary ?? fallback ?? 'none') : 'none';
}
function _main() {
  ht_return([
    ht_testResult(pick(undefined, undefined), 'none'),
    ht_testResult(pick(undefined, 'b'), 'b'),
    ht_testResult(pick('a', undefined), 'a'),
  ]);
}
`)
    ], undefined, false);
  });

  it('does not double-wrap plain boolean conditions', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function choose(flag: boolean, label: string): string {
  return flag ? label + '!' : label;
}
function _main() {
  ht_return([
    ht_testResult(choose(true, 'x'), 'x!'),
    ht_testResult(choose(false, 'x'), 'x'),
  ]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).not.toMatch(/hs_truthy\(\s*hs_truthy\(/);
  });
});
