import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Async & Promises', async () => {

  it('sanity: promise functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', `
export enum PromiseState {
  Pending = 'pending',
  Fulfilled = 'fulfilled',
  Rejected = 'rejected',
}

export class HsPromise<T> {
  protected state: PromiseState = PromiseState.Pending;
  protected value: T | null = null;
  protected reason: any = null;
  protected onFulfilledCallbacks: Array<(value: T) => void> = [];
  protected onRejectedCallbacks: Array<(reason: any) => void> = [];

  constructor(
    executor?: (resolve: (value: T) => void, reject: (reason: any) => void) => void
  ) {
    console.info('IN PROMISE');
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

  reject(reason: any) {
    if (this.state !== PromiseState.Pending) return;
    this.state = PromiseState.Rejected;
    this.reason = reason;
    for (const callback of this.onRejectedCallbacks) {
      callback(reason);
    }
  }

  then(onFulfilled?: (value: T) => void, onRejected?: (reason: any) => void) {
    if (this.state === PromiseState.Fulfilled && onFulfilled) {
      onFulfilled(this.value!);
    } else if (this.state === PromiseState.Rejected && onRejected) {
      onRejected(this.reason);
    } else {
      if (onFulfilled) {
        this.onFulfilledCallbacks.push(onFulfilled);
      }
      if (onRejected) {
        this.onRejectedCallbacks.push(onRejected);
      }
    }
    return this;
  }

  catch(onRejected?: (reason: any) => void) {
    return this.then(undefined, onRejected);
  }
}
      `),
      new HsTestFile('source/main.ts', `
import { HsPromise } from './promises';

// hs:no-module
function _main(){
  // Scenario 1: Basic promise creation and resolution
  const cap = 42;
  const resultContainer = { value: 0 };

  const onResolve = (value: number) => {
    console.info('Promise resolved with:', value);
    resultContainer.value = value;
  };

  const myPromise = new HsPromise<number>((resolve, reject) => {
    console.info('Executing promise executor');
    resolve(cap);
  }).then(onResolve);

  // Scenario 2: Promise with closure capture
  const captured = 2;
  const closureContainer = { result: 0 };

  const closurePromise = new HsPromise<number>((resolve) => {
    const runner = (value: number) => {
      closureContainer.result = value + captured;
      resolve(closureContainer.result);
    };
    runner(10);
  });

  // Scenario 3: Promise chaining
  const chainContainer = { value: 0 };
  const chainedPromise = new HsPromise<number>((resolve) => {
    resolve(5);
  }).then((value) => {
    chainContainer.value = value * 2;
    return chainContainer.value;
  });

  ht_return([
    ht_testResult(resultContainer.value, 42),
    ht_testResult(closureContainer.result, 12),
    ht_testResult(chainContainer.value, 10)
  ]);
}
      `)
    ]);
  });

  it('sanity: promise error handling', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', `
export enum PromiseState {
  Pending = 'pending',
  Fulfilled = 'fulfilled',
  Rejected = 'rejected',
}

export class HsPromise<T> {
  protected state: PromiseState = PromiseState.Pending;
  protected value: T | null = null;
  protected reason: any = null;
  protected onFulfilledCallbacks: Array<(value: T) => void> = [];
  protected onRejectedCallbacks: Array<(reason: any) => void> = [];

  constructor(
    executor?: (resolve: (value: T) => void, reject: (reason: any) => void) => void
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

  reject(reason: any) {
    if (this.state !== PromiseState.Pending) return;
    this.state = PromiseState.Rejected;
    this.reason = reason;
    for (const callback of this.onRejectedCallbacks) {
      callback(reason);
    }
  }

  then(onFulfilled?: (value: T) => void) {
    if (this.state === PromiseState.Fulfilled && onFulfilled) {
      onFulfilled(this.value!);
    } else if (onFulfilled) {
      this.onFulfilledCallbacks.push(onFulfilled);
    }
    return this;
  }

  catch(onRejected?: (reason: any) => void) {
    if (this.state === PromiseState.Rejected && onRejected) {
      onRejected(this.reason);
    } else if (onRejected) {
      this.onRejectedCallbacks.push(onRejected);
    }
    return this;
  }
}
      `),
      new HsTestFile('source/main.ts', `
import { HsPromise } from './promises';

// hs:no-module
function _main(){
  // Scenario 1: Promise rejection and catch
  const errorContainer = { error: null, executed: false };

  const failingPromise = new HsPromise<number>((resolve, reject) => {
    reject("Test error");
  }).catch((reason) => {
    errorContainer.error = reason;
    errorContainer.executed = true;
  });

  // Scenario 2: Exception in executor
  const executorContainer = { error: undefined as Error | undefined, executed: false };

  const throwingPromise = new HsPromise<number>((resolve, reject) => {
    throw "Executor error";
  }).catch((reason) => {
    executorContainer.error = reason;
    executorContainer.executed = true;
  });

  ht_return([
    ht_testResult(errorContainer.error, "Test error"),
    ht_testResult(errorContainer.executed, true),
    ht_testResult(executorContainer.error?.message, "Executor error"),
    ht_testResult(executorContainer.executed, true)
  ]);
}
      `)
    ]);
  });
});