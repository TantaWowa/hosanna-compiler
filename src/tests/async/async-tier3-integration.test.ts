import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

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

// Tier-3 integration: async lowering composed with the OTHER subsystems of the
// transpiler (function pointers, module init, inheritance chains, module-item
// classes, conditional compilation, console filtering / comment emission).
describe('async/await: tier-3 integration', async () => {
  // Regression coverage for resolving a module-bound async function pointer and
  // running its scheduled state-machine continuation with the correct module context.
  it('(22) exported async module function via AsyncFunctionPointer: resolving + invoking returns a promise', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/service.ts', `
        import { HsPromise } from './promises';

        export async function scale(v: number) {
          const factor = await 2;
          return v * factor;
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { scale } from './service';

        interface Payload { id: string; func: AsyncFunctionPointer; }

        function _main() {
          const out = { ptr: -1, state: '' };
          const p: Payload = { id: 'p', func: scale };
          const f = hs_resolveAsyncFunctionPointer(p.func);
          const r: any = f(21);
          // hs:disable-next-line HS-1163
          r.catch((e: any) => { out.ptr = -2; });
          // hs:disable-next-line HS-1163
          r.then((v: number) => { out.ptr = v; });
          ht_asyncDrain();
          // hs:disable-next-line HS-1163
          out.state = r.state;
          ht_return([
            ht_testResult(out.state, 'fulfilled', 'invoking the resolved async pointer fulfills'),
            ht_testResult(out.ptr, 42, 'resolved async pointer invocation returns a thenable promise of the value'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('(22) exported async module function passed as a VALUE to a function-typed parameter', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/service.ts', `
        import { HsPromise } from './promises';

        export async function scale(v: number) {
          const factor = await 2;
          return v * factor;
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { scale } from './service';

        function invokeIt(fn: (v: number) => Promise<number>, v: number) {
          return fn(v);
        }

        function _main() {
          const out = { value: -1 };
          invokeIt(scale, 10).then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 20, 'async fn passed as a value stays bound to its module and returns a promise'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('(23) async call during another module init + same-named async fns in two modules do not collide', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/serviceA.ts', `
        import { HsPromise } from './promises';

        export async function fetchName() {
          const v = await 'A';
          return v + '1';
        }
      `),
      new HsTestFile('source/serviceB.ts', `
        import { HsPromise } from './promises';

        export async function fetchName() {
          const v = await 'B';
          return v + '2';
        }
      `),
      new HsTestFile('source/boot.ts', `
        import { fetchName } from './serviceA';

        export const boot = { value: '' };
        fetchName().then((v) => { boot.value = 'boot:' + v; });
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { fetchName as fetchA } from './serviceA';
        import { fetchName as fetchB } from './serviceB';
        import { boot } from './boot';

        async function combine() {
          const a = await fetchA();
          const b = await fetchB();
          return a + '|' + b;
        }

        function _main() {
          const out = { both: '', boot: '' };
          const bootState = boot;
          combine().then((v) => { out.both = v; });
          ht_asyncDrain();
          out.boot = bootState.value;
          ht_return([
            ht_testResult(out.both, 'A1|B2', 'aliased same-named async fns resolve to their own modules'),
            ht_testResult(out.boot, 'boot:A1', 'async fn invoked from another module init phase settles'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('(24) three-level async override chain: each level super-calls and composes', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class A {
          async step(v: number) {
            const x = await (v + 1);
            return x;
          }
        }

        class B extends A {
          async step(v: number) {
            const base = await super.step(v);
            return base * 10;
          }
        }

        class C extends B {
          async step(v: number) {
            const base = await super.step(v);
            return base + 7;
          }
        }

        function _main() {
          const out = { a: -1, b: -1, c: -1 };
          new A().step(2).then((v) => { out.a = v; });
          new B().step(2).then((v) => { out.b = v; });
          new C().step(2).then((v) => { out.c = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.a, 3, 'base A.step alone'),
            ht_testResult(out.b, 30, 'B.step composes A via super'),
            ht_testResult(out.c, 37, 'C.step composes B and A via two super hops'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('(24) sync method overriding an async base (super call) and async overriding sync (super call)', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        class AsyncBase {
          async fetchIt(v: number) {
            const x = await (v * 2);
            return x;
          }
        }

        class SyncOverride extends AsyncBase {
          fetchIt(v: number) {
            return super.fetchIt(v + 1);
          }
        }

        class SyncBase {
          fetchIt(v: number): any {
            return v + 100;
          }
        }

        class AsyncOverride extends SyncBase {
          async fetchIt(v: number) {
            const base = super.fetchIt(v);
            const pad = await 1;
            // hs:disable-next-line HS-1163
            return base + pad;
          }
        }

        function _main() {
          const out = { syncOverAsync: -1, asyncOverSync: -1 };
          new SyncOverride().fetchIt(3).then((v: number) => { out.syncOverAsync = v; });
          new AsyncOverride().fetchIt(3).then((v: number) => { out.asyncOverSync = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.syncOverAsync, 8, 'sync override returns the promise from the async super method'),
            ht_testResult(out.asyncOverSync, 104, 'async override calls the sync super method then awaits'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('(25) async methods on a class declared inside a module', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/widget.ts', `
        import { HsPromise } from './promises';

        export class Widget {
          label = 'w';

          async describe(n: number) {
            const pad = await (n * 3);
            return this.label + ':' + pad;
          }

          async describeTwice(n: number) {
            const first = await this.describe(n);
            const second = await this.describe(n + 1);
            return first + '|' + second;
          }
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Widget } from './widget';

        function _main() {
          const out = { one: '', two: '' };
          const w = new Widget();
          w.describe(2).then((v) => { out.one = v; });
          w.describeTwice(2).then((v) => { out.two = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.one, 'w:6', 'async method on module-item class'),
            ht_testResult(out.two, 'w:6|w:9', 'intra-class async chaining on module-item class'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
    expectAllPass(suite);
  });

  it('(25) @node class with an async method transpiles cleanly and lowers to the state machine', async () => {
    // Transpile-only (running a real SG node is out of scope for this harness):
    // asserts the decorator/node path composes with async lowering without a
    // crash, without error diagnostics, and actually emits the async wrapper.
    const builder = new ProgramBuilder();
    const nodeFile = new HsTestFile('source/AsyncNode.ts', `
      import { node } from './decorators';
      import { HsPromise } from './promises';

      interface ISGNode {
        id: string;
        observeField(fieldName: string, callback: Function): void;
        callFunc(functionName: string, args?: unknown): unknown;
      }

      abstract class HsSGNode<TTop extends ISGNode> {
        top: TTop;
      }

      interface IAsyncNode extends ISGNode {
        counter: number;
        bump(v: number): void;
      }

      @node('AsyncNode', 'Group')
      export class AsyncNode extends HsSGNode<IAsyncNode> {
        counter = 0;

        async bump(v: number) {
          const inc = await (v + 1);
          this.counter = this.counter + inc;
          return this.counter;
        }
      }
    `);
    await builder.runTestFiles([
      getPromisesCode(),
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      nodeFile,
    ], false, ASYNC_ON);

    try {
      const errors = builder.program.getDiagnostics().filter((d: any) => d.severity === 1);
      expect(errors.map((e: any) => `${e.code}: ${e.message}`), 'no error diagnostics expected').toEqual([]);
      const emitted = nodeFile.hsFile?.transpiledCode ?? '';
      expect(emitted, 'async method should lower to the state machine').toContain('hs_async_createState');
      expect(emitted).toContain('__hsAsync_AsyncNode_bump_step');
    } finally {
      builder.program.cleanup();
    }
  });

  it('(26) statically-false build-flag branch containing an await is eliminated cleanly; true keeps it', async () => {
    const makeFiles = () => [
      getPromisesCode(),
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f() {
          let msg = 'base';
          if (__DEV__) {
            const extra = await 'dev';
            msg = msg + '-' + extra;
          }
          const tail = await 'end';
          return msg + ':' + tail;
        }

        function _main() {
          const out = { value: '' };
          f().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, __DEV__ ? 'base-dev:end' : 'base:end', 'flag branch handled'),
          ]);
        }
      `),
    ];

    const suiteOff = await transpileAndRunBrs(makeFiles(), undefined, true, undefined, false, {
      buildFlags: { DEV: false },
      transpileOptions: { enableAsyncAwait: true },
    });
    expectAllPass(suiteOff);

    const suiteOn = await transpileAndRunBrs(makeFiles(), undefined, true, undefined, false, {
      buildFlags: { DEV: true },
      transpileOptions: { enableAsyncAwait: true },
    });
    expectAllPass(suiteOn);
  });

  it('(27) console.debug stripped by logLevel inside flattened regions does not break block assembly', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function f(flag: boolean) {
          console.debug('entry', flag);
          let acc = 0;
          if (flag) {
            console.debug('in branch');
            const a = await 1;
            console.debug('after await', a);
            acc = acc + a;
          } else {
            console.debug('else path');
            acc = 100;
          }
          console.debug('tail');
          const b = await 2;
          console.debug('done', b);
          return acc + b;
        }

        function _main() {
          const out = { t: -1, f: -1 };
          f(true).then((v) => { out.t = v; });
          f(false).then((v) => { out.f = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.t, 3, 'stripped debug lines around awaits (then branch)'),
            ht_testResult(out.f, 102, 'stripped debug lines around awaits (else branch)'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, {
      transpileOptions: { enableAsyncAwait: true, logLevel: 'error' },
    });
    expectAllPass(suite);
  });

  // The async opt-in also enables safe indentation for comment source-nodes;
  // the legacy flag-off path is intentionally unchanged.
  it('(27) includeComments build with comments around awaits still assembles and computes correctly', async () => {
    const suite = await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';

        async function g() {
          // before first await
          const a = await 5;
          /* block comment between awaits */
          const b = await 6;
          // trailing comment before return
          return a + b;
        }

        function _main() {
          const out = { value: -1 };
          g().then((v) => { out.value = v; });
          ht_asyncDrain();
          ht_return([
            ht_testResult(out.value, 11, 'comments around awaits survive comment emission'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, {
      transpileOptions: { enableAsyncAwait: true, includeComments: true },
    });
    expectAllPass(suite);
  });
});
