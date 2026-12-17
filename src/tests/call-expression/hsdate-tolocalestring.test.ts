import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles } from '../../test-utils/test-utils';

describe('HsDate.toLocaleString - should NOT emit ObjectFunctionNotSupported', () => {

  it('does NOT emit HS-1050 for new HsDate().toLocaleString()', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        export class HsDate {
          value: number;
          constructor(year?: number, month?: number, day?: number) {
            this.value = year ?? 0;
          }
          toLocaleString(): string {
            return "formatted";
          }
        }
        function _main() {
          const result = new HsDate(2020, 0, 2).toLocaleString();
          ht_return([ht_testResult(result, "formatted")]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1050 = diagnostics.find(d =>
      d.message?.includes('ObjectFunctionNotSupported') ||
      d.message?.includes('NumberMethodOnNonNumberType') ||
      (d.message?.includes('toLocaleString') && d.message?.includes('not supported'))
    );
    expect(hs1050).toBeUndefined();
  });

  it('does NOT emit HS-1050 for variable.toLocaleString() when variable is HsDate', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        export class HsDate {
          value: number;
          constructor(year?: number, month?: number, day?: number) {
            this.value = year ?? 0;
          }
          toLocaleString(): string {
            return "formatted";
          }
        }
        function _main() {
          const d = new HsDate(2020, 0, 2);
          const result = d.toLocaleString();
          ht_return([ht_testResult(result, "formatted")]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1050 = diagnostics.find(d =>
      d.message?.includes('ObjectFunctionNotSupported') ||
      d.message?.includes('toLocaleString')
    );
    expect(hs1050).toBeUndefined();
  });

  it('STILL emits HS-1050 for Object.freeze on plain object', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const obj: Record<string, any> = {};
          const result = obj.freeze();
          ht_return([ht_testResult(result, "")]);
        }
      `),
      ...getBridgeFiles()
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1050 = diagnostics.find(d =>
      d.message?.includes('ObjectFunctionNotSupported')
    );
    expect(hs1050).toBeDefined();
  });

});
