import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

/**
 * Adversarial hardening suite for the optimized expression-lowering pass
 * (processOptimizedNullishCoalescingExpression / processOptimizedConditionalExpression
 * in NullishCoalescing-utils.ts), which lifts `x = a ?? b` and `x = c ? a : b`
 * assignments into if/else statements instead of hs_coalesce/hs_ternary/IIFE forms.
 *
 * Every runtime test asserts JS-correct semantics of the transpiled BRS; the
 * diagnostic tests assert that unsupported shapes fail loudly instead of
 * miscompiling silently.
 */
describe('expression lifting hardening', () => {

  // ---------------------------------------------------------------------------
  // 1. Logical / exotic compound assignment operators feeding the pass.
  //    These operators must NOT be hijacked by the lift: ??=/||=/&&= carry
  //    their own short-circuit semantics and %=/**= have no BRS compound form.
  // ---------------------------------------------------------------------------
  describe('logical and exotic compound operators', () => {

    it('x ??= a ?? b keeps existing non-null x', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function val(): any { return "A"; }
function _main() {
  let x: any = "keep";
  const a: any = val();
  x ??= a ?? "B";
  let y: any = undefined;
  y ??= a ?? "B";
  ht_return([
    ht_testResult(x, "keep", "??= must not overwrite non-null target"),
    ht_testResult(y, "A", "??= assigns when target is null")
  ]);
}
`)
      ]);
    });

    it('x ||= v ?? fb keeps truthy x', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "truthy";
  const v: any = maybe();
  x ||= v ?? "fb";
  let y: any = "";
  y ||= v ?? "fb";
  ht_return([
    ht_testResult(x, "truthy", "||= must not overwrite truthy target"),
    ht_testResult(y, "fb", "||= assigns when target falsy")
  ]);
}
`)
      ]);
    });

    it('x &&= v ?? fb keeps falsy x', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "";
  const v: any = maybe();
  x &&= v ?? "fb";
  let y: any = "yes";
  y &&= v ?? "fb";
  ht_return([
    ht_testResult(x, "", "&&= must not overwrite falsy target"),
    ht_testResult(y, "fb", "&&= assigns when target truthy")
  ]);
}
`)
      ]);
    });

    it('x ??= c ? a : b keeps existing non-null x (ternary RHS)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x: any = "keep";
  const c = true;
  x ??= c ? "A" : "B";
  let y: any = null;
  y ??= c ? "A" : "B";
  ht_return([
    ht_testResult(x, "keep", "??= with ternary RHS must not overwrite"),
    ht_testResult(y, "A", "??= with ternary RHS assigns when null")
  ]);
}
`)
      ]);
    });

    it('x ||= c ? a : b keeps truthy x (ternary RHS)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x: any = "truthy";
  x ||= false ? "A" : "B";
  let y: any = 0;
  y ||= false ? "A" : "B";
  ht_return([
    ht_testResult(x, "truthy", "||= with ternary RHS must not overwrite"),
    ht_testResult(y, "B", "||= with ternary RHS assigns when falsy")
  ]);
}
`)
      ]);
    });

    it('x **= c ? a : b applies exponentiation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x = 3;
  x **= true ? 2 : 3;
  ht_return([
    ht_testResult(x, 9, "**= must exponentiate, not plain-assign")
  ]);
}
`)
      ]);
    });

    it('x %= a ?? b applies remainder', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function val(): any { return 3; }
function _main() {
  let x = 7;
  const a: any = val();
  // hs:disable-next-line HS-1163
  x %= a ?? 5;
  let y = 7;
  const n: any = maybe();
  // hs:disable-next-line HS-1163
  y %= n ?? 5;
  ht_return([
    ht_testResult(x, 1, "%= with non-null left"),
    ht_testResult(y, 2, "%= with null left takes fallback")
  ]);
}
`)
      ]);
    });

    it('x %= c ? a : b applies remainder (ternary RHS)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x = 7;
  x %= true ? 3 : 5;
  ht_return([
    ht_testResult(x, 1, "%= with ternary RHS")
  ]);
}
`)
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Assignments in expression (non-statement) position: BRS assignments are
  //    statements, so using their value must be an explicit compile error
  //    (HS-1139) rather than a silent boolean-comparison miscompile.
  // ---------------------------------------------------------------------------
  describe('assignment in expression position is diagnosed', () => {

    it('assignment with ?? as call argument raises HS-1139', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function echo(v: any): any { return v; }
function _main() {
  let x: any = "old";
  const got = echo(x = maybe() ?? "fb");
  ht_return([ht_testResult(got, "fb")]);
}
`)
      ], /AssignmentExpressionValueNotSupported/);
    });

    it('assignment with ternary as call argument raises HS-1139', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `// hs:no-module
function echo(v: any): any { return v; }
function _main() {
  let x: any = "old";
  const got = echo(x = true ? "A" : "B");
  ht_return([ht_testResult(got, "A")]);
}
`)
      ], /AssignmentExpressionValueNotSupported/);
    });

    it('chained assignment y = (x = a ?? b) raises HS-1139', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "oldx";
  let y: any = "oldy";
  y = (x = maybe() ?? "fb");
  ht_return([ht_testResult(y, "fb")]);
}
`)
      ], /AssignmentExpressionValueNotSupported/);
    });

    it('plain chained assignment y = (x = 5) raises HS-1139', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x: any = "oldx";
  let y: any = "oldy";
  y = (x = 5);
  ht_return([ht_testResult(y, 5)]);
}
`)
      ], /AssignmentExpressionValueNotSupported/);
    });

    it('return x = a ?? b raises HS-1139', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function doIt(a: any): any {
  let x: any = "old";
  return x = a ?? "fb";
}
function _main() {
  ht_return([ht_testResult(doIt(maybe()), "fb")]);
}
`)
      ], /AssignmentExpressionValueNotSupported/);
    });

    it('erased wrappers around statement-level assignments do not raise HS-1139', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "old";
  (x = maybe() ?? "fb") as any;
  let y: any = "old";
  (y = 5)!;
  let z: any = "old";
  void (z = 7);
  ht_return([
    ht_testResult(x, "fb", "cast-wrapped statement assignment with ??"),
    ht_testResult(y, 5, "non-null-asserted statement assignment"),
    ht_testResult(z, 7, "void statement assignment keeps side effect")
  ]);
}
`)
      ]);
    });

    it('cast-wrapped assignment in value position still raises HS-1139', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x: any = "oldx";
  let y: any = "oldy";
  y = ((x = 5) as any);
  ht_return([ht_testResult(y, 5)]);
}
`)
      ], /AssignmentExpressionValueNotSupported/);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Module-scope variable targets: writes must go through the
  //    __hs_m_<module>() accessor, so the lift must bail.
  // ---------------------------------------------------------------------------
  describe('module variable targets', () => {

    it('?? assignment to module-level variable from module function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { setCache, getCache } from './cache';
function _main() {
  setCache(undefined);
  const fallback = getCache();
  setCache("real");
  const real = getCache();
  ht_return([
    ht_testResult(fallback, "default", "module var gets ?? fallback"),
    ht_testResult(real, "real", "module var gets ?? left value")
  ]);
}
`),
        new HsTestFile('source/cache.ts', `
export let cache = "initial";
export function setCache(v?: string) {
  cache = v ?? "default";
}
export function getCache(): string {
  return cache;
}
`)
      ]);
    });

    it('ternary assignment to module-level variable from module function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { setMode, getMode } from './mode';
function _main() {
  setMode(true);
  const dark = getMode();
  setMode(false);
  const light = getMode();
  ht_return([
    ht_testResult(dark, "dark", "module var ternary consequent"),
    ht_testResult(light, "light", "module var ternary alternate")
  ]);
}
`),
        new HsTestFile('source/mode.ts', `
export let mode = "unset";
export function setMode(isDark: boolean) {
  mode = isDark ? "dark" : "light";
}
export function getMode(): string {
  return mode;
}
`)
      ]);
    });

    it('module-level let initialized with ??', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { getValue } from './modinit';
function _main() {
  ht_return([
    ht_testResult(getValue(), "fb", "module-level ?? initializer")
  ]);
}
`),
        new HsTestFile('source/modinit.ts', `
function maybe(): any { return undefined; }
export let value = maybe() ?? "fb";
export function getValue(): string {
  return value;
}
`)
      ]);

      const moduleSource = result.files.find(file => file.path.endsWith('modinit.brs'))?.contents ?? '';
      const helperMatches = [...moduleSource.matchAll(/(hs_tmp_\d+) = function\(m\)/g)];
      expect(helperMatches).toHaveLength(1);
      const helperName = helperMatches[0][1];
      const moduleInitStart = moduleSource.indexOf('module.__hsModuleInit = function()');
      const helperStart = moduleSource.indexOf(`${helperName} = function(m)`);
      const initializerCall = moduleSource.indexOf(`m["value"] = ${helperName}(m)`);
      expect(helperStart).toBeGreaterThan(moduleInitStart);
      expect(initializerCall).toBeGreaterThan(helperStart);
    });

    it('later module declarator initialized with ?? shares module-init helper scope', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { getValues } from './modmulti';
function _main() {
  const values: { first: number; value: string } = getValues();
  ht_return([
    ht_testResult(values.first, 1, "first module declarator"),
    ht_testResult(values.value, "fb", "later module ?? declarator")
  ]);
}
`),
        new HsTestFile('source/modmulti.ts', `
function maybe(): any { return undefined; }
export let first = 1, value = maybe() ?? "fb";
export function getValues(): any {
  return { first, value };
}
`)
      ]);

      const moduleSource = result.files.find(file => file.path.endsWith('modmulti.brs'))?.contents ?? '';
      const helperMatches = [...moduleSource.matchAll(/(hs_tmp_\d+) = function\(m\)/g)];
      expect(helperMatches).toHaveLength(1);
      const moduleInitStart = moduleSource.indexOf('module.__hsModuleInit = function()');
      const helperStart = moduleSource.indexOf(`${helperMatches[0][1]} = function(m)`);
      expect(helperStart).toBeGreaterThan(moduleInitStart);
    });

    it('module-level let initialized with ternary', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { getFlag } from './modternary';
function _main() {
  ht_return([
    ht_testResult(getFlag(), "on", "module-level ternary initializer")
  ]);
}
`),
        new HsTestFile('source/modternary.ts', `
function isEnabled(): boolean { return true; }
export let flag = isEnabled() ? "on" : "off";
export function getFlag(): string {
  return flag;
}
`)
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Closure interactions
  // ---------------------------------------------------------------------------
  describe('closure interactions', () => {

    it('concise arrows and block bodies update captured locals with literal operands', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let total = 0;
  const nums = [1, undefined, 3];
  nums.forEach(v => total += v ?? 10);
  let x = "init";
  const choose = () => { x = true ? "A" : "B"; };
  choose();
  ht_return([
    ht_testResult(total, 14, "forEach accumulates into the outer total"),
    ht_testResult(x, "A", "ternary updates the outer local")
  ]);
}
`)
      ]);
    });

    it('compound assignment in a concise arrow reads the captured total before the ?? fallback', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let total = 0;
  const seen: number[] = [];
  const fallback = () => {
    seen.push(total);
    total = 100;
    return 10;
  };
  const nums = [1, undefined, 3];
  nums.forEach(v => total += v ?? fallback());
  ht_return([
    ht_testResult(seen.join(","), "1", "fallback runs once after the first addition"),
    ht_testResult(total, 14, "+= uses the total read before the fallback changed it")
  ]);
}
`)
      ]);
    });

    it('?? writes to a captured local and skips the fallback for an empty string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x = "init";
  const calls: string[] = [];
  const maybe = (value?: string) => { calls.push("left"); return value; };
  const fallback = () => { calls.push("right"); return "fb"; };
  const write = (value?: string) => { x = maybe(value) ?? fallback(); };
  write(undefined);
  const first = x;
  write("");
  ht_return([
    ht_testResult(first, "fb", "undefined selects the fallback"),
    ht_testResult(x, "", "empty string is preserved"),
    ht_testResult(calls.join(","), "left,right,left", "left runs once per write")
  ]);
}
`)
      ]);
    });

    it('ternary writes to a captured local and evaluates only the selected branch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let x = "init";
  const calls: string[] = [];
  const condition = (flag: boolean) => { calls.push("test"); return flag; };
  const branch = (value: string) => { calls.push(value); return value; };
  const write = (flag: boolean) => { x = condition(flag) ? branch("A") : branch("B"); };
  write(true);
  const first = x;
  write(false);
  ht_return([
    ht_testResult(first, "A", "true selects the consequent"),
    ht_testResult(x, "B", "false selects the alternate"),
    ht_testResult(calls.join(","), "test,A,test,B", "condition runs before each selected branch")
  ]);
}
`)
      ]);
    });

    it('?? declaration inside closure body using closure params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const nums = [undefined, 5] as any[];
  const out = nums.map((v: any) => {
    const r = v ?? -1;
    return r;
  });
  ht_return([
    ht_testResult(out[0], -1, "closure param ?? fallback"),
    ht_testResult(out[1], 5, "closure param ?? value")
  ]);
}
`)
      ]);
    });

    it('declaration with ?? whose variable is later captured by a closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  const x = maybe() ?? "captured-fb";
  const get = () => x;
  ht_return([
    ht_testResult(get(), "captured-fb", "captured var sees ?? init value")
  ]);
}
`)
      ]);
    });

    it('closure passed to super() using ctor param with ??', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
class Base {
  getter: () => string;
  constructor(getter: () => string) {
    this.getter = getter;
  }
  read(): string {
    return this.getter();
  }
}
class Child extends Base {
  constructor(name?: string) {
    super(() => name ?? "anon");
  }
}
function _main() {
  const a = new Child("bob");
  const b = new Child(undefined);
  ht_return([
    ht_testResult(a.read(), "bob", "super() closure sees ctor param"),
    ht_testResult(b.read(), "anon", "super() closure ?? fallback")
  ]);
}
`)
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Statement-context edge cases (brace-less branches, declarators, loops, switch)
  // ---------------------------------------------------------------------------
  describe('statement context edge cases', () => {

    it('brace-less if/else bodies with ?? and ternary assignments', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "old";
  let y: any = "old";
  const a: any = maybe();
  const c = false;
  if (c) x = a ?? "then-fb"; else x = a ?? "else-fb";
  if (!c) y = c ? "t" : "braceless-ternary";
  ht_return([
    ht_testResult(x, "else-fb", "brace-less else with ??"),
    ht_testResult(y, "braceless-ternary", "brace-less if with ternary")
  ]);
}
`)
      ]);
    });

    it('brace-less for body with ?? assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "old";
  const a: any = maybe();
  for (let k = 0; k < 2; k++) x = a ?? "loop-fb";
  let y = 0;
  for (let i = 0; i < 3; i++) y += (i === 1 ? 10 : 1);
  ht_return([
    ht_testResult(x, "loop-fb", "brace-less for body with ??"),
    ht_testResult(y, 12, "brace-less for body with ternary")
  ]);
}
`)
      ]);
    });

    it('multi-declarator declarations with ?? and ternary inits', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x = maybe() ?? "fb", y = 2, z = true ? "T" : "F";
  ht_return([
    ht_testResult(x, "fb", "first declarator ??"),
    ht_testResult(y, 2, "middle declarator plain"),
    ht_testResult(z, "T", "last declarator ternary")
  ]);
}
`)
      ]);
    });

    it('plain multi-declarator declaration emits one statement per declarator', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let a = 1, b = 2, c = a + b;
  ht_return([
    ht_testResult(a, 1),
    ht_testResult(b, 2),
    ht_testResult(c, 3)
  ]);
}
`)
      ]);
    });

    it('for-init declarator and for-update assignment with ??', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybeStart(): any { return undefined; }
function _main() {
  let iterations = 0;
  for (let i: number = maybeStart() ?? 0; i < 3; i++) {
    iterations++;
  }
  let j = 0;
  let steps = 0;
  const nxt: any = maybeStart();
  for (j = 0; j < 3; j = nxt ?? j + 1) {
    steps++;
  }
  ht_return([
    ht_testResult(iterations, 3, "for-init ?? declarator"),
    ht_testResult(steps, 3, "for-update ?? assignment")
  ]);
}
`)
      ]);
    });

    it('switch case bodies with ?? and ternary assignments', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function pick(k: number): string {
  let out: any = "unset";
  const a: any = maybe();
  switch (k) {
    case 1:
      out = a ?? "one-fb";
      break;
    case 2:
      out = k === 2 ? "two" : "not-two";
      break;
    default:
      out = "default";
  }
  return out;
}
function _main() {
  ht_return([
    ht_testResult(pick(1), "one-fb", "case with ??"),
    ht_testResult(pick(2), "two", "case with ternary"),
    ht_testResult(pick(9), "default", "default case")
  ]);
}
`)
      ]);
    });

    it('try/catch bodies with ?? assignments', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = "old";
  try {
    x = maybe() ?? "try-fb";
  } catch (e) {
    x = "caught";
  }
  ht_return([
    ht_testResult(x, "try-fb", "?? assignment inside try")
  ]);
}
`)
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Evaluation-order and double-evaluation
  // ---------------------------------------------------------------------------
  describe('evaluation order and double evaluation', () => {

    it('ternary assignment runs exactly one branch side effect', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function incr(c: { n: number }): string { c.n++; return "inc"; }
function decr(c: { n: number }): string { c.n += 100; return "dec"; }
function _main() {
  const c = { n: 0 };
  let x: any = "old";
  x = true ? incr(c) : decr(c);
  ht_return([
    ht_testResult(x, "inc", "consequent taken"),
    ht_testResult(c.n, 1, "exactly one branch evaluated once")
  ]);
}
`)
      ]);
    });

    it('?? assignment evaluates left exactly once and right only on null', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function left(c: { left: number; right: number }): any { c.left++; return "L"; }
function right(c: { left: number; right: number }): any { c.right++; return "R"; }
function _main() {
  const c = { left: 0, right: 0 };
  let x: any = "old";
  x = left(c) ?? right(c);
  ht_return([
    ht_testResult(x, "L", "left value wins"),
    ht_testResult(c.left, 1, "left evaluated exactly once"),
    ht_testResult(c.right, 0, "right not evaluated when left non-null")
  ]);
}
`)
      ]);
    });

    it('?? right side is not evaluated when it would crash', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function val(): any { return "safe"; }
function maybe(): any { return undefined; }
function _main() {
  const a: any = val();
  const broken: any = maybe();
  // hs:disable-next-line HS-1163
  const x = a ?? broken.wouldCrash;
  ht_return([
    ht_testResult(x, "safe", "right member-access on invalid must not run")
  ]);
}
`)
      ]);
    });

    it('chained x = a ?? b ?? c', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function mid(): any { return "mid"; }
function _main() {
  const a: any = maybe();
  const b: any = maybe();
  let x: any = "old";
  x = a ?? b ?? "last";
  const y = a ?? mid() ?? "last";
  ht_return([
    ht_testResult(x, "last", "chain falls through to last"),
    ht_testResult(y, "mid", "chain stops at first non-null")
  ]);
}
`)
      ]);
    });

    it('optional chain left operand x = o?.a?.b ?? fb', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  const o: any = { a: { b: "deep" } };
  const n: any = maybe();
  let x: any = "old";
  // hs:disable-next-line HS-1163
  x = o?.a?.b ?? "fb";
  let y: any = "old";
  // hs:disable-next-line HS-1163
  y = n?.a?.b ?? "fb";
  ht_return([
    ht_testResult(x, "deep", "optional chain value"),
    ht_testResult(y, "fb", "optional chain fallback")
  ]);
}
`)
      ]);
    });

    it('compound x += a ?? b evaluates correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function val(): any { return 5; }
function _main() {
  let x = 10;
  const a: any = val();
  // hs:disable-next-line HS-1163
  x += a ?? 100;
  let y = 10;
  const n: any = maybe();
  // hs:disable-next-line HS-1163
  y += n ?? 7;
  ht_return([
    ht_testResult(x, 15, "+= with non-null"),
    ht_testResult(y, 17, "+= with fallback")
  ]);
}
`)
      ]);
    });

    it('self-referencing x = x ?? y and x = c ? x : y', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  let x: any = maybe();
  x = x ?? "seeded";
  x = x ?? "not-taken";
  let z: any = "zval";
  z = z !== null ? z : "other";
  ht_return([
    ht_testResult(x, "seeded", "x = x ?? y seeds once"),
    ht_testResult(z, "zval", "self-referential ternary keeps value")
  ]);
}
`)
      ]);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Wrapped operands (casts) and misc parity
  // ---------------------------------------------------------------------------
  describe('wrapped operands and parity', () => {

    it('cast-wrapped ?? assignment: x = (a ?? b) as string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function val(): any { return "v"; }
function _main() {
  const x = (maybe() ?? "fb") as string;
  const y = (val() ?? "fb") as string;
  ht_return([
    ht_testResult(x, "fb", "cast-wrapped ?? fallback"),
    ht_testResult(y, "v", "cast-wrapped ?? value")
  ]);
}
`)
      ]);
    });

    it('cast-wrapped ternary assignment: x = (c ? a : b) as string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const x = (true ? "A" : "B") as string;
  ht_return([
    ht_testResult(x, "A", "cast-wrapped ternary")
  ]);
}
`)
      ]);
    });

    it('boolean-annotated declarator with non-boolean ?? init still coerces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function val(): any { return "truthy-string"; }
function _main() {
  const b: boolean = val() ?? maybe();
  ht_return([
    ht_testResult(b, true, "boolean declarator coerces ?? init through hs_truthy")
  ]);
}
`)
      ]);
    });

    it('bare optional param used with ?? gets invalid default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function greet(name?: string): string {
  const n = name ?? "guest";
  return n;
}
function _main() {
  ht_return([
    ht_testResult(greet(), "guest", "omitted optional param falls back"),
    ht_testResult(greet("zoe"), "zoe", "provided optional param used")
  ]);
}
`)
      ]);
    });

    it('ternary in argument position with side-effect branches', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function pickA(c: { n: number }): string { c.n++; return "A"; }
function pickB(c: { n: number }): string { c.n += 100; return "B"; }
function echo(v: string): string { return v; }
function _main() {
  const c = { n: 0 };
  const got = echo(false ? pickA(c) : pickB(c));
  ht_return([
    ht_testResult(got, "B", "argument ternary picks alternate"),
    ht_testResult(c.n, 100, "only alternate side effect ran")
  ]);
}
`)
      ]);
    });

    it('?? in object literal property and array element positions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  const obj = { v: maybe() ?? "obj-fb" };
  const arr = [maybe() ?? "arr-fb"];
  ht_return([
    ht_testResult(obj.v, "obj-fb", "object property ??"),
    ht_testResult(arr[0], "arr-fb", "array element ??")
  ]);
}
`)
      ]);
    });

    it('nested ternary in assignment: x = c1 ? (c2 ? a : b) : d', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const c1 = true;
  const c2 = false;
  const x = c1 ? (c2 ? "a" : "b") : "d";
  ht_return([
    ht_testResult(x, "b", "nested ternary inner alternate")
  ]);
}
`)
      ]);
    });

    it('?? nested inside ternary branches of an assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function _main() {
  const c = true;
  const x = c ? (maybe() ?? "inner-fb") : "alt";
  ht_return([
    ht_testResult(x, "inner-fb", "?? inside ternary consequent")
  ]);
}
`)
      ]);
    });
  });
});
