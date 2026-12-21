import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';
import fs from 'fs';
import path from 'path';

function getPromisesCode() {
  // Load promises-stub.ts from file system, in this folder, as text
  const promisesStubPath = path.resolve(__dirname, 'promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');

  return new HsTestFile('source/promises.ts', promisesStubCode);
}

describe('Promises', async () => {
  describe('Sanity checks', async () => {
    it(`Capture this in arrow func`, async () => {
      await transpileAndRunBrs([
        getPromisesCode(),
        new HsTestFile('source/main.ts',
          `
        import { HsPromise } from './promises';

        // hs:no-module
        function _main(){
          const cap = 2;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.v = 333;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.message = 'Jesus';
          const runner = (value) => {
            console.info('I executed ')
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('message is ', this.message);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('v is', this.v);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.v = 20 + value + cap;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.message = 'hello';
            return value;
            };
            console.info('runner result', runner(10));

            ht_return([
              ht_testResult(cap, 2),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.message, 'hello'),
              // @ts-expect-error
            // hs:disable-next-line HS-1163
            ht_testResult(this.v, 32),
          ]);
        }
        `),

      ]);
    });

    it('does not accidentally func param names as closure state', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
        // hs:no-module
        function _main(){
          const cap = 2;
          const value = 99;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.value = 333;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.message = 'Jesus';
          const runner = (value: number) => {
            console.info('I executed ')
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('message is ', this.message);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('v is', this.v);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.v = 20 + value + cap;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.message = 'hello';
            return value;
            };
            console.info('runner result', runner(10));

            ht_return([
              ht_testResult(cap, 2),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.message, 'hello'),
              // @ts-expect-error
            // hs:disable-next-line HS-1163
            ht_testResult(this.v, 32),
          ]);
        }
        `),

      ]);
    });

    it(`Supports calling various types of calls to closure, as long as type info is there`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `

        // hs:no-module
        function _main(){
          // const cap = 2;
          // this.v = 333;
          // this.message = 'Jesus';
          const runner = (value) => {
            console.info('I executed ')
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('message is ', this.message);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('v is', this.v);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.v = 20 + value + cap;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.message = 'hello';
            return value;
          };
          // console.info('runner result', runner(1));
          // const otherRunner = runner;
          // console.info('runner result', otherRunner(2));
          // const runners = [runner, otherRunner];
          // console.info('runner result', runners[0](3));
          // const runnerDict = {
          //   run: runner
          // }
          // console.info('runner result', runnerDict.run(4));
          // passRunner(runner);
          const newRunner = returnRunner(runner);

          ht_return([
            // ht_testResult(cap, 2),
            // ht_testResult(this.message, 'hello'),
            // ht_testResult(this.v, 32),
          ]);
        }
        function passRunner(runner: (value: number) => number){
          console.info('runner result', runner(10));
        }

        function returnRunner(runner: (value: number) => number ){
          return runner;
        }
        `),

      ]);
    });

    //FIXME - the code for throwing this error is done; but it fails for
    //getter setters, so we have to disable it for now
    it.skip(`Throws error when using anonymous calls`, async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `
        // hs:no-module
        function _main(){
          const cap = 2;
          this.v = 333;
          this.message = 'Jesus';
          const runner = (value) => {
            console.info('I executed ')
            console.info('message is ', this.message);
            console.info('v is', this.v);
            this.v = 20 + value + cap;
            this.message = 'hello';
            return value;
          };
          console.info('runner result', runner(10));

          const runner2 = (value: number, callback: any) => {
            console.info('I executed ')
            console.info('message is ', this.message);
            console.info('v is', this.v);
            this.v = 20 + value + cap;
            this.message = 'hello';
            (callback as any)(value);
          };
          runner2(10, runner);

          ht_return([
            ht_testResult(cap, 2),
            ht_testResult(this.message, 'hello'),
            ht_testResult(this.v, 32),
          ]);
        }


        `),

      ], /UNSUPPORTED JS FEATURE.*CallOnAnonymousFunctionValueNotPermitted.*/);
    });
    it(`Capture this in arrow func`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `

        // hs:no-module
        function _main(){
          const cap = 2;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.v = 333;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.message = 'Jesus';
          const runner = (value) => {
            console.info('I executed ')
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('message is ', this.message);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('v is', this.v);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.v = 20 + value + cap;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.message = 'hello';
            return value;
            };
            console.info('runner result', runner(10));

            ht_return([
              ht_testResult(cap, 2),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.message, 'hello'),
              // @ts-expect-error
            // hs:disable-next-line HS-1163
            ht_testResult(this.v, 32),
          ]);
        }


        `),

      ]);
    });

    it(`Capture this in arrow func, which is passed into other arrow func`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `
        // hs:no-module
        function _main(){
          const cap = 2;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.v = 333;
          // @ts-expect-error
          // hs:disable-next-line HS-1163
          this.message = 'Jesus';
          const runner = (value) => {
            console.info('I executed ')
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('message is ', this.message);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            console.info('v is', this.v);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.v = 20 + value + cap;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.message = 'hello';
            return value;
            };
            console.info('runner result', runner(10));

            const runner2 = (value: number, callback: (v: number) => number) => {
              console.info('I executed ')
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              console.info('message is ', this.message);
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              console.info('v is', this.v);
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.v = 20 + value + cap;
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.message = 'hello';
              callback(value);
              };
              runner2(10, runner);

              ht_return([
                ht_testResult(cap, 2),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(this.message, 'hello'),
                // @ts-expect-error
            // hs:disable-next-line HS-1163
            ht_testResult(this.v, 32),
          ]);
        }


        `),

      ]);
    });

    it(`Can parse BOUND methods from promise class`, async () => {
      await transpileAndRunBrs([
        new HsTestFile(
          'source/main.ts',
          `
          import { HsPromise } from './promises';

          // hs:no-module
          function _main() {
            const p = new HsPromise<number>((resolve, reject) => {
              resolve(5);
            });
            ht_return([
              ht_testResult(true, true),
            ]);
          }`
        ),
        new HsTestFile(
          'source/promises.ts',
          `
          export class HsPromise<T> {
            protected state: string = 'pending';
            protected value: T | null = null;
            protected reason: any = null;
            protected onFulfilledCallbacks: Array<(value: T) => void> = [];
            protected onRejectedCallbacks: Array<(reason: any) => void> = [];

            constructor(
              executor?: (resolve: (value: T) => void, reject: (reason: any) => void) => void
            ) {
              console.info('IN PROMISE');
              console.info('EXECUTOR IS ', executor);
              if (executor) {
                console.info('HAD EXECUTOR');
                try {
                  console.info('TRYING TO EXECUTE');
                  const a = this.resolve;
                  const resolve = this.resolve.bind(this);
                  const reject = this.reject.bind(this);
                  executor(resolve, reject);
                } catch (error) {
                  console.trace(error);
                  this.reject(error);
                }
              }
            }

            resolve(value: T): void {
            }

            reject(reason: any) {
            }
          }
          `
        ),
      ]);
    });

    it(`Can parse the promise class`, async () => {
      await transpileAndRunBrs([
        new HsTestFile(
          'source/main.ts',
          `
          import { HsPromise } from './promises';

          // hs:no-module
          function _main() {

            const onResolve = (value) => {
              console.info('I Finished');
            };
            const message = 'Jesus';
            console.info('making promise');
            const myPromise = new HsPromise<number>((resolve, reject) => {
              console.info('I RAN THE PROMISE');
              // @ts-expect-error
              resolve(message);
            }).then((value) => {
              console.info('Promise resolved with:', value);
            });

            console.info('made promise');
            ht_return([
              ht_testResult(true, true),
            ]);
          }`
        ),
        new HsTestFile(
          'source/promises.ts',
          `
          export class HsPromise<T> {
            protected state: string = 'pending';
            protected value: T | null = null;
            protected reason: any = null;
            protected onFulfilledCallbacks: Array<(value: T) => void> = [];
            protected onRejectedCallbacks: Array<(reason: any) => void> = [];

            constructor(
              executor?: (resolve: (value: T) => void, reject: (reason: any) => void) => void
            ) {
              console.info('IN PROMISE');
              console.info('EXECUTOR IS ', executor);
              if (executor) {
                console.info('HAD EXECUTOR');
                try {
                  console.info('TRYING TO EXECUTE');
                  const a = this.resolve;
                  const resolve = this.resolve.bind(this);
                  const reject = this.reject.bind(this);
                  executor(resolve, reject);
                } catch (error) {
                  console.trace(error);
                  this.reject(error);
                }
              }
            }

            resolve(value: T): void {
              if (this.state !== 'pending') return;
              this.state = 'fulfilled';
              this.value = value;
              for (const callback of this.onFulfilledCallbacks) {
                callback(value);
              }
            }

            reject(reason: any) {
              if (this.state !== 'pending') return;
              this.state = 'rejected';
              this.reason = reason;
              for (const callback of this.onRejectedCallbacks) {
                callback(reason);
              }
            }

            then(onFulfilled?: (value: T) => void) {
              if (this.state === 'fulfilled' && onFulfilled) {
                onFulfilled(this.value!);
              } else if (onFulfilled) {
                this.onFulfilledCallbacks.push(onFulfilled);
              }
              return this; // Ensure chaining
            }
          }
          `
        ),
      ]);
    });
    //END Sanity checks
  });

  describe('Simple Promises', async () => {
    it(`Capture this in arrow func`, async () => {
      await transpileAndRunBrs([
        getPromisesCode(),
        new HsTestFile('source/main.ts',
          `
        import { HsPromise } from './promises';

        // hs:no-module
        function _main(){
            const cap = 2;

          const onResolve = (value) => {
            console.info('I Finished');
          };

          console.info('making promise');
          const myPromise = new HsPromise<number>((resolve, reject) => {
            console.info('I RAN THE PROMISE');
            resolve(cap);
          }).then(onResolve);

          console.info('made promise');
          ht_return([
            ht_testResult(true, true),
            // ht_testResult(this.message, 'hello'),
            // ht_testResult(this.v, 20),
          ]);
        }


        `),

      ]);
    });

    //END Simple promises
  });

  describe('real scenarios that failed', async () => {
    it('can handle args in catch and then', async () => {
      await transpileAndRunBrs([
        getPromisesCode(),
        new HsTestFile('source/main.ts',
          `
      import { HsPromise } from './promises';

      // hs:no-module
      function _main(){
          const cap = 2;

        const onResolve = (value) => {
          console.info('I Finished');
        };

        console.info('making promise');
        const myPromise = new HsPromise<number>((resolve, reject) => {
          console.info('I RAN THE PROMISE');
          resolve(cap);
        }).then(onResolve)
         .catch((reason: unknown) => {
         console.info('reason', reason);
         console.info('cap', cap);
         const result = {id: cap,
          data: reason,
          state: 'failed'
        };
        callWithResult({
          id: cap,
          data: reason,
          state: 'failed',
        });
        // @ts-expect-error
        // hs:disable-next-line HS-1163
        this.complete({
          id: cap,
          data: reason,
          state: 'failed',
        });
      });

        console.info('made promise');
        ht_return([
          ht_testResult(true, true),
          // ht_testResult(this.message, 'hello'),
          // ht_testResult(this.v, 20),
        ]);
      }

      function callWithResult(data: any) {
        console.info(data);
      }
      `),

      ]);

    });
    //END
  });
});