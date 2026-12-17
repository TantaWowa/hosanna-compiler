import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { transpileAndExpectWarnings, transpileAndRunBrs, getBridgeFiles } from '../../test-utils/test-utils.js';

const apiFile = new HsTestFile('source/sg-api.ts', `
  export type roLongInteger = number & { __brand: 'roLongInteger' };
`);

const HS_1075_REGEX = /NumericLiteralExceedsMaxRokuSafeInt|HS-1075/;

describe('NumericLiteralExceedsMaxRokuSafeInt (HS-1075)', () => {
  describe('roLongInteger literals (should NOT warn for small values)', () => {
    it('does NOT emit HS-1075 for 0 as roLongInteger', async () => {
      const builder = new ProgramBuilder();
      const files = [
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const x: roLongInteger = 0 as roLongInteger;
            ht_return([ht_testResult(x, 0)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter(d => HS_1075_REGEX.test(d.message ?? ''));
      expect(hs1075.length).toBe(0);
    });

    it('does NOT emit HS-1075 for roLongInteger param default value 0', async () => {
      const builder = new ProgramBuilder();
      const files = [
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function getTime(
            value: string | undefined,
            defaultValue: roLongInteger = 0 as roLongInteger
          ): roLongInteger {
            return defaultValue;
          }
          function _main() {
            const result = getTime(undefined);
            ht_return([ht_testResult(result, 0)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter(d => HS_1075_REGEX.test(d.message ?? ''));
      expect(hs1075.length).toBe(0);
    });

    it('does NOT emit HS-1075 for 1 as roLongInteger', async () => {
      const builder = new ProgramBuilder();
      const files = [
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const x: roLongInteger = 1 as roLongInteger;
            ht_return([ht_testResult(x, 1)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter(d => HS_1075_REGEX.test(d.message ?? ''));
      expect(hs1075.length).toBe(0);
    });

    it('does NOT emit HS-1075 for 4294967296 as roLongInteger (simple cast)', async () => {
      const builder = new ProgramBuilder();
      const files = [
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const x = 4294967296 as roLongInteger;
            ht_return([ht_testResult(x, x)]); // use x not literal to avoid second occurrence
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter(d => HS_1075_REGEX.test(d.message ?? ''));
      expect(hs1075.length).toBe(0);
    });

    it('does NOT emit HS-1075 for 4294967296 as roLongInteger (ARGB color arithmetic)', async () => {
      const builder = new ProgramBuilder();
      const files = [
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const colorValue = -1;
            const aabbggrr = (colorValue < 0 ? colorValue + (4294967296 as roLongInteger) : colorValue) as roLongInteger;
            ht_return([ht_testResult(aabbggrr, aabbggrr)]); // use var not 4294967295 literal
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter(d => HS_1075_REGEX.test(d.message ?? ''));
      expect(hs1075.length).toBe(0);
    });

    it('does NOT emit HS-1075 for 0xffffffff as roLongInteger (max unsigned 32-bit)', async () => {
      const builder = new ProgramBuilder();
      const files = [
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const maxU32 = 0xffffffff as roLongInteger;
            const aabbggrr: roLongInteger = 0xffffff as roLongInteger;
            const isAABBGGRR = aabbggrr > 0xffffff && aabbggrr <= maxU32;
            ht_return([ht_testResult(isAABBGGRR, false)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});

      const diagnostics = builder.program.getDiagnostics();
      const hs1075 = diagnostics.filter(d => HS_1075_REGEX.test(d.message ?? ''));
      expect(hs1075.length).toBe(0);
    });
  });

  describe('literals exceeding MAX_ROKU_SAFE_INT (should warn)', () => {
    it('emits HS-1075 for literal 2147483648', async () => {
      await transpileAndExpectWarnings(
        [
          new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              const x = 2147483648;
              ht_return([ht_testResult(x, 2147483648)]);
            }
          `)
        ],
        HS_1075_REGEX
      );
    });

    it('emits HS-1075 for literal 3000000000', async () => {
      await transpileAndExpectWarnings(
        [
          new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              const x = 3000000000;
              ht_return([ht_testResult(x, 3000000000)]);
            }
          `)
        ],
        HS_1075_REGEX
      );
    });
  });

  describe('runtime behavior', () => {
    it('roLongInteger 0 still transpiles and runs correctly', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const x: roLongInteger = 0 as roLongInteger;
            ht_return([ht_testResult(x, 0)]);
          }
        `)
      ]);
    });

    it('4294967296 as roLongInteger (ARGB) transpiles and runs correctly', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const colorValue = -1;
            const aabbggrr = (colorValue < 0 ? colorValue + (4294967296 as roLongInteger) : colorValue) as roLongInteger;
            ht_return([ht_testResult(aabbggrr, 4294967295)]);
          }
        `)
      ]);
    });
  });
});
