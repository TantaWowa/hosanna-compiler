import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('AsyncFunctionPointer generic type parameter', () => {
  it('generic interface property serializes and resolves correctly', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        interface Payload { id: string; func: AsyncFunctionPointer<(a: number) => number>; }

        function _main() {
          const p: Payload = { id: 'p', func: sum1 };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(9);
          ht_return([ ht_testResult(r, 9, 'generic interface property') ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('generic variable declarator emits pointer and invokes', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        function _main() {
          const fp: AsyncFunctionPointer<(a: number) => number> = sum1;
          const f = hs_resolveAsyncFunctionPointer(fp);
          const r = f(9);
          ht_return([ ht_testResult(r, 9, 'generic variable declarator') ]);
        }
      `)
    ]);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('generic as cast in object property serializes correctly', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        interface Command { id: string; func: (a: number) => number; }

        function _main() {
          const cmd: Command = {
            id: 'test',
            func: sum1 as AsyncFunctionPointer<(a: number) => number>
          };
          const isString = typeof cmd.func === 'string';
          const f = hs_resolveAsyncFunctionPointer(cmd.func);
          const r = f(5);
          ht_return([
            ht_testResult(isString, true, 'generic as cast serializes as string'),
            ht_testResult(r, 5, 'resolved function works')
          ]);
        }
      `)
    ]);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('unparameterized AsyncFunctionPointer remains backward compatible', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        interface Payload { id: string; func: AsyncFunctionPointer; }

        function _main() {
          const p: Payload = { id: 'p', func: sum1 };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(7);
          ht_return([ ht_testResult(r, 7, 'bare AsyncFunctionPointer') ]);
        }
      `)
    ]);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('optional generic property serializes correctly', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum1(a: number) { return a; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum1 } from './utils';

        interface Payload { id: string; func?: AsyncFunctionPointer<(a: number) => number>; }

        function _main() {
          const p: Payload = { id: 'p', func: sum1 };
          const isString = typeof p.func === 'string';
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(3);
          ht_return([
            ht_testResult(isString, true, 'optional generic serializes as string'),
            ht_testResult(r, 3, 'invoke resolved')
          ]);
        }
      `)
    ]);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('emits HS-1094 for inline arrow in generic AsyncFunctionPointer slot', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module

        interface Payload { func: AsyncFunctionPointer<(x: number) => number>; }

        function _main() {
          const p: Payload = { func: (x: number) => x };
        }
      `)
    ], [/AsyncFunctionPointerMustBeExported/]);
  });
});
