import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Tests for Boolean(value) - the global function that converts values to boolean.
 * Transpiles to hs_truthy(value) for JS-compatible truthiness semantics.
 */
describe('Boolean() call expression', () => {
  describe('primitives', () => {
    it('Boolean(true) returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(true), true)
            ]);
          }
        `)
      ]);
    });

    it('Boolean(false) returns false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(false), false)
            ]);
          }
        `)
      ]);
    });

    it('Boolean(0) returns false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(0), false)
            ]);
          }
        `)
      ]);
    });

    it('Boolean(1) returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(1), true)
            ]);
          }
        `)
      ]);
    });

    it('Boolean(-1) returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(-1), true)
            ]);
          }
        `)
      ]);
    });

    it('Boolean("") returns false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(""), false)
            ]);
          }
        `)
      ]);
    });

    it('Boolean("hello") returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean("hello"), true)
            ]);
          }
        `)
      ]);
    });

    it('Boolean("NaN") returns false (hs_truthy treats NaN string as falsy)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean("NaN"), false)
            ]);
          }
        `)
      ]);
    });
  });

  describe('undefined/invalid', () => {
    it('Boolean(undefined) returns false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(undefined), false)
            ]);
          }
        `)
      ]);
    });

    it('Boolean() with no args returns false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean(), false)
            ]);
          }
        `)
      ]);
    });
  });

  describe('objects and arrays (truthy in JS)', () => {
    it('Boolean({}) returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean({}), true)
            ]);
          }
        `)
      ]);
    });

    it('Boolean([]) returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean([]), true)
            ]);
          }
        `)
      ]);
    });

    it('Boolean([1, 2, 3]) returns true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Boolean([1, 2, 3]), true)
            ]);
          }
        `)
      ]);
    });
  });

  describe('transpilation output', () => {
    it('transpiles Boolean(value) to hs_truthy(value)', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = Boolean("yes");
            ht_return([ht_testResult(x, true)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
      expect(mainSource).toMatch(/hs_truthy\s*\(/);
      expect(mainSource).not.toMatch(/hs_Boolean\s*\(/);
    });

    it('transpiles Boolean() with no args to hs_truthy(invalid)', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = Boolean();
            ht_return([ht_testResult(x, false)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
      expect(mainSource).toMatch(/hs_truthy\s*\(\s*invalid\s*\)/);
    });
  });

  describe('in expressions', () => {
    it('Boolean(x) in conditional', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x: any = "yes";
            const b = Boolean(x) ? "truthy" : "falsy";
            ht_return([
              ht_testResult(b, "truthy")
            ]);
          }
        `)
      ]);
    });

    it('Boolean in map/filter context', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [0, 1, "", "a", undefined, {}, []];
            const result = arr.map(Boolean);
            ht_return([
              ht_testResult(result[0], false),
              ht_testResult(result[1], true),
              ht_testResult(result[2], false),
              ht_testResult(result[3], true),
              ht_testResult(result[4], false),
              ht_testResult(result[5], true),
              ht_testResult(result[6], true)
            ]);
          }
        `)
      ]);
    });
  });
});
