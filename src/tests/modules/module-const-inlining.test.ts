import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// perf/inline-module-consts:
//   References to a module-scope `const` whose initializer is a compile-time
//   literal primitive (number, string, boolean, unary-minus number) are emitted
//   as the literal VALUE at each reference site instead of a
//   `__hs_m_ModuleName().CONST` accessor read (a lazy module-accessor function
//   call + AA read). This applies to same-module and cross-module (imported)
//   references. Non-literal consts (objects, arrays, template literals, calls)
//   and non-const bindings (`let`/`var`) keep the accessor read.

/**
 * Transpile the given files (no runtime) and return a map of basename -> BRS text.
 */
async function transpileToBrs(files: HsTestFile[], configOverrides: Partial<HsConfig> = {}): Promise<Record<string, string>> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, configOverrides);
    const out: Record<string, string> = {};
    for (const f of Object.values((builder.program as any).files) as any[]) {
      const base = String(f.srcPath).split('/').pop();
      out[base] = f.transpiledCode || '';
    }
    return out;
  } finally {
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

describe('module const literal inlining (static BRS)', () => {
  it('inlines a same-module number const at reference sites (no accessor read)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const SPEED = 42;
        export function go(): number { return SPEED + SPEED; }
      `),
    ]);
    const mod = brs['mod.ts'];
    expect(mod).toBeTruthy();
    // The body of go() must contain the literal, not a self-accessor read.
    expect(/return 42 \+ 42/.test(mod), `expected inlined literal, got:\n${mod}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.SPEED/.test(mod), `SPEED should not be read via accessor:\n${mod}`).toBe(false);
  });

  it('inlines a cross-module imported number const', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/consts.ts', `
        export const WIDTH = 320;
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { WIDTH } from './consts';
        function _main(): number { return WIDTH * 2; }
      `),
    ]);
    const main = brs['main.ts'];
    expect(main).toBeTruthy();
    expect(/return 320 \* 2/.test(main), `expected inlined imported literal, got:\n${main}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.WIDTH/.test(main), `WIDTH should not be read via accessor:\n${main}`).toBe(false);
  });

  it('inlines a string const (short) and a boolean const', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const LABEL = 'hello';
        const ENABLED = true;
        export function label(): string { return LABEL; }
        export function enabled(): boolean { return ENABLED; }
      `),
    ]);
    const mod = brs['mod.ts'];
    expect(/return "hello"/.test(mod), `string const should inline:\n${mod}`).toBe(true);
    expect(/return true/.test(mod), `boolean const should inline:\n${mod}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.(LABEL|ENABLED)/.test(mod), `no accessor reads expected:\n${mod}`).toBe(false);
  });

  it('inlines a negative-number const', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const GRAVITY = -9;
        export function g(): number { return GRAVITY; }
      `),
    ]);
    const mod = brs['mod.ts'];
    expect(/return -9/.test(mod), `negative const should inline:\n${mod}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.GRAVITY/.test(mod), `no accessor read:\n${mod}`).toBe(false);
  });

  it('does NOT inline an object-literal const (keeps accessor)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const CONFIG = { a: 1 };
        export function cfg(): object { return CONFIG; }
      `),
    ]);
    const mod = brs['mod.ts'];
    // Object const must still be accessed via the module accessor (or m/module in init),
    // never turned into a literal. The reference in cfg() (a non-init function) uses the
    // __hs_m accessor.
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.CONFIG/.test(mod), `object const must keep accessor:\n${mod}`).toBe(true);
  });

  it('does NOT inline an array-literal const (keeps accessor)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const ITEMS = [1, 2, 3];
        export function items(): number[] { return ITEMS; }
      `),
    ]);
    const mod = brs['mod.ts'];
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.ITEMS/.test(mod), `array const must keep accessor:\n${mod}`).toBe(true);
  });

  it('does NOT inline a `let` module binding (not const)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        let counter = 5;
        export function read(): number { return counter; }
        export function bump(): void { counter = counter + 1; }
      `),
    ]);
    const mod = brs['mod.ts'];
    // A mutable binding must never be inlined — reads must go through the accessor.
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.counter/.test(mod), `let binding must keep accessor:\n${mod}`).toBe(true);
    expect(/return 5/.test(mod), `let read must not be inlined to a literal:\n${mod}`).toBe(false);
  });

  it('does NOT inline a long string const (> 64 chars) but DOES inline a short one', async () => {
    const longStr = 'x'.repeat(70);
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const LONG = '${longStr}';
        const SHORT = 'short';
        export function a(): string { return LONG; }
        export function b(): string { return SHORT; }
      `),
    ]);
    const mod = brs['mod.ts'];
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.LONG/.test(mod), `long string must keep accessor:\n${mod}`).toBe(true);
    expect(/return "short"/.test(mod), `short string must inline:\n${mod}`).toBe(true);
  });

  it('inlines a big ARGB color const as a roLongInteger literal without emitting new HS-1075 warnings per reference', async () => {
    // 4278255615 (0xFF00FFFF) > MAX_ROKU_SAFE_INT. Cast as roLongInteger at the
    // definition so the big value is intentional (HS-1075 suppressed at the def).
    // Referenced at many sites: inlining must emit the `&`-suffixed literal and
    // must NOT re-raise HS-1075 at each reference site.
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/color.ts', `
          export const RED = 4278255615 as roLongInteger;
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { RED } from './color';
          function useColors(): number {
            const a = RED;
            const b = RED;
            const c = RED;
            return a + b + c;
          }
        `),
      ], false);

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter((d: any) => /HS-1075|NumericLiteralExceedsMaxRokuSafeInt/.test(d.message ?? ''));
      expect(hs1075.length, `no HS-1075 warnings expected (roLongInteger cast + inlined literal), got:\n${hs1075.map((d: any) => d.message).join('\n')}`).toBe(0);

      const main = (Object.values((builder.program as any).files) as any[])
        .find((f) => /main\.ts$/.test(f.srcPath));
      const brs: string = main.transpiledCode;
      // The literal is inlined with the roLongInteger `&` suffix at reference sites.
      const inlinedCount = (brs.match(/4278255615&/g) || []).length;
      expect(inlinedCount, `expected the big color literal inlined at 3 sites:\n${brs}`).toBeGreaterThanOrEqual(3);
      expect(/__hs_m_[A-Za-z0-9_]+\(\)\.RED/.test(brs), `RED should not be read via accessor:\n${brs}`).toBe(false);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });
});

describe('module const literal inlining (runtime correctness)', () => {
  it('inlined numbers, negatives, strings and booleans evaluate correctly across modules', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/consts.ts', `
        export const SPEED = 42;
        export const GRAVITY = -9;
        export const NAME = 'hosanna';
        export const ON = true;
        export const OFF = false;
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { SPEED, GRAVITY, NAME, ON, OFF } from './consts';
        function _main() {
          ht_return([
            ht_testResult(SPEED + 1, 43, 'inlined positive number'),
            ht_testResult(GRAVITY, -9, 'inlined negative number'),
            ht_testResult(GRAVITY * 2, -18, 'inlined negative number arithmetic'),
            ht_testResult(NAME, 'hosanna', 'inlined string'),
            ht_testResult(NAME === 'hosanna', true, 'inlined string equality'),
            ht_testResult(ON, true, 'inlined true'),
            ht_testResult(OFF, false, 'inlined false')
          ]);
        }
      `),
    ]);
  });

  it('same-module const references inline and still compute correctly', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { total } from './calc';
        function _main() {
          ht_return([ ht_testResult(total(), 100, 'same-module const inlined and summed') ]);
        }
      `),
      new HsTestFile('source/calc.ts', `
        const A = 40;
        const B = 60;
        export function total(): number { return A + B; }
      `),
    ]);
  });
});

