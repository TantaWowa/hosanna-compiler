import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Regression (post 1.24.0 / #197): ff476aa removed shouldRenderAsEqualsTrue's blanket
 * optional-chain shortcut so `optionalFn?.(a === 'Value')` no longer emits broken
 * `(true = a = "Value")` in call-argument contexts.
 *
 * Side-effect: in boolean-only `||`/`&&` logical expressions, optional-chained operands
 * typed as strict boolean (e.g. with strictNullChecks off) fell through to AsIs, so
 * `invalid or false` hit BRS `or` and crashed with Type Mismatch.
 *
 * Fix: in `setOperandMetadata` for boolean-only logical contexts, optional-chained
 * boolean operands use EqualsTrue `(expr = true)` to safely convert `invalid` → false.
 * This is separate from `shouldRenderAsEqualsTrue` (used for call arguments) so #197 is
 * preserved.
 */
describe('optional chain + logical OR (boolean context)', () => {
  it('evaluates a?.b || c!.b || a?.d?.() || c!.d?.() like TypeScript (AggregateViewTransition.finish shape)', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
interface Thing {
  b: boolean;
  d?: () => boolean;
}
function _main() {
  const a: Thing | undefined = undefined;
  const c: Thing | undefined = { b: false, d: () => true };
  const x: boolean = a?.b || c!.b || a?.d?.() || c!.d?.();
  ht_return([ht_testResult(x, true)]);
}
`
      ),
    ]);
  });

  it('emits EqualsTrue wrapping for optional-chained boolean operands in logical OR', async () => {
    const result = await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
interface Thing {
  b: boolean;
  d?: () => boolean;
}
function _main() {
  const a: Thing | undefined = undefined;
  const c: Thing | undefined = { b: true };
  const x: boolean = a?.b || c!.b || a?.d?.() || c!.d?.();
  ht_return([ht_testResult(x, true)]);
}
`
        ),
      ],
      undefined,
      false
    );

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // Optional-chained boolean operands must be wrapped with EqualsTrue `(expr = true)`
    expect(mainSource).toMatch(/\(a\?\.b\s*=\s*true\)/);
    // Non-optional operand stays unwrapped
    expect(mainSource).toMatch(/or c\.b or/);
  });

  it('does NOT regress #197: optional-chained call arguments must NOT use EqualsTrue', async () => {
    const result = await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
enum StringEnum {
  Member = 'Value',
}
function fn(x: boolean) { return x; }
function _main() {
  let optionalFn: ((b: boolean) => void) | undefined = undefined;
  const a = StringEnum.Member;
  const b = StringEnum.Member;
  optionalFn?.(a === StringEnum.Member);
  optionalFn?.(a === b);
  fn(a === StringEnum.Member);
  ht_return([ht_testResult(true, true)]);
}
`
        ),
      ],
      undefined,
      false
    );

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // #197 regression: (true = a = ...) must NOT appear for call arguments
    expect(mainSource).not.toMatch(/\(true\s*=\s*a\s*=/);
    expect(mainSource).not.toMatch(/fn\s*\(\s*\(true\s*=\s*a\s*=/);
  });
});
