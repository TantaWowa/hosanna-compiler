/**
 * Roku SceneGraph CallFunc: variadic TS typing (`...args`) used to bundle rest args
 * into a single `[...]` in BrightScript; we unbundle to comma-separated args when safe.
 */
import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';
import { HsDiagnosticCode } from '../../DiagnosticMessages';

async function transpileAndGetMainBrs(source: string): Promise<string> {
  const builder = new ProgramBuilder();
  const testFiles = [...getBridgeFiles(), new HsTestFile('source/main.ts', source)];
  await builder.runTestFiles(testFiles, false);
  const errors = builder.program.getDiagnostics().filter((d) => d.severity === 1);
  expect(errors.length).toBe(0);
  const mainHsFile = Object.values(builder.program.files).find(
    (f) => f.srcPath?.endsWith('main.ts') || f.srcPath?.includes('main.ts')
  );
  expect(mainHsFile, 'main.ts HsFile should exist').toBeDefined();
  return mainHsFile!.transpiledCode || '';
}

describe('Roku SG CallFunc variadic unbundle', () => {
  it('emits CallFunc with two args without wrapping the second in an array', async () => {
    const brs = await transpileAndGetMainBrs(`
      // hs:no-module
      interface ISGNode {
        CallFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        const key = "cfg";
        native.CallFunc("setup", key);
        ht_return([ht_testResult(true, true)]);
      }
    `);
    expect(brs).not.toMatch(/CallFunc\(\s*"setup"\s*,\s*\[/);
    expect(brs).toMatch(/CallFunc\(\s*"setup"\s*,\s*key\s*\)/);
  });

  it('emits multiple rest args as comma-separated CallFunc arguments', async () => {
    const brs = await transpileAndGetMainBrs(`
      // hs:no-module
      interface ISGNode {
        CallFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        const a = 1;
        const b = 2;
        const c = 3;
        native.CallFunc("x", a, b, c);
        ht_return([ht_testResult(true, true)]);
      }
    `);
    expect(brs).not.toMatch(/CallFunc\(\s*"x"\s*,\s*\[/);
    expect(brs).toMatch(/CallFunc\(\s*"x"\s*,\s*a\s*,\s*b\s*,\s*c\s*\)/);
  });

  it('applies the same unbundle for callFunc identifier spelling', async () => {
    const brs = await transpileAndGetMainBrs(`
      // hs:no-module
      interface ISGNode {
        callFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        const key = "k";
        native.callFunc("setup", key);
        ht_return([ht_testResult(true, true)]);
      }
    `);
    expect(brs).not.toMatch(/callFunc\(\s*"setup"\s*,\s*\[/);
    expect(brs).toMatch(/callFunc\(\s*"setup"\s*,\s*key\s*\)/);
  });

  it('keeps variadic bundling when rest uses spread (regression)', async () => {
    const brs = await transpileAndGetMainBrs(`
      // hs:no-module
      interface ISGNode {
        CallFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        const arr = [1, 2, 3];
        native.CallFunc("f", ...arr);
        ht_return([ht_testResult(true, true)]);
      }
    `);
    expect(brs).toMatch(/hs_spread_array/);
    expect(brs).toMatch(/CallFunc\(\s*"f"\s*,\s*hs_spread_array/);
  });

  it('allows CallFunc with exactly 6 total arguments', async () => {
    const brs = await transpileAndGetMainBrs(`
      // hs:no-module
      interface ISGNode {
        CallFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        native.CallFunc("fn", 1, 2, 3, 4, 5);
        ht_return([ht_testResult(true, true)]);
      }
    `);
    expect(brs).toMatch(/CallFunc\(\s*"fn"\s*,\s*1\s*,\s*2\s*,\s*3\s*,\s*4\s*,\s*5\s*\)/);
  });

  it('emits HS-1120 when CallFunc has more than 6 total arguments', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
      interface ISGNode {
        CallFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        native.CallFunc("fn", 1, 2, 3, 4, 5, 6);
        ht_return([ht_testResult(true, true)]);
      }
`
        ),
      ],
      undefined,
      false,
      /RokuCallFuncTooManyArguments|HS-1120/
    );
  });

  it('HS-1120 uses RokuCallFuncTooManyArguments code', async () => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles(
      [
        ...getBridgeFiles(),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
      interface ISGNode {
        CallFunc(funcName: string, ...args: unknown[]): unknown;
      }
      function _main() {
        const native: ISGNode = {} as any;
        native.CallFunc("fn", 1, 2, 3, 4, 5, 6);
        ht_return([ht_testResult(true, true)]);
      }
`
        ),
      ],
      false
    );
    const codes = builder.program.getDiagnostics().map((d) => d.code);
    expect(codes).toContain(HsDiagnosticCode.RokuCallFuncTooManyArguments);
  });
});
