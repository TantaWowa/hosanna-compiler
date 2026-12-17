import type { HsConfig } from '../HsConfig';
import { HsTestFile } from '../HsFile';
import type { BenchmarkWorkload, WorkloadRunParams } from './types';

interface MeasureSpec {
  feature: string;
  expected: number;
  callExpr: string;
}

function renderMainEntries(params: WorkloadRunParams, primary: MeasureSpec, subCases: MeasureSpec[]): string {
  const specs = params.mode === 'in-depth' ? [primary, ...subCases] : [primary];
  const lines = specs.map(
    (spec, idx) => `
        const entry_${idx} = ht_benchMeasure(
          '${spec.feature}',
          iterations,
          ${params.warmupRuns},
          ${params.sampleRuns},
          ${spec.expected},
          () => ${spec.callExpr}
        );`,
  );
  const entryNames = specs.map((_, idx) => `entry_${idx}`).join(', ');
  return `
      function _main() {
        const iterations = ${params.iterations};${lines.join('')}
        ht_return([${entryNames}]);
      }`;
}

// ---------------------------------------------------------------------------
// Opt-in 1: Async / await lowering (enableAsyncAwait: true, main-only)
// ---------------------------------------------------------------------------

function expectedAsyncPrimary(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const fast = (i % 11) + 3;
    const seq = (i % 7) + 6;
    total = (total + fast + seq) % 1000003;
  }
  return total;
}

function expectedAsyncFastReturn(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    total = (total + (i % 13) + 3) % 1000003;
  }
  return total;
}

function expectedAsyncSequential(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    total = (total + (i % 11) + 6) % 1000003;
  }
  return total;
}

function expectedAsyncTryFinally(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    total = (total + (i % 9) + 5) % 1000003;
  }
  return (total + n * 3) % 1000003;
}

function getMinimalPromiseFile(): HsTestFile {
  return new HsTestFile(
    'source/promises.ts',
    `
    enum PromiseState {
      Pending = 'pending',
      Fulfilled = 'fulfilled',
      Rejected = 'rejected',
    }

    export class HsPromise<T> {
      static resolve<T>(value?: T | HsPromise<T>): HsPromise<T> {
        if (value instanceof HsPromise) return value;
        return new HsPromise<T>((resolve) => resolve(value as T));
      }

      static reject<T = never>(reason?: any): HsPromise<T> {
        return new HsPromise<T>((_resolve, reject) => reject(reason));
      }

      protected state: PromiseState = PromiseState.Pending;
      protected value: T | undefined = undefined;
      protected reason: any = undefined;
      protected onFulfilledCallbacks: Array<(value: T) => void> = [];
      protected onRejectedCallbacks: Array<(reason: any) => void> = [];

      constructor(
        executor?: (
          resolve: (value: T) => void,
          reject: (reason: any) => void
        ) => void
      ) {
        if (executor) {
          try {
            const resolve = this.resolve.bind(this);
            const reject = this.reject.bind(this);
            executor(resolve, reject);
          } catch (error) {
            this.reject(error);
          }
        }
      }

      resolve(value: T): void {
        if (this.state !== PromiseState.Pending) return;
        this.state = PromiseState.Fulfilled;
        this.value = value;
        for (const callback of this.onFulfilledCallbacks) {
          callback(value);
        }
      }

      reject(reason: any): void {
        if (this.state !== PromiseState.Pending) return;
        this.state = PromiseState.Rejected;
        this.reason = reason;
        for (const callback of this.onRejectedCallbacks) {
          callback(reason);
        }
      }

      then<TResult>(
        onFulfilled?: (value: T) => TResult | HsPromise<TResult>,
        onRejected?: (reason: any) => TResult | HsPromise<TResult>
      ): HsPromise<TResult> {
        return new HsPromise<TResult>((resolve, reject) => {
          const handleFulfilled = (value: T) => {
            try {
              const result = onFulfilled
                ? onFulfilled(value)
                : (value as unknown as TResult);
              if (result instanceof HsPromise) {
                result.then(resolve, reject);
              } else {
                resolve(result);
              }
            } catch (error) {
              reject(error);
            }
          };

          const handleRejected = (reason: any) => {
            try {
              if (onRejected) {
                const result = onRejected(reason);
                if (result instanceof HsPromise) {
                  result.then(resolve, reject);
                } else {
                  resolve(result);
                }
              } else {
                reject(reason);
              }
            } catch (error) {
              reject(error);
            }
          };

          if (this.state === PromiseState.Fulfilled) {
            handleFulfilled(this.value as T);
          } else if (this.state === PromiseState.Rejected) {
            handleRejected(this.reason);
          } else {
            this.onFulfilledCallbacks.push(handleFulfilled);
            this.onRejectedCallbacks.push(handleRejected);
          }
        });
      }

      catch(onRejected?: (reason: any) => T | HsPromise<T>): HsPromise<T> {
        return this.then(undefined, onRejected);
      }

      finally(callback: () => void): HsPromise<T> {
        return this.then(
          (value) => {
            callback();
            return value;
          },
          (reason) => {
            callback();
            throw reason;
          }
        );
      }
    }
    `,
  );
}

