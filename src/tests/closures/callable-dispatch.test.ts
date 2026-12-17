import { describe, expect, it, vi } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { DiagnosticSeverity, printDiagnostics } from '../../diagnosticUtils';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

// Interface function-typed properties (PropertySignature) can be satisfied
// structurally by EITHER an object-literal/arrow implementation (a transpiled
// closure object) or a class METHOD (a plain BrightScript function). Call
// sites must dispatch correctly for both — previously they emitted
// `.call(invalid, [...])` unconditionally, which crashed on class instances
// ("Member function not found"): the HosanarioLevelScene floatingTextCamera
// marker.

describe('interface function-typed property dispatch', async () => {
  it('dispatches to closure impls and class-method impls (m bound to instance)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Camera {
          toScreenX: (x: number) => number;
        }
        class RealCamera {
          offset = 100;
          toScreenX(x: number): number {
            return x + this.offset;
          }
        }
        function project(camera: Camera, x: number): number {
          return camera.toScreenX(x);
        }
        function _main() {
          const adapter: Camera = { toScreenX: (x) => x + 1 };
          const real = new RealCamera();
          ht_return([
            ht_testResult(project(adapter, 5), 6, 'object-literal arrow impl dispatches via closure'),
            ht_testResult(project(real, 5), 105, 'class method impl dispatches with m bound to instance'),
          ]);
        }
      `)
    ]);
  });

  it('dispatches typed indexed calls to the selected method or closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface CounterActions {
          add: (delta: number) => number;
          subtract: (delta: number) => number;
        }
        interface Methods {
          add(delta: number): number;
          subtract(delta: number): number;
        }
        class Counter {
          total = 10;
          add(delta: number) { this.total += delta; return this.total; }
          subtract(delta: number) { this.total -= delta; return this.total; }
        }
        function byKey(plugin: CounterActions, action: keyof CounterActions, delta: number) {
          return plugin[action](delta);
        }
        function byMethod(plugin: Methods, action: keyof Methods, delta: number) {
          return plugin[action](delta);
        }
        function byClass(plugin: Counter, action: keyof Methods, delta: number) {
          return plugin[action](delta);
        }
        function byName(plugin: CounterActions, delta: number) { return plugin.add(delta); }
        function byOptional(plugin: Partial<CounterActions>, action: keyof CounterActions, probe: Counter) {
          return plugin[action]?.(probe.add(1));
        }
        function _main() {
          const instance = new Counter();
          const state = new Counter();
          const closures: CounterActions = {
            add: (n) => state.add(n),
            subtract: (n) => state.subtract(n)
          };
          const probe = new Counter();
          ht_return([
            ht_testResult(byKey(instance, 'subtract', 3), 7, 'subtract on class'),
            ht_testResult(byKey(instance, 'add', 4), 11, 'add on same class instance'),
            ht_testResult(byKey(closures, 'subtract', 3), 7, 'subtract via closure'),
            ht_testResult(byKey(closures, 'add', 4), 11, 'add via closure'),
            ht_testResult(byMethod(instance, 'subtract', 1), 10, 'method signature'),
            ht_testResult(byClass(instance, 'add', 2), 12, 'concrete class'),
            ht_testResult(byName(instance, 1), 13, 'named method control'),
            ht_testResult(byName(closures, 1), 12, 'named closure control'),
            ht_testResult(byOptional({}, 'subtract', probe), undefined, 'absent member'),
            ht_testResult(probe.total, 10, 'missing member skips the argument'),
            ht_testResult(byOptional(instance, 'subtract', probe), 2, 'present optional method'),
            ht_testResult(byOptional(closures, 'add', probe), 24, 'present optional closure'),
          ]);
        }
      `)
    ]);
  });

  it('evaluates an optional receiver, indexed key and arguments in order', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        type Actions = Record<string, (v: number) => number>;
        class Probe {
          trace = '';
          receiver(target: Actions | undefined) { this.trace += 'r'; return target; }
          key() { this.trace += 'k'; return 'add'; }
          argument() { this.trace += 'a'; return 4; }
          run(target: Actions | undefined) {
            return this.receiver(target)?.[this.key()]?.(this.argument());
          }
        }
        function _main() {
          const p = new Probe();
          const actions: Actions = { add: (n) => n + 1 };
          ht_return([
            ht_testResult(p.run(undefined), undefined, 'missing receiver'),
            ht_testResult(p.trace, 'r', 'skips key and argument'),
            ht_testResult(p.run({}), undefined, 'missing member'),
            ht_testResult(p.trace, 'rrk', 'evaluates key once and skips argument'),
            ht_testResult(p.run(actions), 5, 'present closure'),
            ht_testResult(p.trace, 'rrkrka', 'evaluates receiver, key and argument once in order'),
          ]);
        }
      `)
    ]);
  });

  it('dispatches class fields holding arrows through the same interface', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Resolver {
          resolve: (bundleId: string, key: string, fallback: string) => string;
        }
        class ArrowFieldResolver {
          prefix = 'af';
          resolve = (bundleId: string, key: string, fallback: string): string => {
            return this.prefix + ':' + bundleId + '/' + key + '?' + fallback;
          };
        }
        class MethodResolver {
          prefix = 'mr';
          resolve(bundleId: string, key: string, fallback: string): string {
            return this.prefix + ':' + bundleId + '/' + key + '?' + fallback;
          }
        }
        function runResolver(r: Resolver): string {
          return r.resolve('b', 'k', 'f');
        }
        function _main() {
          ht_return([
            ht_testResult(runResolver(new ArrowFieldResolver()), 'af:b/k?f', 'arrow-field impl works (3 args)'),
            ht_testResult(runResolver(new MethodResolver()), 'mr:b/k?f', 'method impl works (3 args)'),
          ]);
        }
      `)
    ]);
  });

  it('handles optional chaining on interface function properties', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Drawable {
          draw?: (x: number) => number;
        }
        class MethodDrawable {
          draw(x: number): number {
            return x * 2;
          }
        }
        function tryDraw(d: Drawable | undefined, x: number): number | undefined {
          return d?.draw?.(x);
        }
        function _main() {
          const empty: Drawable = {};
          ht_return([
            ht_testResult(tryDraw(new MethodDrawable(), 4), 8, 'optional chain dispatches to method impl'),
            ht_testResult(tryDraw({ draw: (x) => x * 3 }, 4), 12, 'optional chain dispatches to closure impl'),
            ht_testResult(tryDraw(empty, 4), undefined, 'missing optional member yields undefined'),
            ht_testResult(tryDraw(undefined, 4), undefined, 'invalid receiver yields undefined'),
          ]);
        }
      `)
    ]);
  });

  it('emits HS-1138 warning at dual-dispatch call sites', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Camera {
          toScreenX: (x: number) => number;
        }
        function project(camera: Camera, x: number): number {
          return camera.toScreenX(x);
        }
        function _main() {
          project({ toScreenX: (x) => x + 1 }, 5);
        }
      `)
    ], [/InterfaceFunctionPropertyDualDispatch: 'toScreenX'/]);
  });

  it('demotes HS-1138 with diagnosticSeverityOverrides and respects diagnosticLevel output', async () => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Camera {
          toScreenX: (x: number) => number;
        }
        function project(camera: Camera, x: number): number {
          return camera.toScreenX(x);
        }
        function _main() {
          project({ toScreenX: (x) => x + 1 }, 5);
        }
      `)
    ], false, {
      diagnosticSeverityOverrides: {
        'HS-1138': 'hint'
      },
      diagnosticLevel: 'warn'
    });

    const diagnostics = builder.program.getDiagnostics();
    const hs1138 = diagnostics.find(d => d.code === 'HS-1138');
    expect(hs1138?.severity).toBe(DiagnosticSeverity.Hint);

    const warnOutput: string[] = [];
    const infoSpy = vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => {
      warnOutput.push(args.map(String).join(' '));
    });
    try {
      printDiagnostics(diagnostics as any, builder.options as any, builder.program);
      expect(warnOutput.join('\n')).not.toContain('HS-1138');

      warnOutput.length = 0;
      printDiagnostics(diagnostics as any, { ...builder.options, diagnosticLevel: 'hint' } as any, builder.program);
      expect(warnOutput.join('\n')).toContain('HS-1138');
    } finally {
      infoSpy.mockRestore();
      builder.program.cleanup();
    }
  });

  it('still suppresses HS-1138 with hs:disable-next-line', async () => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Camera {
          toScreenX: (x: number) => number;
        }
        function project(camera: Camera, x: number): number {
          // hs:disable-next-line HS-1138
          return camera.toScreenX(x);
        }
        function _main() {
          project({ toScreenX: (x) => x + 1 }, 5);
        }
      `)
    ], false, {});

    try {
      expect(builder.program.getDiagnostics().some(d => d.code === 'HS-1138')).toBe(false);
    } finally {
      builder.program.cleanup();
    }
  });

  it('keeps state mutations visible through method dispatch', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface Counter {
          bump: (by: number) => number;
        }
        class StatefulCounter {
          total = 0;
          bump(by: number): number {
            this.total = this.total + by;
            return this.total;
          }
        }
        function bumpTwice(c: Counter): number {
          c.bump(2);
          return c.bump(3);
        }
        function _main() {
          const counter = new StatefulCounter();
          const result = bumpTwice(counter);
          ht_return([
            ht_testResult(result, 5, 'method dispatch accumulates state across calls'),
            ht_testResult(counter.total, 5, 'mutations through dispatch land on the instance'),
          ]);
        }
      `)
    ]);
  });
});
