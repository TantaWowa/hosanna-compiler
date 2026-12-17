import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import type { HsConfig } from '../../HsConfig';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

/** TS2339: allow invalid property writes so Hosanna HS-1121 can surface (same pattern as real code with casts). */
const IGNORE_TS_UNKNOWN_PROPERTY: Partial<HsConfig> = {
  ignoreErrorCodes: [2339],
};

describe('HS-1121: member assignment on callable references', () => {
  it('emits MemberAssignmentOnCallableReference for property write on new () => constructor parameter', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
        // hs:no-module

        interface IReusable { id: string }

        function captureClassDefaults(clazz: new () => IReusable): void {
          clazz.__classDefaults = {};
        }

        function _main() {
          captureClassDefaults(undefined as unknown as new () => IReusable);
        }
      `)
      ],
      [/MemberAssignmentOnCallableReference|HS-1121/],
      false,
      IGNORE_TS_UNKNOWN_PROPERTY
    );
  });

  it('emits HS-1121 for compound assignment on constructor reference', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
        // hs:no-module

        interface IReusable { id: string }

        function f(clazz: new () => IReusable): void {
          clazz.__x += 1;
        }

        function _main() {
          f(undefined as unknown as new () => IReusable);
        }
      `)
      ],
      [/MemberAssignmentOnCallableReference|HS-1121/],
      false,
      IGNORE_TS_UNKNOWN_PROPERTY
    );
  });

  it('emits HS-1121 for property write on a function-typed value', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
        // hs:no-module

        function f(cb: (a: number) => number): void {
          cb.cache = 1;
        }

        function _main() {
          f((x: number) => x);
        }
      `)
      ],
      [/MemberAssignmentOnCallableReference|HS-1121/],
      false,
      IGNORE_TS_UNKNOWN_PROPERTY
    );
  });
});
