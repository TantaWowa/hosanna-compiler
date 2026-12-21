import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

async function transpileMainBrs(code: string): Promise<string> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(
      [...getBridgeFiles(), new HsTestFile('source/main.ts', code)],
      false
    );
    const errors = builder.program.getDiagnostics().filter((d) => d.severity === 1);
    expect(errors.map((e) => e.message)).toEqual([]);
    const mainFile = Object.values(builder.program.files).find((file) =>
      file.srcPath?.endsWith('main.ts')
    );
    expect(mainFile).toBeDefined();
    return mainFile?.transpiledCode ?? '';
  } finally {
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

describe('Sanity: Slim Closure Shells and Bounded Global Closure Pool', () => {
  it('sanity: omits per-instance method keys and empty default-arg arrays on closure and scope shells', async () => {
    const snippet = `// hs:no-module
      class CustomCaller {
        tag = 'custom';
        call(prefix: string): string {
          return prefix + ':' + this.tag;
        }
        bind(suffix: string): string {
          return this.tag + ':' + suffix;
        }
      }

      function _main() {
        const base = 10;
        const add = (x: number) => x + base;
        const noScope = (x: number) => x * 2;
        const fnExpr = function(delta: number) {
          // @ts-expect-error testing explicit bind/call/apply context
          // hs:disable-next-line ThisInNonArrowClosure, HS-1163
          return this.value + delta;
        };

        let closureHasMethods = true;
        let closureHasInitialArgs = true;
        let closureHasIsTemporary = true;
        let scopeHasMethods = true;
        let scopeHasParent = true;
        let scopeHasHid = true;
        let noScopeIsInvalid = false;

        hs_native_roku(\`
          closureHasMethods = add.DoesExist("call") or add.DoesExist("apply") or add.DoesExist("bind") or add.DoesExist("rebind")
          closureHasInitialArgs = add.DoesExist("initialArgs") or noScope.DoesExist("initialArgs")
          closureHasIsTemporary = add.DoesExist("isTemporary") or noScope.DoesExist("isTemporary")
          scope = add.scope
          scopeHasMethods = scope.DoesExist("getValue") or scope.DoesExist("setValue")
          scopeHasParent = scope.DoesExist("parent")
          scopeHasHid = scope.DoesExist("_hid")
          noScopeIsInvalid = (noScope.scope = invalid)
        \`);

        const target = { value: 30 };
        const bound = fnExpr.bind(target);
        const applied = fnExpr.apply(target, [5]);
        const called = fnExpr.call(target, 7);
        const arrLenFn = (items: number[]) => items.length;
        const calledWithArray = arrLenFn.call(undefined, [1, 2, 3]);
        const custom = new CustomCaller();
        const customAny: any = custom;
        // hs:disable-next-line HS-1163
        const anyCallRes = customAny.call('yo');
        // hs:disable-next-line HS-1163
        const anyBindRes = customAny.bind('ok');

        const counter = { sideEffects: 0 };
        const bump = () => {
          counter.sideEffects += 1;
          return counter.sideEffects;
        };
        const maybeFn: ((n: number) => number) | undefined = undefined;
        const optRes = maybeFn?.(bump());

        ht_return([
          ht_testResult(add(5), 15, 'capturing closure executes via hs_closure_call and hs_scope_get'),
          ht_testResult(noScope(6), 12, 'non-capturing closure executes cleanly'),
          ht_testResult(closureHasMethods, false, 'closure shell omits call/apply/bind/rebind method keys'),
          ht_testResult(closureHasInitialArgs, false, 'closure shell omits empty initialArgs array'),
          ht_testResult(closureHasIsTemporary, false, 'closure shell omits unused isTemporary key'),
          ht_testResult(scopeHasMethods, false, 'scope shell omits getValue/setValue method keys'),
          ht_testResult(scopeHasParent, false, 'scope shell omits parent key when invalid'),
          ht_testResult(scopeHasHid, false, 'scope shell omits unused _hid key'),
          ht_testResult(noScopeIsInvalid, true, 'non-capturing closure has no scope AA'),
          ht_testResult(bound(3), 33, 'fn.bind(target) dispatches via hs_closure_bind'),
          ht_testResult(applied, 35, 'fn.apply(target, [5]) dispatches via hs_closure_apply'),
          ht_testResult(called, 37, 'fn.call(target, 7) dispatches via hs_closure_call'),
          ht_testResult(calledWithArray, 3, 'fn.call(undefined, [1,2,3]) passes array as first arg without unpacking'),
          ht_testResult(custom.call('hi'), 'hi:custom', 'non-closure class call() method is unaffected'),
          ht_testResult(custom.bind('end'), 'custom:end', 'non-closure class bind() method is unaffected'),
          ht_testResult(anyCallRes, 'yo:custom', 'any-typed non-closure call() preserves method dispatch'),
          ht_testResult(anyBindRes, 'custom:ok', 'any-typed non-closure bind() preserves method dispatch'),
          ht_testResult(optRes === undefined, true, 'optional closure call returns undefined when absent'),
          ht_testResult(counter.sideEffects, 0, 'optional closure call short-circuits argument evaluation when absent'),
        ]);
      }
    `;

    const brs = await transpileMainBrs(snippet);
    expect(brs).toContain('hs_closure_call(');
    expect(brs).toContain('hs_closure_bind(');
    expect(brs).toContain('hs_closure_apply(');
    expect(brs).toContain('__hsScope.vars["base"]');
    expect(brs).not.toContain('__hsScope.getValue(');
    expect(brs).not.toContain(', [], ');
    await transpileAndRunBrs([new HsTestFile('source/main.ts', snippet)], undefined, true);
  });

  it('sanity: caps global closure and scope pools, drains on memory pressure, and issues fresh _hid on reuse', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
            function _main() {
              let capClosureCount = -1;
              let capScopeCount = -1;
              let droppedClosures = -1;
              let droppedScopes = -1;
              let drainedCount = -1;
              let postDrainClosureCount = -1;
              let postDrainScopeCount = -1;
              let reusedSameShell = false;
              let reusedFreshHid = false;
              let hitDelta = 0;

              hs_native_roku(\`
                hs_closure_pool_drain()
                hs_closure_pool_set_cap(3, 2)
              \`);

              const made: Array<() => number> = [];
              for (let i = 0; i < 5; i++) {
                const captured = i * 10;
                made.push(() => captured + 1);
              }

              hs_native_roku(\`
                for each c in made
                  hs_closure_recycle(c)
                end for
                stats = hs_closure_pool_stats()
                capClosureCount = stats.closureCount
                capScopeCount = stats.scopeCount
                droppedClosures = stats.droppedClosures
                droppedScopes = stats.droppedScopes
                drainedCount = hs_closure_pool_drain()
                afterDrain = hs_closure_pool_stats()
                postDrainClosureCount = afterDrain.closureCount
                postDrainScopeCount = afterDrain.scopeCount
                hs_closure_pool_set_cap(16, 16)
              \`);

              const firstVal = 7;
              const firstFn = () => firstVal;
              const secondVal = 99;
              let firstHid = '';
              let secondHid = '';
              let hitsBefore = 0;
              let hitsAfter = 0;
              hs_native_roku(\`
                firstHid = firstFn._hid
                hitsBefore = hs_closure_pool_stats().closureHits
                hs_closure_recycle(firstFn)
              \`);
              const secondFn = () => secondVal;
              hs_native_roku(\`
                secondHid = secondFn._hid
                hitsAfter = hs_closure_pool_stats().closureHits
                hitDelta = hitsAfter - hitsBefore
                reusedSameShell = (hitDelta = 1)
                reusedFreshHid = (firstHid <> secondHid)
              \`);

              ht_return([
                ht_testResult(capClosureCount, 3, 'closure pool enforces cap'),
                ht_testResult(capScopeCount, 2, 'scope pool enforces cap'),
                ht_testResult(droppedClosures >= 2, true, 'excess recycled closures are dropped past cap'),
                ht_testResult(droppedScopes >= 3, true, 'excess recycled scopes are dropped past cap'),
                ht_testResult(drainedCount, 5, 'drain returns total drained closure + scope shells'),
                ht_testResult(postDrainClosureCount, 0, 'drain empties closure pool'),
                ht_testResult(postDrainScopeCount, 0, 'drain empties scope pool'),
                ht_testResult(reusedSameShell, true, 'next allocation reuses shell from global pool'),
                ht_testResult(reusedFreshHid, true, 'reused shell gets a fresh _hid identity'),
                ht_testResult(secondFn(), 99, 'reused closure captures new scope value cleanly'),
              ]);
            }
          `
        ),
      ],
      undefined,
      true
    );
  });

  it('sanity: recycles closure and scope shells across render arenas, sync array callbacks, one-shot promises, and explicit unsubscribes without touching escaping callbacks', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
            function reuseClosures(target?: any, _key?: any, _desc?: any): any {
              if (!target) {
                return () => {};
              }
            }

            class ArenaView {
              label = 'v1';

              @reuseClosures
              getViews(items: string[]): Array<() => string> {
                const out: Array<() => string> = [];
                for (let i = 0; i < items.length; i++) {
                  const item = items[i];
                  out.push(() => this.label + ':' + item);
                }
                return out;
              }

              release(): void {}
            }

            function _main() {
              hs_native_roku(\`hs_closure_pool_drain()\`);

              // 1. Multi-pass render arena + aborted pass: release() returns ALL buffers' closures and scopes to global pool
              const view1 = new ArenaView();
              const handlers1 = view1.getViews(['a', 'b', 'c']);
              const h1Result = handlers1[0]() + ',' + handlers1[2]();
              view1.label = 'v1b';
              const handlers1b = view1.getViews(['d', 'e', 'f']);
              const h1bResult = handlers1b[0]() + ',' + handlers1b[2]();
              // Also verify aborted staging pass still returns all shells on release()
              hs_native_roku(\`hs_closure_arena_begin(view1)\`);
              view1.getViews(['aborted1', 'aborted2']);
              hs_native_roku(\`hs_closure_arena_abort(view1)\`);
              view1.release();

              let afterReleaseClosures = 0;
              let afterReleaseScopes = 0;
              let hitsBeforeView2 = 0;
              let scopeHitsBeforeView2 = 0;
              hs_native_roku(\`
                s1 = hs_closure_pool_stats()
                afterReleaseClosures = s1.closureCount
                afterReleaseScopes = s1.scopeCount
                hitsBeforeView2 = s1.closureHits
                scopeHitsBeforeView2 = s1.scopeHits
              \`);

              const view2 = new ArenaView();
              view2.label = 'v2';
              const handlers2 = view2.getViews(['x', 'y']);
              const h2Result = handlers2[0]() + ',' + handlers2[1]();
              let view2ClosureHits = 0;
              let view2ScopeHits = 0;
              hs_native_roku(\`
                s2 = hs_closure_pool_stats()
                view2ClosureHits = s2.closureHits - hitsBeforeView2
                view2ScopeHits = s2.scopeHits - scopeHitsBeforeView2
              \`);
              view2.release();

              // 2. Synchronous array callbacks recycle inline closures + scopes (and preserve stored predicates)
              hs_native_roku(\`hs_closure_pool_drain()\`);
              const nums = [1, 2, 3, 4, 5];
              const threshold = 3;
              const found = nums.find((n) => n > threshold);
              const hasHigh = nums.some((n) => n > threshold);
              const allPos = nums.every((n) => n > 0);
              const total = nums.reduce((acc, n) => acc + n + threshold, 0);
              const sorted = [3, 1, 2].sort((a, b) => a - b);

              let syncRecycledClosures = 0;
              let syncRecycledScopes = 0;
              let syncHits = 0;
              hs_native_roku(\`
                s3 = hs_closure_pool_stats()
                syncRecycledClosures = s3.closureCount
                syncRecycledScopes = s3.scopeCount
                syncHits = s3.closureHits
              \`);

              // Stored callback must NEVER be recycled by array helpers
              const sharedPred = (n: number) => n === threshold;
              const sharedFind1 = nums.find(sharedPred);
              const sharedSome2 = nums.some(sharedPred);
              const sharedDirect3 = sharedPred(3);

              // Exception inside sync callback still recycles the ephemeral callback
              let threwInFind = false;
              let countBeforeThrow = 0;
              let countAfterThrow = 0;
              hs_native_roku(\`
                hs_closure_pool_drain()
                countBeforeThrow = hs_closure_pool_stats().closureCount
              \`);
              try {
                nums.find((n) => {
                  if (n === 2) {
                    throw new Error('boom-' + threshold);
                  }
                  return false;
                });
              } catch (_e) {
                threwInFind = true;
              }
              hs_native_roku(\`countAfterThrow = hs_closure_pool_stats().closureCount\`);

              // 3. Explicit unsubscribe recycling via hs_closure_mark_owned / hs_closure_recycle_if_owned
              hs_native_roku(\`hs_closure_pool_drain()\`);
              const ownedTag = 'sub';
              const ownedHandler = () => ownedTag;
              const userHandler = () => ownedTag;
              let unsubPoolCount = 0;
              hs_native_roku(\`
                hs_closure_mark_owned(ownedHandler)
                hs_closure_recycle_if_owned(ownedHandler)
                hs_closure_recycle_if_owned(userHandler)
                unsubPoolCount = hs_closure_pool_stats().closureCount
              \`);
              const userStillWorks = userHandler();

              ht_return([
                ht_testResult(h1Result, 'v1:a,v1:c', 'view1 arena handlers work'),
                ht_testResult(h1bResult, 'v1b:d,v1b:f', 'view1 second pass arena handlers work'),
                ht_testResult(afterReleaseClosures >= 6, true, 'view1 release returns both active and previously-wiped arena buffers to global pool'),
                ht_testResult(afterReleaseScopes >= 6, true, 'view1 release returns both buffers arena scopes to global pool'),
                ht_testResult(h2Result, 'v2:x,v2:y', 'view2 arena handlers work using pooled shells'),
                ht_testResult(view2ClosureHits >= 2, true, 'view2 acquires closure shells from global pool'),
                ht_testResult(view2ScopeHits >= 2, true, 'view2 acquires scope shells from global pool'),
                ht_testResult(found, 4, 'sync find works'),
                ht_testResult(hasHigh, true, 'sync some works'),
                ht_testResult(allPos, true, 'sync every works'),
                ht_testResult(total, 30, 'sync reduce works'),
                ht_testResult(sorted.join(','), '1,2,3', 'sync sort works'),
                ht_testResult(syncRecycledClosures >= 1, true, 'sync array callbacks return closure shells to pool'),
                ht_testResult(syncRecycledScopes >= 1, true, 'sync array callbacks return scope shells to pool'),
                ht_testResult(syncHits >= 1, true, 'subsequent sync array callbacks hit global pool'),
                ht_testResult(sharedFind1, 3, 'stored predicate works on first find'),
                ht_testResult(sharedSome2, true, 'stored predicate still works on second array call'),
                ht_testResult(sharedDirect3, true, 'stored predicate still works when invoked directly'),
                ht_testResult(threwInFind, true, 'exception inside sync callback propagates'),
                ht_testResult(countAfterThrow > countBeforeThrow, true, 'sync callback recycles even when callback throws'),
                ht_testResult(unsubPoolCount, 1, 'explicit unsubscribe recycles only owned handler'),
                ht_testResult(userStillWorks, 'sub', 'unmarked user handler is never recycled'),
              ]);
            }
          `
        ),
      ],
      undefined,
      true
    );
  });

  it('sanity: recycles one-shot async Promise reaction callbacks while keeping stored handlers intact', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/promises.ts',
          `export class HsPromise<T> {
            state: string = 'pending';
            value: any = undefined;
            reason: any = undefined;
            onFulfilledCallbacks: Array<(v: any) => void> = [];
            onRejectedCallbacks: Array<(r: any) => void> = [];
            constructor(executor?: (resolve: (v?: T) => void, reject: (r?: any) => void) => void) {
              if (executor) {
                const resolve = this.resolve.bind(this);
                const reject = this.reject.bind(this);
                executor(resolve, reject);
              }
            }
            resolve(value?: T) {
              if (this.state !== 'pending') return;
              this.state = 'fulfilled';
              this.value = value;
              for (const cb of this.onFulfilledCallbacks) cb(value);
              this.onFulfilledCallbacks = [];
              this.onRejectedCallbacks = [];
            }
            reject(reason?: any) {
              if (this.state !== 'pending') return;
              this.state = 'rejected';
              this.reason = reason;
              for (const cb of this.onRejectedCallbacks) cb(reason);
              this.onFulfilledCallbacks = [];
              this.onRejectedCallbacks = [];
            }
            then<R>(onFulfilled?: (v: T) => R, onRejected?: (r: any) => R): HsPromise<R> {
              return new HsPromise<R>((resolve, reject) => {
                const runFulfilled = (v: T) => {
                  try { resolve(onFulfilled ? onFulfilled(v) : (v as any)); } catch (e) { reject(e); }
                };
                const runRejected = (r: any) => {
                  try { if (onRejected) resolve(onRejected(r)); else reject(r); } catch (e) { reject(e); }
                };
                if (this.state === 'fulfilled') runFulfilled(this.value);
                else if (this.state === 'rejected') runRejected(this.reason);
                else {
                  this.onFulfilledCallbacks.push(runFulfilled);
                  this.onRejectedCallbacks.push(runRejected);
                }
              });
            }
            catch(onRejected?: (r: any) => any): HsPromise<any> {
              return this.then(undefined, onRejected);
            }
          }`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
            async function compute(x: number): Promise<number> {
              return x + 1;
            }

            function _main() {
              const state = { inlineOut: 0, storedCount: 0, storedSum: 0 };
              const factor = 10;
              hs_native_roku(\`hs_closure_pool_drain()\`);

              compute(2).then(
                (v) => { state.inlineOut = v * factor; },
                (_err) => { state.inlineOut = -1; }
              );

              const sharedHandler = (v: number) => {
                state.storedCount += 1;
                state.storedSum += v;
              };
              compute(3).then(sharedHandler);
              compute(4).then(sharedHandler);

              ht_asyncDrain();

              let poolClosuresAfter = 0;
              let poolScopesAfter = 0;
              hs_native_roku(\`
                st = hs_closure_pool_stats()
                poolClosuresAfter = st.closureCount
                poolScopesAfter = st.scopeCount
              \`);

              // Stored handler must still work directly after both promises settled
              sharedHandler(100);

              ht_return([
                ht_testResult(state.inlineOut, 30, 'inline promise reaction executed'),
                ht_testResult(poolClosuresAfter >= 2, true, 'both invoked and unused inline one-shot reactions recycled'),
                ht_testResult(poolScopesAfter >= 2, true, 'inline one-shot reaction scopes recycled'),
                ht_testResult(state.storedCount, 3, 'stored reaction handler was never recycled'),
                ht_testResult(state.storedSum, 109, 'stored reaction handler remained callable across promises and direct call'),
              ]);
            }
          `
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { transpileOptions: { deferPromiseCallbacks: true, enableAsyncAwait: true } }
    );
  });

  it('sanity: dev builds throw loudly when invoking or binding a recycled closure (and arena closure after release)', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
            function reuseClosures(target?: any, _key?: any, _desc?: any): any {
              if (!target) {
                return () => {};
              }
            }

            class DevArenaView {
              @reuseClosures
              build(): () => number {
                const k = 42;
                return () => k;
              }
              release(): void {}
            }

            function _main() {
              const val = 5;
              const fn = () => val + 1;
              hs_native_roku(\`hs_closure_recycle(fn)\`);

              let recycledInvokeThrew = false;
              let recycledInvokeMsg = '';
              try {
                fn();
              } catch (e: any) {
                recycledInvokeThrew = true;
                recycledInvokeMsg = (e as Error).message || '';
              }

              let recycledBindThrew = false;
              try {
                fn.bind({});
              } catch (_e) {
                recycledBindThrew = true;
              }

              // Drain the pool and verify invoking a drained recycled closure still throws loudly
              hs_native_roku(\`hs_closure_pool_drain()\`);
              let drainedInvokeThrew = false;
              try {
                fn();
              } catch (_e) {
                drainedInvokeThrew = true;
              }

              // Arena closure invoked after commit or release throws loudly in dev builds
              const v = new DevArenaView();
              const staleHandler = v.build();
              v.release();
              let arenaReleasedThrew = false;
              try {
                staleHandler();
              } catch (_e) {
                arenaReleasedThrew = true;
              }

              ht_return([
                ht_testResult(recycledInvokeThrew, true, 'dev build throws loudly on invoking recycled closure'),
                ht_testResult(recycledInvokeMsg.includes('recycled closure'), true, 'error message identifies recycled closure'),
                ht_testResult(recycledBindThrew, true, 'dev build throws loudly on binding recycled closure'),
                ht_testResult(drainedInvokeThrew, true, 'dev build still throws after pool drain'),
                ht_testResult(arenaReleasedThrew, true, 'dev build throws when invoking released arena closure'),
              ]);
            }
          `
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { buildFlags: { DEV: true } }
    );
  });

  it('sanity: prod builds return undefined instead of throwing when invoking a recycled closure', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
            function _main() {
              const val = 5;
              const fn = () => val + 1;
              hs_native_roku(\`hs_closure_recycle(fn)\`);

              let threw = false;
              let result: any = 'sentinel';
              try {
                result = fn();
              } catch (_e) {
                threw = true;
              }

              ht_return([
                ht_testResult(threw, false, 'prod build does not throw on recycled closure'),
                ht_testResult(result === undefined, true, 'prod build returns undefined on recycled closure'),
              ]);
            }
          `
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { buildFlags: { DEV: false, PROD: true } }
    );
  });

  it('sanity: handles Function-typed receivers, spread args, chained statements, optional short-circuit, and bound shared scopes', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
            function invokeAsFunction(fn: Function, ctx: any, args: number[]): number {
              const a: number = fn.call(ctx, 1, ...args);
              const b: number = fn.apply(ctx, [1, 2, 3]);
              const bound = fn.bind(ctx) as (x: number, y: number, z: number) => number;
              return a + b + bound(1, 2, 3);
            }

            class Recorder {
              last = '';
              record(v: string): void {
                this.last = v;
              }
            }

            function _main() {
              const ctx = { base: 10 };
              const add = (a: number, b: number, c: number) => ctx.base + a + b + c;
              const fnResult = invokeAsFunction(add, ctx, [2, 3]);
              const allArgs: any[] = [ctx, 4, 5, 6];
              // hs:disable-next-line HS-1163
              const spreadAllResult = (add as any).call(...allArgs);

              // Chained statement on .call() result must hoist cleanly
              const rec = new Recorder();
              const getRec = () => rec;
              getRec.call(undefined).record('chained-ok');

              // Optional chaining must short-circuit argument evaluation when receiver is undefined
              const sideEffects = { count: 0 };
              const bump = (): number => {
                sideEffects.count = sideEffects.count + 1;
                return sideEffects.count;
              };
              const missing: ((x: number) => number) | undefined = undefined;
              const optRes = missing?.call(undefined, bump());

              // Recycling a .bind() closure must NOT wipe the original closure's shared captured scope
              const prefix = 'kept';
              const original = (suffix: string) => prefix + ':' + suffix;
              const bound = original.bind({ tag: 't1' });
              const beforeRecycle = bound('a');
              hs_native_roku(\`hs_closure_recycle(bound)\`);
              const originalStillWorks = original.call({ tag: 't2' }, 'b');
              const rebound = original.bind({ tag: 't3' });
              const reboundWorks = rebound('c');

              ht_return([
                ht_testResult(fnResult, 48, 'Function-typed .call(...spread), .apply, and .bind work on slim shells'),
                ht_testResult(spreadAllResult, 25, 'spread of all arguments in .call(...allArgs) works'),
                ht_testResult(rec.last, 'chained-ok', 'chained statement on fn.call(...) result executes'),
                ht_testResult(optRes === undefined, true, 'optional fn?.call returns undefined when nullish'),
                ht_testResult(sideEffects.count, 0, 'optional fn?.call short-circuits side-effecting arguments'),
                ht_testResult(beforeRecycle, 'kept:a', 'bound closure works before recycling'),
                ht_testResult(originalStillWorks, 'kept:b', 'recycling bound closure preserves original closure shared scope'),
                ht_testResult(reboundWorks, 'kept:c', 'rebinding original closure after recycling first bound copy works'),
              ]);
            }
          `
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { buildFlags: { DEV: true } }
    );
  });
});
