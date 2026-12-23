import { describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

function expectAllPass(suite: any) {
  const items = suite.result.returnValue as any[];
  expect(Array.isArray(items)).toBe(true);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

// Tier-2 item 28 (block-count limit) + Tier-4 item 31 (validator diagnostics).
describe('async/await: tier-4 validator limits and diagnostics', async () => {
  // -------------------------------------------------------------------------
  // Item 28: block-count limit
  // -------------------------------------------------------------------------

  it('a generated async function with 90 sequential awaits runs and computes correct values', async () => {
    // each `const vN = await N; total = total + vN;` pair adds one resume block;
    // 90 awaits => 91 blocks, comfortably under the 200-block limit.
    const seqBody = Array.from({ length: 90 }, (_, idx) => {
      const n = idx + 1;
      return `          const v${n} = await ${n};\n          total = total + v${n};`;
    }).join('\n');
    // sum(1..90) = 4095; fold in the first and last hoisted locals so a
    // miscompile that drops or reorders state writes changes the value.
    const expected = 4095 * 1000 + 1 * 100 + 90;
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function longChain() {
          let total = 0;
${seqBody}
          return total * 1000 + v1 * 100 + v90;
        }

        function _main() {
          const out = { value: -1 };
          longChain().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, ${expected}, '90 sequential awaits: total*1000 + v1*100 + v90'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('a generated async function with 210 awaits exceeds 200 blocks and is rejected with HS-1156', async () => {
    const bigBody = Array.from({ length: 210 }, (_, idx) => `          const w${idx + 1} = await ${idx + 1};`).join('\n');
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function tooBig() {
${bigBody}
          return w210;
        }

        function _main() {
          tooBig();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AsyncFunctionTooComplex.*/, false, ASYNC_ON);
  });

  it('transpile smoke: isWritingSourceFiles + sourceOutputFolder writes sources while async runs', async () => {
    // the test harness defaults isWritingFiles to false, so both flags plus a
    // temp outDir are needed for SourceGenerator.writeFiles to emit anything
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-async-tier4-'));
    const outDir = path.join(tmpRoot, 'src-out');
    try {
      const suite = await transpileAndRunBrs([
        getPromisesCode(),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { HsPromise } from './promises';

          async function addTen(v: number) {
            const bump = await 10;
            return v + bump;
          }

          function _main() {
            const out = { value: -1 };
            addTen(32).then((v) => { out.value = v; });
            ht_asyncDrain();
            ht_return([
              ht_testResult(out.value, 42, 'async result unaffected by source-writing config'),
            ]);
          }
        `),
      ], undefined, true, undefined, false, {
        transpileOptions: { enableAsyncAwait: true },
        isWritingFiles: true,
        outDir: path.join(tmpRoot, 'brs-out'),
        isWritingSourceFiles: true,
        sourceOutputFolder: outDir,
      });
      expectAllPass(suite);
      const wrote = fs.existsSync(path.join(outDir, 'source', 'main.ts'));
      expect(wrote, `expected ${outDir}/source/main.ts to be written`).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // Item 31: validator diagnostics, one shape each
  // -------------------------------------------------------------------------

  it('switch containing an await is rejected with HS-1152', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(x: number) {
          switch (x) {
            case 1: {
              const v = await 1;
              return v;
            }
            default:
              return 0;
          }
        }
        function _main() {
          f(1);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInSwitchNotSupported.*/, false, ASYNC_ON);
  });

  it('await inside an if-test comparison is rejected with HS-1150', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          if ((await 1) === 1) {
            return 1;
          }
          return 2;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });

  it('do-while containing an await is rejected with HS-1151', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          let total = 0;
          do {
            total = await 1;
          } while (total < 0);
          return total;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInLoopNotSupported.*/, false, ASYNC_ON);
  });

  it('multi-declarator const with an await init is rejected with HS-1150', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          const a = await 1, b = 2;
          return a + b;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });

  it('labeled statement containing an await is rejected with HS-1150', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(flag: boolean) {
          outer: {
            if (flag) {
              break outer;
            }
            const v = await 1;
            return v;
          }
          return -1;
        }
        function _main() {
          f(false);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });

  it('sequence (comma) expression containing an await is rejected with HS-1150', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          const x = (await 1, 2);
          return x;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });

  it('rest parameter on an async function is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(...args: number[]) {
          const v = await 1;
          return v + args.length;
        }
        function _main() {
          f(1, 2);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*rest parameters are not supported in async functions.*/, false, ASYNC_ON);
  });

  it('array destructured parameter on an async function is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f([a]: number[]) {
          const v = await a;
          return v;
        }
        function _main() {
          f([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*only flat object destructured parameters are supported in async functions.*/, false, ASYNC_ON);
  });

  it('nested object destructured parameter on an async function is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        interface Outer {
          nested: { a: number };
        }
        async function f({ nested: { a } }: Outer) {
          const v = await a;
          return v;
        }
        function _main() {
          f({ nested: { a: 1 } });
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*nested destructured parameters are not supported in async functions.*/, false, ASYNC_ON);
  });

  it('object rest property in a destructured async parameter is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        interface Cfg {
          a: number;
          b: number;
        }
        async function f({ a, ...rest }: Cfg) {
          const v = await a;
          return v + rest.b;
        }
        function _main() {
          f({ a: 1, b: 2 });
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*object rest properties in destructured parameters are not supported in async functions.*/, false, ASYNC_ON);
  });

  it('computed key in a destructured async parameter is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        const key = 'a';
        async function f({ [key]: a }: Record<string, number>) {
          const v = await a;
          return v;
        }
        function _main() {
          f({ a: 1 });
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*computed property keys in destructured parameters are not supported in async functions.*/, false, ASYNC_ON);
  });

  it('destructuring without a direct awaited initializer on the async spine is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          const data = await { a: 5 };
          const { a } = data;
          return a;
        }
        function _main() {
          f();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*destructured locals require a single const or let with an awaited initializer.*/, false, ASYNC_ON);
  });

  it('static async method is rejected with HS-1155', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        class Api {
          static async fetchIt() {
            const v = await 1;
            return v;
          }
        }
        function _main() {
          Api.fetchIt();
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*static async methods are not supported.*/, false, ASYNC_ON);
  });

  it('void asyncFn() as a statement works as fire-and-forget (runtime, no diagnostic)', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        interface Holder {
          value: number;
        }

        async function bump(holder: Holder) {
          const v = await 41;
          holder.value = v + 1;
          return v;
        }

        function _main() {
          const out = { value: -1 };
          void bump(out);
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 42, 'void-discarded async call still runs to completion'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('ordinary array literal of awaits [await a, await b] evaluates in order', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f() {
          const a: any = 1;
          const b: any = 2;
          const r = [await a, await b];
          // hs:disable-next-line HS-1163
          return r[0] + r[1];
        }
        function _main() {
          const out = { value: -1 };
          f().then(v => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 3, 'ordinary array literal of awaits resolves both elements'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('array literal with spread and await [...items, await b] is rejected (HS-1150)', async () => {
    await transpileAndExpectBrsErrors([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        async function f(items: number[]) {
          const b: any = 2;
          const r = [...items, await b];
          return r[0];
        }
        function _main() {
          f([1]);
          ht_return([ht_testResult(1, 1)]);
        }
      `),
    ], /.*AwaitInUnsupportedPosition.*/, false, ASYNC_ON);
  });
});