// When a consumer's ONLY reference to an imported module is an inlined literal,
// the accessor call that used to force the source module's __hsModuleInit is
// gone. For source modules whose init has side effects (IMPURE), the consumer's
// own init gets exactly one idempotent __hs_m_<source>() call injected so the
// side effects still run (ES import semantics). PURE source modules get no
// injection. No-module consumers (no init to inject into) keep the accessor
// read for impure-module consts instead.
const INJECT_MARKER = "' init inlined-const source module";

describe('module const inlining preserves impure module init side effects', () => {
  it('(a) impure source: consumer inlines the literal AND injects one __hs_m call in its init', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/impure.ts', `
        import { setMark } from './flag';
        export const MAGIC = 7;
        setMark();
      `),
      new HsTestFile('source/flag.ts', `
        let marked = false;
        export function setMark(): void { marked = true; }
        export function isMarked(): boolean { return marked; }
      `),
      new HsTestFile('source/consumer.ts', `
        import { MAGIC } from './impure';
        export function magicTimesTwo(): number { return MAGIC * 2; }
      `),
    ]);
    const consumer = brs['consumer.ts'];
    expect(consumer).toBeTruthy();
    // Literal inlined — no accessor READ of the const.
    expect(/return 7 \* 2/.test(consumer), `expected inlined literal:\n${consumer}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.MAGIC/.test(consumer), `MAGIC must not be read via accessor:\n${consumer}`).toBe(false);
    // ...but exactly one idempotent init call to the impure source module is
    // injected into the consumer's own __hsModuleInit.
    const injected = consumer.split('\n').filter((l) => l.includes(INJECT_MARKER));
    expect(injected.length, `expected exactly one injected init call:\n${consumer}`).toBe(1);
    expect(/__hs_m_[A-Za-z0-9_]*impure[A-Za-z0-9_]*\(\)/.test(injected[0] ?? ''),
      `injected call should target the impure module: ${injected[0]}`).toBe(true);
  });

  it('(a) runtime: the impure module top-level mark() still executes', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { magicTimesTwo } from './consumer';
        import { isMarked } from './flag';
        function _main() {
          ht_return([
            ht_testResult(magicTimesTwo(), 14, 'inlined const value correct'),
            ht_testResult(isMarked(), true, 'impure source module init ran (mark set)')
          ]);
        }
      `),
      new HsTestFile('source/impure.ts', `
        import { setMark } from './flag';
        export const MAGIC = 7;
        setMark();
      `),
      new HsTestFile('source/flag.ts', `
        let marked = false;
        export function setMark(): void { marked = true; }
        export function isMarked(): boolean { return marked; }
      `),
      new HsTestFile('source/consumer.ts', `
        import { MAGIC } from './impure';
        export function magicTimesTwo(): number { return MAGIC * 2; }
      `),
    ]);
  });

  it('(b) pure source: no injected init call', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/pconsts.ts', `
        export const WIDTH = 320;
        export const LABEL = 'hi';
      `),
      new HsTestFile('source/consumer.ts', `
        import { WIDTH } from './pconsts';
        export function w2(): number { return WIDTH * 2; }
      `),
    ]);
    const consumer = brs['consumer.ts'];
    expect(consumer).toBeTruthy();
    expect(/return 320 \* 2/.test(consumer), `expected inlined literal:\n${consumer}`).toBe(true);
    // No injection, and no residual reference to the pure module at all.
    expect(consumer.includes(INJECT_MARKER), `no injected init call expected:\n${consumer}`).toBe(false);
    expect(/__hs_m_[A-Za-z0-9_]*pconsts[A-Za-z0-9_]*\(\)/.test(consumer),
      `no accessor call to the pure module expected:\n${consumer}`).toBe(false);
  });

  it('(c) mutual impure cycle: transpiles and runtime terminates with correct values', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { aSum } from './a';
        import { bSum } from './b';
        function _main() {
          ht_return([
            ht_testResult(aSum(), 15, 'a inlines B_VAL, cycle terminated'),
            ht_testResult(bSum(), 15, 'b inlines A_VAL, cycle terminated')
          ]);
        }
      `),
      new HsTestFile('source/a.ts', `
        import { B_VAL } from './b';
        let touchedA = false;
        function touchA(): void { touchedA = true; }
        touchA();
        export const A_VAL = 10;
        export function aSum(): number { return A_VAL + B_VAL; }
      `),
      new HsTestFile('source/b.ts', `
        import { A_VAL } from './a';
        let touchedB = false;
        function touchB(): void { touchedB = true; }
        touchB();
        export const B_VAL = 5;
        export function bSum(): number { return A_VAL + B_VAL; }
      `),
    ]);
  });

  it('(d) consumer with an additional non-inlined reference to the impure module: still exactly one injected call', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/impure2.ts', `
        let poked = false;
        function poke(): void { poked = true; }
        poke();
        export const MAGIC = 3;
        export function magicFn(): number { return 4; }
      `),
      new HsTestFile('source/consumer.ts', `
        import { MAGIC, magicFn } from './impure2';
        export function useBoth(): number { return MAGIC + magicFn(); }
      `),
    ]);
    const consumer = brs['consumer.ts'];
    expect(consumer).toBeTruthy();
    // The const inlines; the function keeps its accessor call.
    expect(/__hs_m_[A-Za-z0-9_]*impure2[A-Za-z0-9_]*\(\)\.magicFn\(\)/.test(consumer),
      `magicFn should still go through the accessor:\n${consumer}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.MAGIC/.test(consumer), `MAGIC must not be read via accessor:\n${consumer}`).toBe(false);
    // Injection is deduped per (consumer, source) pair: exactly one, harmless
    // alongside the existing accessor call (init is idempotent).
    const injected = consumer.split('\n').filter((l) => l.includes(INJECT_MARKER));
    expect(injected.length, `expected exactly one injected init call:\n${consumer}`).toBe(1);
  });

  it('(e) no-module consumer of an IMPURE module const keeps the accessor read (no init to inject into)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/impure3.ts', `
        let poked = false;
        function poke(): void { poked = true; }
        poke();
        export const MAGIC = 9;
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { MAGIC } from './impure3';
        function readMagic(): number { return MAGIC; }
      `),
    ]);
    const main = brs['main.ts'];
    expect(main).toBeTruthy();
    // hs:no-module files have no __hsModuleInit; falling back to the accessor
    // preserves the pre-inlining lazy-init semantics for the impure source.
    expect(/__hs_m_[A-Za-z0-9_]*impure3[A-Za-z0-9_]*\(\)\.MAGIC/.test(main),
      `no-module consumer should keep accessor for impure-module const:\n${main}`).toBe(true);
  });
});