export const asyncAwaitWorkload: BenchmarkWorkload = {
  id: 'async-await',
  group: 'opt-in',
  description: 'Opt-in async/await enqueue-and-drain tiers (fast path, sequential await, try/finally)',
  features: [
    'async-await',
    'async-await:fast-return',
    'async-await:sequential-await',
    'async-await:try-finally',
  ],
  canaryIterations: 40,
  inDepthIterations: 160,
  configOverrides: {
    transpileOptions: {
      enableAsyncAwait: true,
    } as HsConfig['transpileOptions'],
  },
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      getMinimalPromiseFile(),
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      import { HsPromise } from './promises';

      function ensurePromiseRuntime(): boolean {
        return HsPromise !== undefined;
      }

      async function fastAdd(v: number): Promise<number> {
        return v + 3;
      }

      async function sequentialAdd(v: number): Promise<number> {
        const a = await fastAdd(v);
        const b = await fastAdd(a);
        return b;
      }

      async function tryFinallyAdd(v: number, counter: { cleanups: number }): Promise<number> {
        let out = 0;
        try {
          const r = await fastAdd(v);
          out = r + 2;
        } finally {
          counter.cleanups = counter.cleanups + 1;
        }
        return out;
      }

      function runAsyncPrimary(n: number): number {
        const acc = { total: 0 };
        for (let i = 0; i < n; i++) {
          fastAdd(i % 11).then((v) => {
            acc.total = (acc.total + v) % 1000003;
          });
          sequentialAdd(i % 7).then((v) => {
            acc.total = (acc.total + v) % 1000003;
          });
        }
        ht_asyncDrain();
        return acc.total;
      }

      function runAsyncFastReturn(n: number): number {
        const acc = { total: 0 };
        for (let i = 0; i < n; i++) {
          fastAdd(i % 13).then((v) => {
            acc.total = (acc.total + v) % 1000003;
          });
        }
        ht_asyncDrain();
        return acc.total;
      }

      function runAsyncSequential(n: number): number {
        const acc = { total: 0 };
        for (let i = 0; i < n; i++) {
          sequentialAdd(i % 11).then((v) => {
            acc.total = (acc.total + v) % 1000003;
          });
        }
        ht_asyncDrain();
        return acc.total;
      }

      function runAsyncTryFinally(n: number): number {
        const acc = { total: 0 };
        const counter = { cleanups: 0 };
        for (let i = 0; i < n; i++) {
          tryFinallyAdd(i % 9, counter).then((v) => {
            acc.total = (acc.total + v) % 1000003;
          });
        }
        ht_asyncDrain();
        return (acc.total + counter.cleanups * 3) % 1000003;
      }
      ${renderMainEntries(
        params,
        { feature: 'async-await', expected: expectedAsyncPrimary(n), callExpr: 'runAsyncPrimary(iterations)' },
        [
          { feature: 'async-await:fast-return', expected: expectedAsyncFastReturn(n), callExpr: 'runAsyncFastReturn(iterations)' },
          { feature: 'async-await:sequential-await', expected: expectedAsyncSequential(n), callExpr: 'runAsyncSequential(iterations)' },
          { feature: 'async-await:try-finally', expected: expectedAsyncTryFinally(n), callExpr: 'runAsyncTryFinally(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// Opt-in 2: Reference-identity strict object equality (strictObjectEquality: true)
// ---------------------------------------------------------------------------

function expectedStrictObjPrimary(n: number): number {
  let score = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 4;
    // objA === objA (+3), objA !== objB (+5), arrA === arrA (+2), arrA !== arrB (+7)
    score += 3 + 5 + 2 + 7;
    // union check: m===0 -> same obj (+4), m===1 -> distinct equal obj (+1 via !==), m===2 -> 'tag' (+4), m===3 -> 42 (+1 via !==)
    if (m === 0 || m === 2) {
      score += 4;
    } else {
      score += 1;
    }
  }
  return score % 1000003;
}

function expectedStrictObjRef(n: number): number {
  let score = 0;
  for (let i = 0; i < n; i++) {
    // objA === sameRef (+3), objA === objB (false), objA !== objB (+5), recA === recA (+2), recA !== recB (+4)
    score += 3 + 5 + 2 + 4;
  }
  return score % 1000003;
}

function expectedStrictArrRef(n: number): number {
  let score = 0;
  for (let i = 0; i < n; i++) {
    // arrA === sameArr (+3), arrA === arrB (false), arrA !== arrB (+6)
    score += 3 + 6;
  }
  return score % 1000003;
}

function expectedStrictUnionMixed(n: number): number {
  let score = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 4;
    if (m === 0) score += 5; // objA === objA
    if (m === 1) score += 2; // objB !== objA
    if (m === 2) score += 7; // 'ok' === 'ok'
    if (m === 3) score += 3; // 99 !== 'ok'
  }
  return score % 1000003;
}

export const strictObjectEqualityWorkload: BenchmarkWorkload = {
  id: 'strict-object-equality',
  group: 'opt-in',
  description: 'Opt-in reference-identity strict equality (strictObjectEquality: true)',
  features: [
    'strict-object-equality',
    'strict-object-equality:object-ref',
    'strict-object-equality:array-ref',
    'strict-object-equality:union-mixed',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  configOverrides: {
    transpileOptions: {
      strictObjectEquality: true,
    } as HsConfig['transpileOptions'],
  },
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      interface Box {
        x: number;
        y: number;
      }

      function compareStrictUnion(
        left: string | number | Box | undefined,
        right: string | number | Box | undefined
      ): number {
        if (left === right) {
          return 4;
        }
        if (left !== right) {
          return 1;
        }
        return 0;
      }

      function runStrictObjPrimary(n: number): number {
        const objA: Box = { x: 1, y: 2 };
        const objB: Box = { x: 1, y: 2 };
        const objSame: Box = objA;
        const arrA = [1, 2, 3];
        const arrB = [1, 2, 3];
        const arrSame = arrA;
        let score = 0;
        for (let i = 0; i < n; i++) {
          const m = i % 4;
          if (objA === objSame) score = score + 3;
          if (objA === objB) score = score + 100;
          if (objA !== objB) score = score + 5;
          if (arrA === arrSame) score = score + 2;
          if (arrA === arrB) score = score + 100;
          if (arrA !== arrB) score = score + 7;
          const uLeft: string | number | Box | undefined =
            m === 0 ? objA : m === 1 ? objB : m === 2 ? 'tag' : 42;
          const uRight: string | number | Box | undefined =
            m === 0 ? objSame : m === 1 ? objA : m === 2 ? 'tag' : 'tag';
          score = score + compareStrictUnion(uLeft, uRight);
        }
        return score % 1000003;
      }

      function runStrictObjRef(n: number): number {
        const objA: Box = { x: 1, y: 2 };
        const objB: Box = { x: 1, y: 2 };
        const objSame: Box = objA;
        const recA: Record<string, number> = { a: 1, b: 2 };
        const recB: Record<string, number> = { a: 1, b: 2 };
        const recSame: Record<string, number> = recA;
        let score = 0;
        for (let i = 0; i < n; i++) {
          if (objA === objSame) score = score + 3;
          if (objA === objB) score = score + 100;
          if (objA !== objB) score = score + 5;
          if (recA === recSame) score = score + 2;
          if (recA === recB) score = score + 100;
          if (recA !== recB) score = score + 4;
        }
        return score % 1000003;
      }

      function runStrictArrRef(n: number): number {
        const arrA = [10, 20, 30];
        const arrB = [10, 20, 30];
        const arrSame = arrA;
        let score = 0;
        for (let i = 0; i < n; i++) {
          if (arrA === arrSame) score = score + 3;
          if (arrA === arrB) score = score + 100;
          if (arrA !== arrB) score = score + 6;
        }
        return score % 1000003;
      }

      function runStrictUnionMixed(n: number): number {
        const objA: Box = { x: 5, y: 6 };
        const objB: Box = { x: 5, y: 6 };
        const targetObj: string | number | Box = objA;
        const targetStr: string | number | Box = 'ok';
        let score = 0;
        for (let i = 0; i < n; i++) {
          const m = i % 4;
          const val: string | number | Box =
            m === 0 ? objA : m === 1 ? objB : m === 2 ? 'ok' : 99;
          if (m === 0 && val === targetObj) score = score + 5;
          if (m === 1 && val !== targetObj) score = score + 2;
          if (m === 2 && val === targetStr) score = score + 7;
          if (m === 3 && val !== targetStr) score = score + 3;
        }
        return score % 1000003;
      }
      ${renderMainEntries(
        params,
        { feature: 'strict-object-equality', expected: expectedStrictObjPrimary(n), callExpr: 'runStrictObjPrimary(iterations)' },
        [
          { feature: 'strict-object-equality:object-ref', expected: expectedStrictObjRef(n), callExpr: 'runStrictObjRef(iterations)' },
          { feature: 'strict-object-equality:array-ref', expected: expectedStrictArrRef(n), callExpr: 'runStrictArrRef(iterations)' },
          { feature: 'strict-object-equality:union-mixed', expected: expectedStrictUnionMixed(n), callExpr: 'runStrictUnionMixed(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

export const OPT_IN_WORKLOADS: BenchmarkWorkload[] = [
  asyncAwaitWorkload,
  strictObjectEqualityWorkload,
];
