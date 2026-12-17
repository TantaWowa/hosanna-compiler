import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

/**
 * Test diagnostics for unsupported regex flags
 * Verifies that warnings are emitted for unsupported flags (u and y)
 */
describe('RegExp unsupported flags diagnostics', async () => {

  describe('RegExp literal with unsupported flags', () => {

    it('emits warning for unicode flag (u) in regex literal', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/u;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*u/);
    });

    it('emits warning for sticky flag (y) in regex literal', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/y;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*y/);
    });

    it('emits warnings for both unsupported flags in regex literal', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/uy;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], [/UnsupportedRegexFlag.*u/, /UnsupportedRegexFlag.*y/]);
    });

    it('emits warning for unicode flag with other flags', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/giu;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*u/);
    });

    it('emits warning for sticky flag with other flags', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gimy;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*y/);
    });
  });

  describe('RegExp constructor with unsupported flags', () => {

    it('emits warning for unicode flag (u) in RegExp constructor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'u');
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*u/);
    });

    it('emits warning for sticky flag (y) in RegExp constructor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'y');
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*y/);
    });

    it('emits warnings for both unsupported flags in RegExp constructor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'uy');
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], [/UnsupportedRegexFlag.*u/, /UnsupportedRegexFlag.*y/]);
    });

    it('emits warning for unicode flag with other flags in RegExp constructor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'giu');
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*u/);
    });

    it('emits warning for sticky flag with other flags in RegExp constructor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'gimy');
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], /UnsupportedRegexFlag.*y/);
    });
  });

  describe('No warnings for supported flags', () => {

    it('does not emit warning for supported flags only', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/gims;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], []);
    });

    it('does not emit warning for RegExp constructor with supported flags only', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('test', 'gims');
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], []);
    });

    it('does not emit warning for regex without flags', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /test/;
            ht_return([ht_testResult(regex.source, 'test')]);
          }
        `)
      ], []);
    });
  });
});

