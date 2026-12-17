import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('HS-1074: Optional chaining in binary comparisons', () => {

  it('does NOT emit HS-1074 for optional chaining on string fields (both sides)', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IIdentifiable { id: string; }
        function isSameRowItem(content?: IIdentifiable, otherContent?: IIdentifiable) {
          return content?.id === otherContent?.id;
        }
        function _main() {
          const a: IIdentifiable = { id: 'x' };
          const b: IIdentifiable = { id: 'x' };
          ht_return([ht_testResult(isSameRowItem(a, b), true)]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1074 = diagnostics.find(d => d.message?.includes('UnhandledBinaryExpression'));
    expect(hs1074).toBeUndefined();
  });

  it('does NOT emit HS-1074 for optional chaining on one side vs string variable', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IContent { id: string; }
        function _main() {
          const selectedTabId: string = 'tab1';
          const row: { content?: IContent } = { content: { id: 'tab1' } };
          const result = row.content?.id === selectedTabId;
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

  it('does NOT emit HS-1074 for optional chaining !== comparison', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IView { _hid: string; }
        function _main() {
          const source: IView | undefined = { _hid: 'a' };
          const target: IView | undefined = { _hid: 'b' };
          const result = source?._hid !== target?._hid;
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

  it('runtime: optional chaining comparison works correctly', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IIdentifiable { id: string; }
        function _main() {
          const a: IIdentifiable | undefined = { id: 'same' };
          const b: IIdentifiable | undefined = { id: 'same' };
          const c: IIdentifiable | undefined = { id: 'diff' };
          const d: IIdentifiable | undefined = undefined;
          ht_return([
            ht_testResult(a?.id === b?.id, true),
            ht_testResult(a?.id === c?.id, false),
            ht_testResult(a?.id !== c?.id, true),
          ]);
        }
      `)
    ]);
  });
});
