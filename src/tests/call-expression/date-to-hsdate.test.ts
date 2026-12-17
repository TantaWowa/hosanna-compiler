import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndExpectBrsErrors, transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Tests for automatic Date to HsDate remapping.
 *
 * When TypeScript uses Date (instantiation or static methods), it should be
 * automatically converted to use HsDate via reflection. Supported methods
 * emit a warning, unsupported methods emit an error.
 */
describe('Date to HsDate remapping', () => {

  describe('new Date() instantiation', () => {

    it('converts new Date() to hs_getClassByName("HsDate")()', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const d = new Date();
           }`)
      ], /DateConvertedToHsDate.*new Date\(\)/);
    });

    it('converts new Date(timestamp) with argument', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const d = new Date(1234567890);
           }`)
      ], /DateConvertedToHsDate.*new Date\(\)/);
    });

    it('converts new Date(string) with string argument', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const d = new Date('2024-01-01');
           }`)
      ], /DateConvertedToHsDate.*new Date\(\)/);
    });
  });

  describe('supported static methods (warning + conversion)', () => {

    it('converts Date.now() to HsDate.now()', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const t = Date.now();
           }`)
      ], /DateConvertedToHsDate.*Date\.now\(\)/);
    });

    it('converts Date.parse() to HsDate.parse()', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const t = Date.parse('2024-01-01T00:00:00Z');
           }`)
      ], /DateConvertedToHsDate.*Date\.parse\(\)/);
    });

    it('converts Date.UTC() to HsDate.UTC()', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const t = Date.UTC(2024, 0, 1, 12, 0, 0);
           }`)
      ], /DateConvertedToHsDate.*Date\.UTC\(\)/);
    });

    it('converts (Date).now() with parenthesized expression', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const t = (Date).now();
           }`)
      ], /DateConvertedToHsDate.*Date\.now\(\)/);
    });

    it('converts (Date as any).now() with type assertion', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const t = (Date as any).now();
           }`)
      ], /DateConvertedToHsDate.*Date\.now\(\)/);
    });

    // Note: The HsDate-specific methods (fromISOString, fromTimestamp, sharedDate, SetLocale, GetLocale)
    // are tested via runtime tests since TypeScript doesn't know about them on the native Date type.
    // The transpiler handles them correctly at the AST level.
  });

  describe('unsupported static methods (error)', () => {

    it('emits error for unsupported static method call with string literal computed property', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const result = Date['toISOString']();
           }`)
      ], /DateFunctionNotSupported.*toISOString/);
    });

    it('emits error for unsupported static property access with string literal computed property', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const prop = Date['unsupportedProperty'];
           }`)
      ], /DateStaticFunctionNotSupported.*unsupportedProperty/);
    });

    it('emits error for unsupported static method call with arguments using string literal', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const result = Date['someUnsupportedMethod']('arg1', 123);
           }`)
      ], /DateFunctionNotSupported.*someUnsupportedMethod/);
    });
  });

  describe('ObjectFunctionNotSupported (HS-1050) - Date/HsDate instance methods', () => {
    it('does NOT emit ObjectFunctionNotSupported for new Date().toLocaleString() (Date→HsDate)', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const s = new Date(2020, 0, 2).toLocaleString();
             ht_return([ht_testResult(typeof s, 'string')]);
           }`),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const objectFuncDiag = diagnostics.find(d => d.message?.includes('ObjectFunctionNotSupported') && d.message?.includes('toLocaleString'));
      expect(objectFuncDiag).toBeUndefined();
    });

    it('does NOT emit ObjectFunctionNotSupported when class defines toLocaleString()', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('source/main.ts',
          `// hs:no-module
           class MyDate {
             toLocaleString(): string { return '2020-01-02'; }
           }
           function _main() {
             const d = new MyDate();
             const s = d.toLocaleString();
             ht_return([ht_testResult(s, '2020-01-02')]);
           }`),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const objectFuncDiag = diagnostics.find(d => d.message?.includes('ObjectFunctionNotSupported') && d.message?.includes('toLocaleString'));
      expect(objectFuncDiag).toBeUndefined();
    });

    it('DOES emit ObjectFunctionNotSupported for plain object toLocaleString()', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const obj: Record<string, unknown> = {};
             const s = (obj as any).toLocaleString();
             ht_return([ht_testResult(s, '')]);
           }`)
      ], /ObjectFunctionNotSupported.*toLocaleString/);
    });
  });

  describe('runtime execution with mock HsDate', () => {

    it('new Date() executes correctly with HsDate class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           export class HsDate {
             value: number;
             constructor(arg?: number) {
               this.value = arg ?? 12345;
             }
           }

           function _main() {
             const d = new Date(42);
             ht_return([
               ht_testResult((d as any).value, 42, 'HsDate constructor received argument'),
             ]);
           }`),
      ], undefined, true, /DateConvertedToHsDate/);
    });

    it('Date.now() executes correctly with HsDate.now()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           export class HsDate {
             static now(): number {
               return 999;
             }
           }

           function _main() {
             const t = Date.now();
             ht_return([
               ht_testResult(t, 999, 'HsDate.now() returned expected value'),
             ]);
           }`),
      ], undefined, true, /DateConvertedToHsDate/);
    });

    it('Date.parse() executes correctly with HsDate.parse()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           export class HsDate {
             static parse(s: string): number {
               return 1000;
             }
           }

           function _main() {
             const t = Date.parse('2024-01-01');
             ht_return([
               ht_testResult(t, 1000, 'HsDate.parse() returned expected value'),
             ]);
           }`),
      ], undefined, true, /DateConvertedToHsDate/);
    });

    it('Date.UTC() executes correctly with HsDate.UTC()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           export class HsDate {
             static UTC(year: number, month: number): number {
               return year + month;
             }
           }

           function _main() {
             const t = Date.UTC(2024, 5);
             ht_return([
               ht_testResult(t, 2029, 'HsDate.UTC() returned expected value'),
             ]);
           }`),
      ], undefined, true, /DateConvertedToHsDate/);
    });
  });
});
