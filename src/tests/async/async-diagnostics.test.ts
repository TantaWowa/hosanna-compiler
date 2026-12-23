import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { resolveToHsCodes } from '../../diagnosticUtils';
import { HsConfig } from '../../HsConfig';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

describe('async/await: diagnostics', async () => {
  it('resolves the ESLint rule for both disabled and unsupported async syntax', () => {
    expect(resolveToHsCodes('no-await-expression')).toEqual([
      'hs-1032', 'hs-1150', 'hs-1151', 'hs-1152', 'hs-1154', 'hs-1155', 'hs-1156'
    ]);
  });

  it('await without the flag keeps the legacy HS-1032 error', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          const v = await 1;
          return v;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitExpressionNotSupported.*/);
  });

  it('await inside an unsupported loop is rejected with HS-1151', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(items: number[]) {
          let total = 0;
          for (let i = 0; i < items.length; i++) {
            const v = await items[i];
            total = total + v;
          }
          return total;
        }
        function _main() {
          f([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);
  });

  it('tail return-await inside an unsupported loop is rejected with HS-1151', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(items: number[]) {
          for (let i = 0; i < items.length; i++) {
            return await items[i];
          }
          return -1;
        }
        function _main() {
          f([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);
  });

  it('tail return-await inside a switch is rejected with HS-1152', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(value: number) {
          switch (value) {
            case 1:
              return await value;
            default:
              return -1;
          }
        }
        function _main() {
          f(1);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInSwitchNotSupported.*/, false, ASYNC_ON);
  });

  it('await as a binary operand is rejected with HS-1150', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        function use(v: number) {
          return v;
        }
        async function f() {
          return use(1 + await 1);
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });

  it('async function expressions are rejected with HS-1154', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        function _main() {
          const f = async function () {
            return 1;
          };
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AsyncFunctionExpressionNotSupported.*/, false, ASYNC_ON);
  });

  it('shadowed declarations in an async function are rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(flag: boolean) {
          const x = 1;
          if (flag) {
            const x = await 2;
            return x;
          }
          return x;
        }
        function _main() {
          f(true);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*declared more than once.*/, false, ASYNC_ON);
  });

  it('for-await-of with no textual await in the body is still rejected with HS-1151', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function sum(items: number[]) {
          let total = 0;
          for await (const v of items) {
            total = total + v;
          }
          return total;
        }
        function _main() {
          sum([1, 2]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);
  });

  it('for-await-of nested inside a flattened if is also rejected with HS-1151', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(flag: boolean, items: number[]) {
          let total = await 0;
          if (flag) {
            for await (const v of items) {
              total = total + v;
            }
          }
          return total;
        }
        function _main() {
          f(true, [1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);
  });

  it('var declared inside an atomic nested statement is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(cond: boolean) {
          if (cond) {
            var x = 5;
          } else {
            var x = 2;
          }
          const y = await 1;
          return x + y;
        }
        function _main() {
          f(true);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*'var' declarations inside nested statements.*/, false, ASYNC_ON);
  });

  it('locals named like async runtime state fields are rejected as reserved', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          const __hsThis = { name: 'fake' };
          const pad = await 1;
          return __hsThis.name + pad;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*reserved by the async runtime.*/, false, ASYNC_ON);
  });

  it('BrightScript reserved words as async params are rejected', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(end: number) {
          const v = await end;
          return v;
        }
        function _main() {
          f(1);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*BrightscriptReservedWord.*/i, false, ASYNC_ON);
  });

  it('nested async function declarations are rejected like other nested declarations', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function outer() {
          async function inner() {
            const v = await 1;
            return v;
          }
          const v = await inner();
          return v;
        }
        function _main() {
          outer();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*(NestedLevelFunctionsNotSupported|AwaitExpressionNotSupported).*/, false, ASYNC_ON);
  });

  it('destructuring ASSIGNMENT on the async spine keeps its existing HS-1041 error', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          let a = 1;
          let b = 2;
          const mid = await 5;
          [a, b] = [b, a];
          return a * 10 + b + mid;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*HS-1041|ArrayDestructuring.*/, false, ASYNC_ON);
  });

  it('still rejects nested var in a suspending finally block', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          try {
            const v = await 1;
            return v;
          } catch (e) {
            return -1;
          } finally {
            var value = 2;
            await value;
          }
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*'var' declarations inside nested statements.*/, false, ASYNC_ON);
  });
});