// transpileOptions.optimizeModuleConsts kill switch: false restores the pre-inlining
// accessor-read emission for every reference (default/absent = inlining on).
describe('module const literal inlining — optimizeModuleConsts flag', () => {
  it('flag false: a same-module number const keeps the accessor read (no literal inlined)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const SPEED = 42;
        export function go(): number { return SPEED + SPEED; }
      `),
    ], { transpileOptions: { optimizeModuleConsts: false } });
    const mod = brs['mod.ts'];
    expect(mod).toBeTruthy();
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.SPEED/.test(mod), `SPEED should be read via accessor when flag off:\n${mod}`).toBe(true);
    expect(/return 42 \+ 42/.test(mod), `literal must NOT be inlined when flag off:\n${mod}`).toBe(false);
  });

  it('flag false: an imported IMPURE-module const keeps the accessor read (no dependency injection)', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/impureoff.ts', `
        let poked = false;
        function poke(): void { poked = true; }
        poke();
        export const MAGIC = 9;
      `),
      new HsTestFile('source/consumer.ts', `
        import { MAGIC } from './impureoff';
        export function readMagic(): number { return MAGIC; }
      `),
    ], { transpileOptions: { optimizeModuleConsts: false } });
    const consumer = brs['consumer.ts'];
    expect(consumer).toBeTruthy();
    expect(/__hs_m_[A-Za-z0-9_]*impureoff[A-Za-z0-9_]*\(\)\.MAGIC/.test(consumer),
      `MAGIC should be read via accessor when flag off:\n${consumer}`).toBe(true);
  });

  it('flag true (explicit) inlines the same-module const, matching the default', async () => {
    const brs = await transpileToBrs([
      new HsTestFile('source/mod.ts', `
        const SPEED = 42;
        export function go(): number { return SPEED + SPEED; }
      `),
    ], { transpileOptions: { optimizeModuleConsts: true } });
    const mod = brs['mod.ts'];
    expect(/return 42 \+ 42/.test(mod), `explicit true should inline like the default:\n${mod}`).toBe(true);
    expect(/__hs_m_[A-Za-z0-9_]+\(\)\.SPEED/.test(mod), `no accessor read expected when inlining on:\n${mod}`).toBe(false);
  });

  it('runtime parity: inlined vs accessor forms produce identical results', async () => {
    const mainFile = () => new HsTestFile('source/main.ts', `// hs:no-module
      import { total } from './calc';
      function _main() {
        ht_return([ ht_testResult(total(), 100, 'const arithmetic parity (flag-independent)') ]);
      }
    `);
    const calcFile = () => new HsTestFile('source/calc.ts', `
      const A = 40;
      const B = 60;
      export function total(): number { return A + B; }
    `);
    // Inlining ON (default).
    await transpileAndRunBrs([mainFile(), calcFile()]);
    // Inlining OFF — same asserted result via the accessor path.
    await transpileAndRunBrs(
      [mainFile(), calcFile()],
      undefined, true, undefined, false,
      { transpileOptions: { optimizeModuleConsts: false } }
    );
  });
});
