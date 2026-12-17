import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Runtime coverage for the optimized type-check helpers in hs_bridge_core.brs
 * (instr-list / int-code-map rewrite — commit 605616d).
 *
 * These helpers are TYPE-based, not value-based: e.g. hs_isInteger tests whether
 * a value is *stored* as an integer type, which diverges from JS Number.isInteger
 * (value-based). The assertions below encode the Roku bridge semantics, and were
 * cross-checked against a real Roku Ultra (fw 15.2.4) via
 * native-spikes/type-check-bench.
 *
 * Each probe value is built two ways to exercise both boxing flavors:
 *   - intrinsic literals (e.g. `5`, `1.5#`, a roLongInteger cast)
 *   - parseJson() results (autoboxed)
 * The third on-device flavor — roSGNode field reads (int fields box as roInt) —
 * is validated by native-spikes/type-check-bench; the JS brs interpreter used
 * here does not implement roSGNode, so node-field probes are covered on device only.
 *
 * The internal is* helpers are not emitted from user TS, so they are `declare`d
 * and called directly (a declared native fn passes through the transpiler verbatim).
 */

// roLongInteger brand type so `X as roLongInteger` reliably emits a Long value.
const apiFile = new HsTestFile('source/sg-api.ts', `
  export type roLongInteger = number & { __brand: 'roLongInteger' };
`);

// Ambient declarations for the internal helpers (top-level, type-only — no runtime).
const DECLARES = `
  declare function hs_isNumber(v: any): boolean;
  declare function hs_isInteger(v: any): boolean;
  declare function hs_isLong(v: any): boolean;
  declare function hs_isDouble(v: any): boolean;
  declare function hs_isBoolean(v: any): boolean;
  declare function hs_isFloat(v: any): boolean;
  declare function hs_truthy(v: any): boolean;
  declare function hs_Number(v: any): any;
  declare function hs_numberToString(v: any): string;
`;

// Runtime probe setup — goes INSIDE _main. Builds boxed probe values via raw BRS
// so we get real Roku type() flavors (parseJson autobox + roSGNode field boxing).
const PROBES = `
  let jsonInt: any, jsonFloat: any, jsonZero: any;
  let trueDouble: any;
  hs_native_roku(\`
    bx_j = parseJson("{""i"": 7, ""f"": 2.5, ""z"": 0.0}")
    jsonInt = bx_j.i
    jsonFloat = bx_j.f
    jsonZero = bx_j.z
    trueDouble = 1.5#
  \`);
  const long = 6000000000 as roLongInteger; // > MAX_ROKU_SAFE_INT -> roLongInteger
`;

