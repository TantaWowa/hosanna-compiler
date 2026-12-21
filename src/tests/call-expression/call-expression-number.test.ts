import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Number Static Method Call Expressions', () => {
  describe('isFinite', () => {
    it('returns true for integer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isFinite(42), true)
            ]);
          }
        `)
      ]);
    });

    it('returns true for float', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isFinite(3.14), true)
            ]);
          }
        `)
      ]);
    });

    it('returns false for undefined', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isFinite(undefined), false)
            ]);
          }
        `)
      ]);
    });

    it('returns false for string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isFinite("123"), false)
            ]);
          }
        `)
      ]);
    });

    it('returns false for boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isFinite(true), false)
            ]);
          }
        `)
      ]);
    });
  });

  describe('isInteger', () => {
    it('returns true for positive integer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(42), true)
            ]);
          }
        `)
      ]);
    });
    it('returns true for long integer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(42), true)
            ]);
          }
        `)
      ]);
    });

    it('returns true for zero', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(0), true)
            ]);
          }
        `)
      ]);
    });

    it('returns true for negative integer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(-123), true)
            ]);
          }
        `)
      ]);
    });

    it('returns false for float', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(3.14), false)
            ]);
          }
        `)
      ]);
    });

    it('returns false for undefined', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(undefined), false)
            ]);
          }
        `)
      ]);
    });

    it('returns false for string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger("123"), false)
            ]);
          }
        `)
      ]);
    });
  });

  describe('isNaN', () => {
    it('returns false for valid numbers', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isNaN(3.14), false),
              ht_testResult(Number.isNaN(123), false),
              ht_testResult(Number.isNaN(0), false),
              ht_testResult(Number.isNaN(-42), false)
            ]);
          }
        `)
      ]);
    });

    it('returns true when value is NaN (Number on non-numeric string)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            // hs:disable-next-line HS-1105
            const nanVal = Number("not-a-number");
            ht_return([
              ht_testResult(Number.isNaN(nanVal), true),
              // hs:disable-next-line HS-1105
              ht_testResult(Number.isNaN(Number("hello")), true),
              // hs:disable-next-line HS-1105
              ht_testResult(Number.isNaN(Number("")), false)
            ]);
          }
        `)
      ]);
    });

    it('returns false for non-NaN types without coercion', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isNaN("hello"), false),
              ht_testResult(Number.isNaN("3.14"), false),
              ht_testResult(Number.isNaN(undefined), false),
              ht_testResult(Number.isNaN(null as any), false),
              ht_testResult(Number.isNaN(true as any), false),
              ht_testResult(Number.isNaN(false as any), false)
            ]);
          }
        `)
      ]);
    });
  });

  describe('parseFloat', () => {
    it('parses string to float', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseFloat("123.45") ?? 0, 123.45)
            ]);
          }
        `)
      ]);
    });

    it('parses integer string to float', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseFloat("42") ?? 0, 42)
            ]);
          }
        `)
      ]);
    });

    it('parses negative float string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseFloat("-3.14") ?? 0, -3.14)
            ]);
          }
        `)
      ]);
    });

    it('parses partial number string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseFloat("123abc") ?? 0, 123)
            ]);
          }
        `)
      ]);
    });

    it('returns undefined for invalid string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              // hs:disable-next-line HS-1105
              ht_testResult(Number.parseFloat("abc"), undefined)
            ]);
          }
        `)
      ]);
    });
  });

  describe('parseInt', () => {
    it('parses string to integer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseInt("123") ?? 0, 123)
            ]);
          }
        `)
      ]);
    });

    it('parses float string to integer', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseInt("42.99") ?? 0, 42)
            ]);
          }
        `)
      ]);
    });

    it('parses negative integer string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseInt("-56") ?? 0, -56)
            ]);
          }
        `)
      ]);
    });

    it('parses partial number string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseInt("123abc") ?? 0, 123)
            ]);
          }
        `)
      ]);
    });

    it('returns undefined for invalid string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              // hs:disable-next-line HS-1105
              ht_testResult(Number.parseInt("abc"), undefined)
            ]);
          }
        `)
      ]);
    });

    it('parses hexadecimal string with radix', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.parseInt("1f", 16) ?? 0, 31)
            ]);
          }
        `)
      ]);
    });
  });

  describe('Number class', () => {
    it('Can create a Number instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const num = new Number(42);
            ht_return([
              ht_testResult(num.valueOf(), 42)
            ]);
          }
        `)
      ]);
    });
  });

  describe('NumberMethodOnNonNumberType diagnostic', () => {
    it('emits warning when toFixed is called on string (via any cast)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const s: string = '3.14';
            const result = (s as any).toFixed(2);
            ht_return([ht_testResult(result, '3.14')]);
          }
        `)
      ], /NumberMethodOnNonNumberType.*toFixed/);
    });

    it('emits warning when toFixed is called on any', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x: any = 3.14;
            const result = x.toFixed(2);
            ht_return([ht_testResult(result, '3.14')]);
          }
        `)
      ], /NumberMethodOnNonNumberType.*toFixed/);
    });

    it('code still runs with hs_number_toFixed (suppress warning to verify runtime)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const s: string = '3.14';
            // hs:disable-next-line NumberMethodOnNonNumberType, HS-1163
            const result = (s as any).toFixed(2);
            ht_return([ht_testResult(result, '3.14')]);
          }
        `)
      ]);
    });
  });
});