import { describe, it } from 'vitest'
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, 'promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

describe('promises', async () => {
  it('preserves Error identity and classification through a rejected promise chain', async () => {
    await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { HsPromise } from './promises';
        function _main() {
          const result = { isError: false, message: '', code: '', retryable: true };
          new HsPromise<boolean>(resolve => resolve(true)).then(() => {
            throw new Error('UNAUTHORIZED');
          }).then(undefined, error => {
            result.isError = error instanceof Error;
            result.message = (error as Error).message;
            result.code = error instanceof Error && error.message === 'UNAUTHORIZED' ? 'unauthorized' : 'unavailable';
            result.retryable = !(error instanceof Error && error.message === 'UNAUTHORIZED');
          });
          ht_return([
            ht_testResult(result.isError, true, 'rejected Error identity'),
            ht_testResult(result.message, 'UNAUTHORIZED', 'rejection message preserved'),
            ht_testResult(result.code, 'unauthorized', 'error classification'),
            ht_testResult(result.retryable, false, 'classification remains non-retryable'),
          ]);
        }
      `),
    ]);
  });

  it('ensures executor function argument transpiles to .call()', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        import { Executor } from './Executor';

        function _main() {
          const executor = new Executor();

          executor.execute((resolve) => {
            console.info('Executing function', resolve);
            resolve('Done');
          });

          ht_return([ht_testResult(true, true, "Executor function call transpiled correctly")]);
        }
        `
      ),
      new HsTestFile(
        'source/Executor.ts',
        `
        export class Executor {
          execute(callback: (resolve: (value: string) => void) => void) {
            const resolve = (value: string) => console.info('Resolved:', value);
            callback(resolve);
          }
        }
        `
      ),
    ]);
  });

  it('ensures executor function argument transpiles to .call() and updates capturedResult', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        import { Executor } from './Executor';

        function _main() {
          const executor = new Executor();
          let v = {capturedResult: "Not Set"};

          executor.execute((resolve) => {
            console.info('Executing function', resolve);
            resolve('Done');
          });

          executor.execute((resolve) => {
            const localValue = "Final Result";
            resolve(localValue); // Passes a local variable through resolve
          }, (value) => {
            v.capturedResult = value; // ✅ Store the resolved value
          });

          ht_return([
            ht_testResult(v.capturedResult, "Final Result", "Captured correct resolved value"),
            ht_testResult(true, true, "Executor function call transpiled correctly")
          ]);
        }
        `
      ),
      new HsTestFile(
        'source/Executor.ts',
        `
        export class Executor {
          execute(
            callback: (resolve: (value: string) => void) => void,
            captureCallback?: (value: string) => void // ✅ Callback to capture resolved value
          ) {
            let a = { result: "Not Resolved" }; // Local variable to capture resolve call

            const resolve = (value: string) => {
              a.result = value; // Store resolved value
              console.info('Resolved:', value);
              if (captureCallback) captureCallback(value); // ✅ Notify caller
            };

            callback(resolve);
            return a.result; // Ensure the resolved value is accessible
          }
        }
        `
      ),
    ]);
  });

  it(`handles parallel promises`, async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { runInParallel, task1, task2, HsPromise } from './funcs';

        function _main() {
        const t1 = task1;
        const t2 = task2;
          const tasks = [task1, task2];

          let token = { isComplete: false };
          const promise: HsPromise<void> = runInParallel(tasks);

          console.info('AAAA ');

          promise.then(() => {
            console.info('Promise resolved!');
            token.isComplete = true;
          });

          console.info('BBBB ');

          ht_return([
            ht_testResult(token.isComplete, false, 'All tasks completed')
          ]);
        }
        `),
      new HsTestFile('source/funcs.ts',
        `
        export function task1() { return 1; }
        export function task2() { return 2; }

        export function runInParallel(tasks: Array<() => number>): HsPromise<void> {
          console.info('TASKS ARE ', tasks);

          return new HsPromise<void>((resolve) => {
            for (let i = 0; i < tasks.length; i++) {
              let result = tasks[i]();  // Ensures closure calls are properly handled
              console.info('Task', i, 'result:', result);
            }
            resolve();
          });
        }

        export class HsPromise<T> {
        private onResolve?: (value: T) => void;
        private value?: T;

        constructor(executor: (resolve: (value: T) => void) => void) {
          console.info('>>> executor', executor);
          const resolve = (val: T) => {
            this.value = val;
            if (this.onResolve) {
              this.onResolve(val);
            }
          };
          executor(resolve); // Call executor with the resolve function
        }

        then(callback: (value: T) => void): void {
          if (this.value !== undefined) {
            callback(this.value);
          } else {
            this.onResolve = callback;
          }
        }
      }
        `
      )
    ]);
  });

  it(`handles function array invocation`, async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { task1, task2 } from './funcs';

        function _main() {
          const tasks = [task1, task2];
          const result0 = tasks[0]();
          const result1 = tasks[1]();
          // console.info('Task 0 result:', result0);
          // console.info('Task 1 result:', result1);
          ht_return([
            ht_testResult(result0, 1),
            ht_testResult(result1, 2)
          ]);
        }
        `),
      new HsTestFile('source/funcs.ts',
        `
        export function task1() { return 1; }
        export function task2() { return 2; }
        `)
    ]);
  });

  it('calls module function assigned via ternary without .call()', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { func1, func2 } from './module';

        function _main() {
          const useFirst = true;
          const foo = useFirst ? func1 : func2;
          const result = foo(5);

          ht_return([
            ht_testResult(result, 10, 'func1(5) should return 10'),
          ]);
        }
        `),
      new HsTestFile('source/module.ts',
        `
        export function func1(x: number): number {
          return x * 2;
        }

        export function func2(x: number): number {
          return x + 3;
        }
        `),
    ]);
  });

  it('calls .exec() on class instance returned from module function assigned via ternary', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { createExecutor1, createExecutor2 } from './module';

        function _main() {
          const useFirst = true;
          const foo = useFirst ? createExecutor1 : createExecutor2;
          const executor = foo();
          const result = executor.exec(7);

          ht_return([
            ht_testResult(result, 14, 'executor1.exec(7) should return 14'),
          ]);
        }
        `),
      new HsTestFile('source/module.ts',
        `
        export class Executor1 {
          exec(value: number): number {
            return value * 2;
          }
        }

        export class Executor2 {
          exec(value: number): number {
            return value + 5;
          }
        }

        export function createExecutor1(): Executor1 {
          return new Executor1();
        }

        export function createExecutor2(): Executor2 {
          return new Executor2();
        }
        `),
    ]);
  });

  it('reproduces bug: Promise-returning function assigned via ternary then called with .then()', async () => {
    await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { runInParallel, runSequentially, HsPromise } from './promises';

        function _main() {
          const mode: 'parallel' | 'sequential' = 'parallel';
          const tasks: Array<() => HsPromise<number>> = [
            () => new HsPromise<number>((resolve) => resolve(1)),
            () => new HsPromise<number>((resolve) => resolve(2))
          ];

          const runner = mode === 'parallel' ? runInParallel : runSequentially;
          // This should be: runner(tasks).then(...)
          // But bug generates: runner.call(invalid, [tasks]).then(...)
          return runner(tasks).then(() => {
            const state = { completed: true };
            ht_return([
              ht_testResult(state.completed, true, 'Promise should complete'),
            ]);
          });
        }
        `),
    ]);
  });

  /**
   * Reproduces: default param not captured in closure when outer arrow has expression body.
   * Pattern: reportWatchProgress(onDisappear=false) with runInParallel([() => promise.then(() => if(onDisappear)...)]).
   * The outer arrow body is an expression (no braces), so walkForNestedClosures misses the .then() callback
   * and onDisappear is never added to hsScope. getValue("onDisappear") returns invalid, causing crash.
   * Run: npx vitest --run --testNamePattern="default param in closure - arrow with expression body"
   */
  it('default param in closure - arrow with expression body must capture onDisappear for nested .then() callback', async () => {
    await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { HsPromise, runInParallel } from './promises';

        class C {
          run(onDisappear: boolean = false): HsPromise<number> {
            return runInParallel([
              () => new HsPromise<number>((r) => { r(1); }).then((): number => {
                if (onDisappear) {
                  return 2;
                }
                return 1;
              })
            ]).then((): number => 1);
          }
        }
        function _main() {
          return new C().run().then((value: number) => {
            ht_return([ht_testResult(value, 1, 'onDisappear=false when called with no args')]);
          });
        }
        `),
    ]);
  });

  it('default param in class method closure passed to runInParallel .then() callback', async () => {
    await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { HsPromise, runInParallel } from './promises';

        class Reporter {
          report(onDisappear: boolean = false): HsPromise<number> {
            return runInParallel([
              () => new HsPromise<number>((resolve) => { resolve(1); })
                .then((): number => {
                  if (onDisappear) {
                    return 2;
                  }
                  return 1;
                })
            ]).then((): number => 1);
          }
        }

        function _main() {
          const reporter = new Reporter();
          return reporter.report().then((value: number) => {
            ht_return([ht_testResult(value, 1, 'onDisappear=false when called with no args')]);
          });
        }
        `),
    ]);
  });

});

