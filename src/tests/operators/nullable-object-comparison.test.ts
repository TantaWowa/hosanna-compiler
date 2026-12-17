import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Nullable object comparison with as-cast should not emit HS-1074', () => {

  it('does NOT emit HS-1074 for !== between nullable objects with as-cast to interface', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IIdentifiable { id: string; }
        interface ISelectCtx { fragmentRoot?: IIdentifiable; }
        function _main() {
          const foundView: IIdentifiable | undefined = { id: 'a' };
          const selectCtx: ISelectCtx = { fragmentRoot: { id: 'b' } };
          const result = (foundView as IIdentifiable) !== (selectCtx.fragmentRoot as IIdentifiable);
          ht_return([ht_testResult(result, true)]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1074 = diagnostics.find(d => d.message?.includes('UnhandledBinaryExpression'));
    expect(hs1074).toBeUndefined();
  });

  it('does NOT emit HS-1074 for === between nullable objects with as-cast', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IIdentifiable { id: string; }
        function _main() {
          const a: IIdentifiable | undefined = { id: 'same' };
          const b: IIdentifiable | undefined = { id: 'same' };
          const result = (a as IIdentifiable) === (b as IIdentifiable);
          ht_return([ht_testResult(result, true)]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1074 = diagnostics.find(d => d.message?.includes('UnhandledBinaryExpression'));
    expect(hs1074).toBeUndefined();
  });

  it('does NOT emit HS-1074 for !== between nullable objects without as-cast', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IIdentifiable { id: string; }
        function _main() {
          const a: IIdentifiable | undefined = { id: 'x' };
          const b: IIdentifiable | undefined = { id: 'y' };
          const result = a !== b;
          ht_return([ht_testResult(result, true)]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1074 = diagnostics.find(d => d.message?.includes('UnhandledBinaryExpression'));
    expect(hs1074).toBeUndefined();
  });

  it('runtime: nullable object comparison with as-cast works correctly', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IIdentifiable { id: string; }
        interface ISelectCtx { fragmentRoot?: IIdentifiable; }
        function _main() {
          const viewA: IIdentifiable | undefined = { id: 'a' };
          const viewB: IIdentifiable | undefined = { id: 'b' };
          const viewC: IIdentifiable | undefined = { id: 'a' };
          const selectCtx: ISelectCtx = { fragmentRoot: { id: 'b' } };
          ht_return([
            ht_testResult((viewA as IIdentifiable) !== (selectCtx.fragmentRoot as IIdentifiable), true),
            ht_testResult((viewA as IIdentifiable) !== (viewC as IIdentifiable), false),
            ht_testResult((viewA as IIdentifiable) === (viewC as IIdentifiable), true),
            ht_testResult((viewA as IIdentifiable) !== (viewB as IIdentifiable), true),
          ]);
        }
      `)
    ]);
  });
});
