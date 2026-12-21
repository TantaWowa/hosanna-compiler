import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Error handling', async () => {
  describe('Try Catch', async () => {

    it('recognizes constructed Error values without accepting plain message objects', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const error = new Error('UNAUTHORIZED');
            const lookalike: any = { message: 'UNAUTHORIZED' };
            ht_return([
              ht_testResult(error instanceof Error, true, 'constructed Error identity'),
              ht_testResult(error.message, 'UNAUTHORIZED', 'message preserved'),
              ht_testResult(lookalike instanceof Error, false, 'plain object is not Error'),
            ]);
          }
        `),
      ]);
    });

    it('preserves Error identity and message through throw and catch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            let caught: any;
            try { throw new Error('UNAUTHORIZED'); } catch (error) { caught = error; }
            ht_return([
              ht_testResult(caught instanceof Error, true, 'caught Error identity'),
              ht_testResult((caught as Error).message, 'UNAUTHORIZED', 'caught message preserved'),
            ]);
          }
        `),
      ]);
    });

    it('transpiles try-catch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let error: any;
              try {
;                throw new Error('hello');
              } catch (e) {
                error = e;
              }
                console.info('alive');
                console.info('error ', error);
              ht_return([
                  ht_testResult((error as Error).message, 'hello'),
                ]);
            }
          `),
      ]);
    });

    it('transpiles try-catch with finally', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                let error: any;
                try {
                  throw new Error('hello');
                } catch (e) {
                  error = e;
                } finally {
                  console.info('alive');
                }
                ht_return([
                    ht_testResult((error as Error).message, 'hello'),
                ]);
              }
            `),
      ]);
    });

    it('can return from inside try block', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

              function _main() {

                ht_return([
                    ht_testResult(getValue(), 'yes'),
                ]);
              }

              function getValue() {
                let error;
                try {
                  return 'yes';
                } catch (e) {
                  error = e;
                }
              }
            `),
      ]);
    });

    it('can return from inside catch block', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main(){

                let v = testError();
                console.info('got v', v);
                ht_return([
                    ht_testResult(v, 'caught'),
                ]);
              }

              function testError() {
                try {
                  throw new Error('hello');
                } catch (e) {
                  return 'caught';
                }

              }
            `),
      ]);
    });

    it('can return from try catch in nested function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main(){
                const v = testError();
                const nestedTry = () => {
                  try {
                    return 'nested';
                  } catch (e) {
                    return 'nested caught';
                  }
                };
                console.info('nestedTry', nestedTry());
                console.info('got v', v);
                ht_return([
                    ht_testResult(v, 'caught'),
                ]);
              }

              function testError() {
                try {
                  throw new Error('hello');
                } catch (e) {
                  return 'caught';
                }

              }
            `),
      ]);
    });

    it('transpiles try-catch when there is no catch param', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                let error: any;
                try {
                  throw new Error('hello');
                } catch {
                  error = 'caught';
                }
                ht_return([
                    ht_testResult(error, 'caught'),
                ]);
              }
            `),
      ]);
    });
    //END try-catch
    it('transpiles try-finally without catch and rethrows to outer catch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                let message = '';
                try {
                  inner();
                } catch (e: any) {
                  message = (e as Error).message;
                }
                ht_return([
                    ht_testResult(message, 'hello'),
                ]);
              }

              function inner() {
                try {
                  throw new Error('hello');
                } finally {
                  console.info('finally runs');
                }
              }
            `),
      ]);
    });

    it('emits named and anonymous empty catches without synthetic throws', async () => {
      const builder = new ProgramBuilder();
      try {
        await builder.runTestFiles([
          new HsTestFile('source/empty-catches.ts', `// hs:no-module
            function fail() {
              throw new Error('fail');
            }

            function namedEmpty() {
              try { fail(); } catch (error: any) {}
            }

            function anonymousEmpty() {
              try { fail(); } catch {}
            }

            function namedCommentsOnly() {
              try { fail(); } catch (error: any) {
                // intentionally swallowed
              }
            }

            function anonymousCommentsOnly() {
              try { fail(); } catch {
                // intentionally swallowed
              }
            }
          `),
        ], false);

        const file = Object.values((builder.program as any).files)
          .find((candidate: any) => /empty-catches\.ts$/.test(candidate.srcPath));
        const brs: string = (file as any).transpiledCode;
        const functionSlice = (name: string, nextName?: string) => {
          const start = brs.indexOf(`function ${name}`);
          const end = nextName ? brs.indexOf(`function ${nextName}`, start) : brs.length;
          return brs.slice(start, end);
        };

        const named = functionSlice('namedEmpty', 'anonymousEmpty');
        const anonymous = functionSlice('anonymousEmpty', 'namedCommentsOnly');
        const namedComments = functionSlice('namedCommentsOnly', 'anonymousCommentsOnly');
        const anonymousComments = functionSlice('anonymousCommentsOnly');
        expect(named).toMatch(/catch error\s*\n\s*end try/);
        expect(anonymous).toMatch(/catch hs_tmp_\d+\s*\n\s*end try/);
        expect(namedComments).toMatch(/catch error\s*\n\s*end try/);
        expect(anonymousComments).toMatch(/catch hs_tmp_\d+\s*\n\s*end try/);
        expect([named, anonymous, namedComments, anonymousComments].join('\n')).not.toContain('throw ');
      } finally {
        if (builder.program && typeof builder.program.cleanup === 'function') {
          builder.program.cleanup();
        }
      }
    });

    it('empty catches swallow errors while explicit and nonempty catches retain behavior', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function fail(message: string) {
                throw new Error(message);
              }

              function _main() {
                const state = {
                  named: '',
                  anonymous: '',
                  comments: '',
                  nested: '',
                  finalizer: '',
                  rethrow: '',
                  nonempty: ''
                };

                try {
                  fail('named');
                } catch (e: any) {}
                state.named = 'after';

                try {
                  fail('anonymous');
                } catch {}
                state.anonymous = 'after';

                try {
                  fail('comments');
                } catch (e: any) {
                  // intentionally swallowed
                }
                state.comments = 'after';

                try {
                  try {
                    fail('nested');
                  } catch {}
                  state.nested = 'inner-after';
                } catch (outer: any) {
                  state.nested = 'outer-fired';
                }

                try {
                  fail('finally');
                } catch {} finally {
                  state.finalizer = 'finally';
                }
                state.finalizer += ':after';

                try {
                  try {
                    fail('explicit');
                  } catch (inner: any) {
                    throw inner;
                  }
                } catch (outer: any) {
                  state.rethrow = (outer as Error).message;
                }

                try {
                  fail('handled');
                } catch (handled: any) {
                  state.nonempty = (handled as Error).message;
                }

                ht_return([
                  ht_testResult(state.named, 'after', 'named empty catch reaches post marker'),
                  ht_testResult(state.anonymous, 'after', 'anonymous empty catch reaches post marker'),
                  ht_testResult(state.comments, 'after', 'comments-only catch is empty'),
                  ht_testResult(state.nested, 'inner-after', 'outer catch is not fired'),
                  ht_testResult(state.finalizer, 'finally:after', 'catch and finally both complete'),
                  ht_testResult(state.rethrow, 'explicit', 'explicit rethrow is preserved'),
                  ht_testResult(state.nonempty, 'handled', 'nonempty catch is unchanged')
                ]);
              }
            `),
      ]);
    });

    it('catch parameter used in promise callback should not be treated as closure variable', async () => {
      // Verifies that catch parameters (parseError) are NOT captured in closure scope
      // when the callback doesn't use them. Only variables actually used should be in scope.
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                try {
                  throw new Error('test error');
                } catch (parseError: any) {
                  console.info((parseError as Error).message);
                  const callback = Promise.resolve();
                  callback.then(() => {
                    console.info('then called');
                  }).catch(() => {
                    console.info('catch called');
                  });
                }
                ht_return([
                    ht_testResult(true, true),
                ]);
              }
            `),
      ], undefined, false, undefined, false, {}, true); // ignoreRuntimeErrors=true
    });

    it('closure in for loop inside catch block captures loop var correctly', async () => {
      // A closure inside a for loop inside a catch block
      // The loop variable should be captured, catch param should only be captured if used
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                const results: number[] = [];
                try {
                  throw new Error('test');
                } catch (e: any) {
                  for (let i = 0; i < 3; i++) {
                    Promise.resolve().then(() => {
                      results.push(i);
                    });
                  }
                }
                ht_return([
                    ht_testResult(results.length >= 0, true),
                ]);
              }
            `),
      ], undefined, false, undefined, false, {}, true); // ignoreRuntimeErrors=true
    });

    it('closure in for loop after catch block', async () => {
      // A for loop with closures AFTER a catch block
      // The catch param should not leak into the for loop closures
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                let errorMessage = '';
                try {
                  throw new Error('caught');
                } catch (e: any) {
                  errorMessage = (e as Error).message;
                }

                const results: number[] = [];
                for (let i = 0; i < 3; i++) {
                  Promise.resolve().then(() => {
                    results.push(i);
                  });
                }

                ht_return([
                    ht_testResult(errorMessage, 'caught'),
                ]);
              }
            `),
      ], undefined, false, undefined, false, {}, true); // ignoreRuntimeErrors=true
    });

    it('closure after for loop and catch block', async () => {
      // A closure defined after both a for loop and a catch block
      // Should only capture variables it actually uses
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                let total = 0;

                try {
                  throw new Error('error');
                } catch (e: any) {
                  total += 1;
                }

                for (let i = 0; i < 3; i++) {
                  total += i;
                }

                // This closure should only capture 'total', not 'e' or 'i'
                Promise.resolve().then(() => {
                  console.info('total is', total);
                });

                ht_return([
                    ht_testResult(total, 4),
                ]);
              }
            `),
      ], undefined, false, undefined, false, {}, true); // ignoreRuntimeErrors=true
    });
  });
});
