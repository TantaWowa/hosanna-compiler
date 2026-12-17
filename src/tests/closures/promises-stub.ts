// Define the ITickable interface for any object that needs ticking
export interface ITickable extends IHsIdentifiable {
  _tick(delta: number): void;
}
export interface IHsIdentifiable {
  id: string;
}


// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface ISGROMessagePort extends ISGIMessagePort { }

export interface ISGIMessagePort {
  GetMessage(): any;
  PeekMessage(): any;
  WaitMessage(timeout: number): any;
}

export class TimerService implements ITickable {
  id: string;
  private tickables: ITickable[] = [];

  registerTickable(tickable: ITickable) {
    this.tickables.push(tickable);
  }

  unregisterTickable(tickable: ITickable) {
    this.tickables = this.tickables.filter((t) => t !== tickable);
  }

  _tick(delta: number) {
    for (const tickable of this.tickables) {
      tickable._tick(delta);
    }
  }
}

enum PromiseState {
  Pending = 'pending',
  Fulfilled = 'fulfilled',
  Rejected = 'rejected',
}

let promiseId = 0;

export class HsPromise<T> {
  static resolve<T>(value?: T | HsPromise<T>): HsPromise<T> {
    if (value instanceof HsPromise) return value;
    return new HsPromise<T>((resolve) => resolve(value as T));
  }

  static reject<T = never>(reason?: any): HsPromise<T> {
    return new HsPromise<T>((resolve, reject) => reject(reason));
  }

  protected state: PromiseState = PromiseState.Pending;
  protected value: T | null = null;
  protected reason: any = null;
  protected onFulfilledCallbacks: Array<(value: T) => void> = [];
  protected onRejectedCallbacks: Array<(reason: any) => void> = [];

  constructor(
    executor?: (
      resolve: (value: T) => void,
      reject: (reason: any) => void
    ) => void
  ) {
    console.info('IN PROMISE');
    console.info('EXECUTOR2 IS ', JSON.stringify(executor)); // Commented out - logging closure object causes stack overflow in BrightScript
    if (executor) {
      console.info('HAD EXECUTOR');
      try {
        console.info('TRYING TO EXECUTE');
        const resolve = this.resolve.bind(this);
        const reject = this.reject.bind(this);
        executor(resolve, reject);
        // executor(this.resolve.bind(this), this.reject.bind(this));
      } catch (error) {
        console.trace(error)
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
        handleFulfilled(this.value!);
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

  finally(callback: () => void) {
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

export class PortPromise<T> extends HsPromise<T> implements ITickable {
  protected port: ISGROMessagePort;

  id = '';

  timerService = new TimerService();

  constructor(port: ISGROMessagePort) {
    // Call super with an executor that does not use `this`
    super();
    promiseId++;
    this.id = `PortPromise-${promiseId}`
    this.port = port;
    this.timerService.registerTickable(this);
  }

  // Use `internalResolve` to resolve the promise when needed
  _tick() {
    const message = this.port.GetMessage();
    if (message) {
      this.timerService.unregisterTickable(this); // Stop ticking once resolved
      this.resolve(message);
    }
  }
}

// Helper function for creating a PortPromise
export function createPortPromise<T>(port: ISGROMessagePort): PortPromise<T> {
  return new PortPromise(port);
}

/**
 * Runs an array of tasks in parallel and resolves when all tasks are complete.
 * If any task fails, the entire operation is rejected.
 *
 * @param tasks - An array of functions that return a `HsPromise<any>`.
 * @returns A `HsPromise<void>` that resolves when all tasks are complete, or rejects if any task fails.
 */
export function runInParallel(
  tasks: (() => HsPromise<any>)[]
): HsPromise<void> {
  return new HsPromise<void>((resolve, reject) => {
    if (tasks.length === 0) {
      resolve();
      return;
    }
    const completedTaskCounter = {
      completedTasks: 0
    };
    const totalTasks = tasks.length;
    const results: any[] = [];

    for (const [index, task] of tasks.entries()) {
      console.info('running parallel tasks');
      task()
        .then((result) => {
          results[index] = result; // Store results if needed
          completedTaskCounter.completedTasks += 1;
          if (completedTaskCounter.completedTasks === totalTasks) {
            resolve(); // Resolve once all tasks are complete
          }
        })
        .catch(reject); // If any task fails, reject the entire parallel operation
    }
  });
}

/**
 * Runs an array of tasks sequentially, ensuring that each task starts only after the previous one has completed.
 *
 * @param tasks - An array of functions that return a `HsPromise`. Each function represents a task to be executed.
 * @returns A `HsPromise` that resolves when all tasks have been completed sequentially.
 */
export function runSequentially(
  tasks: Array<() => HsPromise<any>>
): HsPromise<void> {
  return tasks.reduce((promiseChain, currentTask) => {
    console.info('runnign next sequential task');
    return promiseChain.then(() => currentTask());
  }, new HsPromise<void>((resolve) => resolve())); // Start with a resolved promise to chain sequentially
}
