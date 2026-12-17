import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('native static function references', () => {
  it('rejects Math and Date static methods used as function values', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module

          class NativeFunctionAliasFixture {
            private random: () => number;

            constructor() {
              this.random = Math.random;
            }

            next(): number {
              return this.random();
            }
          }

          function useCallback(fn: () => number): number {
            return fn();
          }

          function getRandom(): () => number {
            return Math.random;
          }

          function _main() {
            const randomConst = Math.random;
            let randomLet = Math.random;
            const objectAlias = { random: Math.random };
            const arrayAlias = [Math.random];
            const fromCallback = useCallback(Math.random);
            const floor = Math.floor;
            const max = Math.max;
            const now = Date.now;
            const randomOrFallback = Math.random ?? (() => 0);
            const rebound = Math.random.bind(undefined);
            const called = Math.random.call(undefined);
            const applied = Math.max.apply(undefined, [1, 2]);

            const fixture = new NativeFunctionAliasFixture();
            randomConst();
            randomLet();
            objectAlias.random();
            arrayAlias[0]();
            fromCallback;
            floor(1.7);
            max(1, 2);
            now();
            randomOrFallback();
            rebound();
            called;
            applied;
            getRandom();
            fixture.next();
          }
        `),
      ],
      [
        /NativeStaticFunctionReferenceNotSupported.*Math\.random/,
        /NativeStaticFunctionReferenceNotSupported.*Math\.floor/,
        /NativeStaticFunctionReferenceNotSupported.*Math\.max/,
        /NativeStaticFunctionReferenceNotSupported.*Date\.now/,
      ],
    );
  });

  it('rejects other supported native static method groups used as function values', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module

          function _main() {
            const numberParse = Number.parseInt;
            const stringFromCharCode = String.fromCharCode;
            const arrayIsArray = Array.isArray;
            const jsonParse = JSON.parse;
            const objectKeys = Object.keys;
            const promiseResolve = Promise.resolve;

            numberParse('1', 10);
            stringFromCharCode(65);
            arrayIsArray([]);
            jsonParse('{}');
            objectKeys({});
            promiseResolve(1);
          }
        `),
      ],
      [
        /NativeStaticFunctionReferenceNotSupported.*Number\.parseInt/,
        /NativeStaticFunctionReferenceNotSupported.*String\.fromCharCode/,
        /NativeStaticFunctionReferenceNotSupported.*Array\.isArray/,
        /NativeStaticFunctionReferenceNotSupported.*JSON\.parse/,
        /NativeStaticFunctionReferenceNotSupported.*Object\.keys/,
        /NativeStaticFunctionReferenceNotSupported.*Promise\.resolve/,
      ],
    );
  });

  it('keeps supported direct Math calls working', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          ht_return([
            ht_testResult(Math.random() >= 0 && Math.random() < 1, true, "random"),
            ht_testResult(Math.floor(1.7), 1, "floor"),
            ht_testResult(Math.max(1, 2), 2, "max")
          ]);
        }
      `),
    ]);
  });

  it('keeps direct Date calls on the supported HsDate conversion path', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const now = Date.now();
        }
      `),
    ], /DateConvertedToHsDate.*Date\.now/);
  });
});
