import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { getBridgeFiles, transpileAndExpectWarnings } from '../../test-utils/test-utils.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';

/**
 * Tests for the diagnostic: "Native function (e.g. CreateObject) invoked through
 * closure or variadic path". Native Roku functions expect direct argument passing;
 * closure/variadic invocation passes args as array, which breaks them.
 */
describe('Native function closure/variadic invocation diagnostics', async () => {
  it('emits warning when CreateObject is invoked through closure (assigned to variable)', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function CreateObject<T>(t: string, type?: string, arg1?: any, arg2?: any): T;

function _main() {
  // CreateObject assigned to variable - invoked through closure .call(invalid, [args])
  const create = CreateObject;
  const node = create('roSGNode', 'Node');
  ht_return([ht_testResult(node !== undefined, true)]);
}
`
        ),
      ],
      /NativeFunctionClosureOrVariadicInvocation/
    );
  });

  it('emits warning when CreateObject is invoked with spread inside variadic wrapper', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function CreateObject<T>(t: string, type?: string, arg1?: any, arg2?: any): T;

function wrapCreateObject(...args: any[]) {
  // Type assertion needed for TS; demonstrates variadic spread into native function
  return (CreateObject as (...a: any[]) => any)(...args);
}

function _main() {
  // CreateObject called with spread - variadic bundling may pass args incorrectly
  const node = wrapCreateObject('roSGNode', 'Node');
  ht_return([ht_testResult(node !== undefined, true)]);
}
`
        ),
      ],
      /NativeFunctionClosureOrVariadicInvocation/
    );
  });

  it('does NOT emit warning when array.push is invoked with spread (has special hs_array_push handling)', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const arr: any[] = [];
  const items = [1, 2, 3];
  arr.push(...items);
  ht_return([ht_testResult(arr.length, 3)]);
}
`
      ),
      ...getBridgeFiles(),
    ];
    await builder.runTestFiles(files, false, {});

    const diagnostics = builder.program.getDiagnostics();
    const hs1115 = diagnostics.filter(
      (d) => d.code === HsDiagnosticCode.NativeFunctionClosureOrVariadicInvocation
    );
    expect(
      hs1115,
      `Expected no HS-1115 for arr.push(...items); got: ${hs1115.map((d) => d.message).join('; ')}`
    ).toHaveLength(0);
  });

  it('does NOT emit HS-1115 when push spread uses TSNonNullExpression callee (arr!.push)', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const arr: number[] = [1];
  const more = [2, 3];
  arr!.push(...more);
  ht_return([ht_testResult(arr.length, 3)]);
}
`
      ),
      ...getBridgeFiles(),
    ];
    await builder.runTestFiles(files, false, {});

    const diagnostics = builder.program.getDiagnostics();
    const hs1115 = diagnostics.filter(
      (d) => d.code === HsDiagnosticCode.NativeFunctionClosureOrVariadicInvocation
    );
    expect(
      hs1115,
      `Expected no HS-1115 for arr!.push(...more); got: ${hs1115.map((d) => d.message).join('; ')}`
    ).toHaveLength(0);
  });

  it('does NOT emit warning when array.unshift is invoked with spread (has special hs_array_unshift handling)', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const arr: any[] = [3];
  const items = [1, 2];
  arr.unshift(...items);
  ht_return([ht_testResult(arr.length, 3)]);
}
`
      ),
      ...getBridgeFiles(),
    ];
    await builder.runTestFiles(files, false, {});

    const diagnostics = builder.program.getDiagnostics();
    const hs1115 = diagnostics.filter(
      (d) => d.code === HsDiagnosticCode.NativeFunctionClosureOrVariadicInvocation
    );
    expect(
      hs1115,
      `Expected no HS-1115 for arr.unshift(...items); got: ${hs1115.map((d) => d.message).join('; ')}`
    ).toHaveLength(0);
  });
});