describe('type-check helper optimization (hs_bridge_core)', async () => {

  describe('hs_isNumber', async () => {
    it('true for every numeric flavor, false for non-numbers', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_isNumber(5), true, 'int literal'),
              ht_testResult(hs_isNumber(0), true, 'int zero'),
              ht_testResult(hs_isNumber(1.5), true, 'float literal'),
              ht_testResult(hs_isNumber(trueDouble), true, 'Double 1.5#'),
              ht_testResult(hs_isNumber(long), true, 'roLongInteger'),
              ht_testResult(hs_isNumber(jsonInt), true, 'parseJson int'),
              ht_testResult(hs_isNumber(jsonFloat), true, 'parseJson float'),
              ht_testResult(hs_isNumber('42'), false, 'numeric string'),
              ht_testResult(hs_isNumber('hi'), false, 'string'),
              ht_testResult(hs_isNumber(true), false, 'boolean'),
              ht_testResult(hs_isNumber(null), false, 'invalid'),
              ht_testResult(hs_isNumber({}), false, 'AA'),
              ht_testResult(hs_isNumber([]), false, 'array')
            ]);
          }
        `)
      ]);
    });
  });

  describe('hs_isInteger', async () => {
    it('true for int and roLongInteger (JS Number.isInteger semantics fix), false for float/string', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_isInteger(5), true, 'int'),
              ht_testResult(hs_isInteger(-3), true, 'negative int'),
              ht_testResult(hs_isInteger(jsonInt), true, 'parseJson int'),
              // The semantic fix: old hs_isInteger used getInterface(ifInt), which
              // is false for a LongInteger. New returns true, matching JS.
              ht_testResult(hs_isInteger(long), true, 'roLongInteger is an integer'),
              ht_testResult(hs_isInteger(1.5), false, 'float'),
              ht_testResult(hs_isInteger(jsonFloat), false, 'parseJson float'),
              ht_testResult(hs_isInteger('5'), false, 'numeric string'),
              ht_testResult(hs_isInteger(true), false, 'boolean')
            ]);
          }
        `)
      ]);
    });

    it('Number.isInteger(...) emits hs_isInteger end-to-end', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Number.isInteger(42), true, 'Number.isInteger(42)'),
              ht_testResult(Number.isInteger(1.5), false, 'Number.isInteger(1.5)'),
              ht_testResult(Number.isInteger(6000000000), true, 'Number.isInteger(long)')
            ]);
          }
        `)
      ]);
    });
  });

  describe('hs_isLong (crash-fix)', async () => {
    // The old implementation had a bare `getInterface(value, "ifDouble")` inside a
    // boolean OR (missing `<> invalid`), which crashed with a type mismatch on any
    // non-LongInteger input. On device it crashed for 18 of 19 probe flavors.
    // These assertions confirm the new version returns cleanly (no crash) and is
    // true ONLY for LongInteger.
    it('true only for roLongInteger, returns false (no crash) for everything else', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_isLong(long), true, 'roLongInteger'),
              ht_testResult(hs_isLong(5), false, 'int (old crashed)'),
              ht_testResult(hs_isLong(1.5), false, 'float (old crashed)'),
              ht_testResult(hs_isLong(trueDouble), false, 'Double (old crashed)'),
              ht_testResult(hs_isLong('hi'), false, 'string (old crashed)'),
              ht_testResult(hs_isLong(true), false, 'boolean (old crashed)'),
              ht_testResult(hs_isLong(null), false, 'invalid (old crashed)'),
              ht_testResult(hs_isLong({}), false, 'AA (old crashed)'),
              ht_testResult(hs_isLong([]), false, 'array (old crashed)'),
              ht_testResult(hs_isLong(jsonInt), false, 'parseJson int'),
            ]);
          }
        `)
      ]);
    });
  });

  describe('hs_isBoolean / hs_isFloat / hs_isDouble', async () => {
    it('classify boolean, float, and double flavors', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_isBoolean(true), true, 'bool true'),
              ht_testResult(hs_isBoolean(false), true, 'bool false'),
              ht_testResult(hs_isBoolean(5), false, 'int is not bool'),
              ht_testResult(hs_isBoolean('x'), false, 'string is not bool'),

              ht_testResult(hs_isFloat(1.5), true, 'float literal'),
              ht_testResult(hs_isFloat(jsonFloat), true, 'parseJson float'),
              ht_testResult(hs_isFloat(5), false, 'int is not float'),

              ht_testResult(hs_isDouble(trueDouble), true, 'Double 1.5#'),
              ht_testResult(hs_isDouble(1.5), false, 'Float is not Double'),
              ht_testResult(hs_isDouble(5), false, 'int is not Double')
            ]);
          }
        `)
      ]);
    });
  });

  describe('hs_Number (coercion fast-path)', async () => {
    it('coerces every flavor to the expected numeric value', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_Number(5), 5, 'int passthrough'),
              ht_testResult(hs_Number(1.5), 1.5, 'float passthrough'),
              ht_testResult(hs_Number(trueDouble), 1.5, 'Double passthrough'),
              ht_testResult(hs_Number(long), 6000000000, 'roLongInteger passthrough'),
              ht_testResult(hs_Number('42'), 42, 'numeric string -> int'),
              ht_testResult(hs_Number('2.5'), 2.5, 'numeric string -> float'),
              ht_testResult(hs_Number(''), 0, 'empty string -> 0'),
              ht_testResult(hs_Number('abc'), 'NaN', 'non-numeric string -> "NaN"'),
              ht_testResult(hs_Number(true), 1, 'true -> 1'),
              ht_testResult(hs_Number(false), 0, 'false -> 0'),
              ht_testResult(hs_Number(null), 0, 'invalid -> 0'),
              ht_testResult(hs_Number(jsonInt), 7, 'parseJson int'),
              ht_testResult(hs_Number(jsonFloat), 2.5, 'parseJson float'),
            ]);
          }
        `)
      ]);
    });
  });

  describe('hs_truthy (int-code map)', async () => {
    it('matches JS truthiness across flavors, incl. "NaN" and zero-double edge cases', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_truthy(1), true, 'nonzero int'),
              ht_testResult(hs_truthy(0), false, 'zero int'),
              ht_testResult(hs_truthy(1.5), true, 'nonzero float'),
              ht_testResult(hs_truthy(long), true, 'roLongInteger'),
              ht_testResult(hs_truthy('x'), true, 'non-empty string'),
              ht_testResult(hs_truthy(''), false, 'empty string'),
              ht_testResult(hs_truthy('NaN'), false, '"NaN" string is falsy'),
              ht_testResult(hs_truthy(true), true, 'true'),
              ht_testResult(hs_truthy(false), false, 'false'),
              ht_testResult(hs_truthy(null), false, 'invalid'),
              ht_testResult(hs_truthy({}), true, 'AA is truthy'),
              ht_testResult(hs_truthy([]), true, 'array is truthy'),
              ht_testResult(hs_truthy(jsonZero), false, 'parseJson 0.0 is falsy'),
              ht_testResult(hs_truthy(jsonInt), true, 'parseJson nonzero int'),
            ]);
          }
        `)
      ]);
    });

    it('treats an unset BrightScript optional handler as falsy', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          ${DECLARES}
          function _main() {
            let shouldDispatchOptionalHandler: boolean;
            hs_native_roku(\`
              shouldDispatchOptionalHandler = hs_truthy(optionalHandler)
            \`);
            ht_return([
              ht_testResult(
                shouldDispatchOptionalHandler,
                false,
                'unset optional handler is not dispatched'
              ),
            ]);
          }
        `)
      ]);
    });
  });

  describe('hs_numberToString', async () => {
    it('stringifies int / long / float without trailing artifacts', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          ${DECLARES}
          function _main() {
            ${PROBES}
            ht_return([
              ht_testResult(hs_numberToString(5), '5', 'int'),
              ht_testResult(hs_numberToString(long), '6000000000', 'roLongInteger'),
              ht_testResult(hs_numberToString(1.5), '1.5', 'float'),
            ]);
          }
        `)
      ]);
    });
  });
});
