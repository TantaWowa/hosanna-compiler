import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

// Repro tests for two arity-related codegen gaps reported from device testing:
//
// 1. Bare `?` optional constructor params not getting `= invalid` defaults in some
//    codegen paths (new GameUiStyleResolver() with zero args crashed on device).
//    Confirmed gaps: parameter properties (constructor(private x?: T)) and
//    inherited constructors across files (pending-constructor-args placeholder path).
//
// 2. Default param values referencing `this` (layout(x = this.x)) emit
//    `function(x = m.x)` signature defaults. The brs-engine evaluates these with m
//    bound, so runtime tests pass here, but a real Roku device does not — the body
//    already contains `if x = invalid then x = m.x` guards, so the signature default
//    should be plain `= invalid`. Codegen assertions below pin the expected output.
describe('optional/default param arity repros', async () => {

  async function transpileFiles(files: HsTestFile[]) {
    const builder = new ProgramBuilder();
    await builder.runTestFiles([...getBridgeFiles(), ...files], false);
    const out: Record<string, string> = {};
    for (const file of Object.values(builder.program.files)) {
      if (file.srcPath?.endsWith('.ts')) {
        out[file.srcPath] = file.transpiledCode || '';
      }
    }
    const diagnostics = builder.program.getDiagnostics().filter(d => d.severity === 1);
    builder.program.cleanup?.();
    return { out, diagnostics };
  }

  describe('bare optional constructor params', async () => {

    it('A: plain bare-optional constructor param, called with zero args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Resolver {
            config?: { name: string };
            constructor(config?: { name: string }) {
              this.config = config;
            }
            hasConfig(): boolean {
              return this.config !== undefined;
            }
          }
          function _main() {
            const r = new Resolver();
            ht_return([
              ht_testResult(r.hasConfig(), false, 'zero-arg new with bare optional param'),
            ]);
          }`)
      ]);
    });

    it('B: parameter-property bare-optional constructor param, called with zero args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Resolver {
            constructor(private config?: { name: string }) {
            }
            hasConfig(): boolean {
              return this.config !== undefined;
            }
          }
          function _main() {
            const r = new Resolver();
            ht_return([
              ht_testResult(r.hasConfig(), false, 'zero-arg new with bare optional parameter property'),
            ]);
          }`)
      ]);
    });

    it('B-codegen: parameter-property bare-optional gets = invalid in factory and constructor', async () => {
      const { out, diagnostics } = await transpileFiles([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Resolver {
            constructor(private config?: { name: string }) {
            }
          }
          function _main() {
            const r = new Resolver();
            ht_return([ht_testResult(r !== undefined, true)]);
          }`)
      ]);
      expect(diagnostics.length).toBe(0);
      const brs = out['source/main.ts'];
      expect(brs).toMatch(/function Resolver\(config = invalid\)/);
      expect(brs).toMatch(/instance\.constructor = function\(config = invalid\)/);
    });

    it('C: subclass with no constructor inheriting bare-optional param, called with zero args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Base {
            config?: { name: string };
            constructor(config?: { name: string }) {
              this.config = config;
            }
          }
          class Child extends Base {
            hasConfig(): boolean {
              return this.config !== undefined;
            }
          }
          function _main() {
            const r = new Child();
            ht_return([
              ht_testResult(r.hasConfig(), false, 'zero-arg new on subclass inheriting bare optional param'),
            ]);
          }`)
      ]);
    });

    it('C3: subclass imported from a separate file from base (cross-file pending args), zero args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Child } from './sub';
          function _main() {
            const r = new Child();
            ht_return([
              ht_testResult(r.hasConfig(), false, 'zero-arg new, subclass in separate file'),
            ]);
          }`),
        new HsTestFile('source/sub.ts',
          `import { Base } from './base';
          export class Child extends Base {
            hasConfig(): boolean {
              return this.config !== undefined;
            }
          }`),
        new HsTestFile('source/base.ts',
          `export class Base {
            config?: { name: string };
            constructor(config?: { name: string }) {
              this.config = config;
            }
          }`),
      ]);
    });
  });

  describe('default param values referencing this', async () => {

    // These runtime tests pass in the brs-engine (it binds m when evaluating
    // signature defaults) but the same code fails on a real Roku device.
    // They guard against behavioral regressions once the codegen is fixed.
    it('D: method default value referencing this, called with zero args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Panel {
            x = 11;
            y = 22;
            lastX = -1;
            lastY = -1;
            layout(x = this.x, y = this.y) {
              this.lastX = x;
              this.lastY = y;
            }
          }
          function _main() {
            const b = new Panel();
            b.layout();
            ht_return([
              ht_testResult(b.lastX, 11, 'x default from this.x'),
              ht_testResult(b.lastY, 22, 'y default from this.y'),
            ]);
          }`)
      ]);
    });

    it('D-codegen: this-referencing defaults must not appear in the brs signature', async () => {
      const { out, diagnostics } = await transpileFiles([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Panel {
            x = 11;
            y = 22;
            lastX = -1;
            lastY = -1;
            layout(x = this.x, y = this.y) {
              this.lastX = x;
              this.lastY = y;
            }
          }
          function _main() {
            const b = new Panel();
            b.layout();
            ht_return([ht_testResult(b.lastX, 11)]);
          }`)
      ]);
      expect(diagnostics.length).toBe(0);
      const brs = out['source/main.ts'];
      // Signature defaults referencing m fail on a real Roku device.
      // The body already has `if x = invalid then x = m.x` guards, so the
      // signature should use plain `= invalid`.
      expect(brs).not.toMatch(/function(?:\s+\w+)?\s*\(\s*x = m\.x/);
      expect(brs).toMatch(/instance\.layout = (__hso\w+)\s[\s\S]*function \1\(x = invalid, y = invalid\)/);
      // The body guards must remain — they implement the JS default semantics.
      expect(brs).toMatch(/if x = invalid then x = m\.x/);
      expect(brs).toMatch(/if y = invalid then y = m\.y/);
    });

    it('E: this-referencing defaults through an override chain calling super', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Base {
            x = 11;
            y = 22;
            lastX = -1;
            lastY = -1;
            layout(x = this.x, y = this.y) {
              this.lastX = x;
              this.lastY = y;
            }
          }
          class Child extends Base {
            layoutCalls = 0;
            layout(x = this.x, y = this.y) {
              this.layoutCalls++;
              super.layout(x, y);
            }
          }
          function _main() {
            const b = new Child();
            b.layout();
            ht_return([
              ht_testResult(b.lastX, 11, 'x default through override chain'),
              ht_testResult(b.lastY, 22, 'y default through override chain'),
              ht_testResult(b.layoutCalls, 1, 'override invoked once'),
            ]);
          }`)
      ]);
    });

    it('F: override calling super.layout() with NO args (argless super call)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          class Base {
            x = 11;
            y = 22;
            lastX = -1;
            lastY = -1;
            layout(x = this.x, y = this.y) {
              this.lastX = x;
              this.lastY = y;
            }
          }
          class Child extends Base {
            layout(x = this.x, y = this.y) {
              super.layout();
            }
          }
          function _main() {
            const b = new Child();
            b.layout();
            ht_return([
              ht_testResult(b.lastX, 11, 'x default via argless super call'),
              ht_testResult(b.lastY, 22, 'y default via argless super call'),
            ]);
          }`)
      ]);
    });
  });
});
