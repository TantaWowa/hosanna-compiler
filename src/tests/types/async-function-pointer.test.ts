import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('AsyncFunctionPointer serialization and resolution', async () => {
  it('invokes function with 1 arg', async () => {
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
          console.info(\`p.func is \${ JSON.stringify(p) }\`);
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(9);
          ht_return([ ht_testResult(r, 9, 'sum1') ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('invokes function with 3 args', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum3(a: number,b: number,c: number) { return a + b + c; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum3 } from './utils';

        interface Payload { id: string; func: AsyncFunctionPointer; }

        function _main() {
          const p: Payload = { id: 'p', func: sum3 };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(1,2,3);
          ht_return([ ht_testResult(r, 6, 'sum3') ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('invokes function with 5 args', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum5(a: number,b: number,c: number,d: number,e: number) { return a + b + c + d + e; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum5 } from './utils';

        interface Payload { id: string; func: AsyncFunctionPointer; }

        function _main() {
          const p: Payload = { id: 'p', func: sum5 };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r = f(1,2,3,4,5);
          ht_return([ ht_testResult(r, 15, 'sum5') ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('throws when >5 args are passed', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        export function sum7(a: number,b: number,c: number,d: number,e: number,f: number,g: number) { return a + b + c + d + e + f + g; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { sum7 } from './utils';

        interface Payload { id: string; func: AsyncFunctionPointer; }

        function _main() {
          const p: Payload = { id: 'p', func: sum7 };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          let threw = false;
          try {
            const _ = f(1,2,3,4,5,6,7);
          } catch (e) {
            threw = true;
          }
          ht_return([ ht_testResult(threw, true, 'sum7 throws when >5 args') ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('BUGDEMO: inline function type is NOT serialized as AsyncFunctionPointer string', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        // hs:disable-next-line HS-1163
        export function processResponse(response: any) { return response.status; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { processResponse } from './utils';

        // Using inline function type instead of AsyncFunctionPointer - THIS IS THE BUG
        interface Command {
          id: string;
          postProcessFunction?: (response: any) => unknown;
        }

        function _main() {
          const cmd: Command = { id: 'test', postProcessFunction: processResponse };
          console.info(\`cmd: \${ JSON.stringify(cmd) }\`);

          // BUG: This will NOT be a string because inline function types are not recognized
          const isString = typeof cmd.postProcessFunction === 'string';

          // BUG: Trying to resolve will fail because it's not a string pointer
          let resolveThrew = false;
          try {
            const _ = hs_resolveAsyncFunctionPointer(cmd.postProcessFunction);
          } catch (e) {
            resolveThrew = true;
          }

          ht_return([
            ht_testResult(isString, false, 'inline function type becomes closure, not string'),
            ht_testResult(resolveThrew, true, 'hs_resolveAsyncFunctionPointer throws on non-string')
          ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    // This test documents the current (buggy) behavior - both assertions should pass
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('CORRECT: optional AsyncFunctionPointer property serializes correctly', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        // hs:disable-next-line HS-1163
        export function processResponse(response: any) { return response.status; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { processResponse } from './utils';

        // CORRECT: Using AsyncFunctionPointer type explicitly
        interface Command {
          id: string;
          postProcessFunction?: AsyncFunctionPointer;
        }

        function _main() {
          const cmd: Command = { id: 'test', postProcessFunction: processResponse };
          console.info(\`cmd: \${ JSON.stringify(cmd) }\`);

          // CORRECT: This should be a string because AsyncFunctionPointer is recognized
          const isString = typeof cmd.postProcessFunction === 'string';

          // CORRECT: Should be able to resolve and call the function
          const f = hs_resolveAsyncFunctionPointer(cmd.postProcessFunction);
          const result = f({ status: 200 });

          ht_return([
            ht_testResult(isString, true, 'AsyncFunctionPointer serializes as string'),
            ht_testResult(result, 200, 'resolved function works correctly')
          ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });

  it('explicit "as AsyncFunctionPointer" cast in object property serializes correctly', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/utils.ts', `
        // hs:disable-next-line HS-1163
        export function handlePostProcess(response: any) { return response.status * 2; }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { handlePostProcess } from './utils';

        // Interface uses generic function type, NOT AsyncFunctionPointer
        interface Command {
          id: string;
          postProcessFunction?: (response: any) => unknown;
        }

        function _main() {
          // Using explicit "as AsyncFunctionPointer" cast to force serialization
          const cmd: Command = {
            id: 'test',
            postProcessFunction: handlePostProcess as AsyncFunctionPointer
          };
          console.info(\`cmd: \${ JSON.stringify(cmd) }\`);

          // Should be a string because of the explicit cast
          const isString = typeof cmd.postProcessFunction === 'string';

          // Should be able to resolve and call the function
          const f = hs_resolveAsyncFunctionPointer(cmd.postProcessFunction);
          const result = f({ status: 100 });

          ht_return([
            ht_testResult(isString, true, 'explicit as AsyncFunctionPointer cast serializes as string'),
            ht_testResult(result, 200, 'resolved function works correctly')
          ]);
        }
      `)
    ]);
    expect(Array.isArray(suite.result.returnValue)).toBe(true);
    const items = suite.result.returnValue as any[];
    expect(items.every(i => i.v === i.e)).toBe(true);
  });
});











