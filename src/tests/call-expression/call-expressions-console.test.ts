import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Console Method Call expressions', async () => {

  describe('Reports Unsupported Methods', async () => {
    it('dir', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              console.dir();
            }
          `),
      ], /ConsoleFunctionNotSupported.*dir/g);
    });

    it('dirxml', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              console.dirxml();
            }
          `),
      ], /ConsoleFunctionNotSupported.*dirxml/g);
    });

    it('profile', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              console['profile']();
            }
          `),
      ], /ConsoleFunctionNotSupported.*profile"/g);
    });

    it('profileEnd', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              console['profileEnd']();
            }
          `),
      ], /ConsoleFunctionNotSupported.*profileEnd"/g);
    });

    it('table', async () =>
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              console.table();
            }
          `),
      ], /ConsoleFunctionNotSupported.*table.*/)
    );


  });

  describe('Extended console APIs (smoke)', async () => {
    it('transpiles and runs assert, clear, count, group', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            //@ts-ignore
            hs_native_roku(\`
              hs_core_init()
            \`);
            console.clear();
            console.count('c');
            console.count('c');
            console.countReset('c');
            console.group('g');
            console.info('inside');
            console.groupEnd();
            console.groupCollapsed('h');
            console.groupEnd();
            console.assert(true, 'no-op');
            console.assert(false, 'failed assert');
            ht_return([
              ht_testResult(true, true, 'extended console smoke'),
            ]);
          }
        `)
      ]);
    });

    // brs-engine's roDateTime does not implement AsMillisecondsLong() (Roku OS 15+). Re-enable when the test runner matches device.
    it.skip('transpiles and runs timeLog, timeStamp, time/timeEnd (requires AsMillisecondsLong on roDateTime)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            //@ts-ignore
            hs_native_roku(\`
              hs_core_init()
            \`);
            console.timeStamp('tick');
            console.time('t');
            console.timeLog('t');
            console.timeEnd('t');
            ht_return([
              ht_testResult(true, true, 'console timing APIs'),
            ]);
          }
        `)
      ]);
    });
  });

  describe('Log Functions', async () => {

    describe('console.info', async () => {
      it('simple calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.info('hello');
              console.info('world');
              console.info('hello', 'world');
              console.info('hello', 'world', '!');
              console.info('hello', 'world', '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with string variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const hello = 'hello';
              const world = 'world';
              console.info(hello);
              console.info(world);
              console.info(hello, world);
              console.info(hello, world, '!');
              console.info(hello, world, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with number variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const one = 1;
              const two = 2;
              const float = 3.14;
              console.info(one);
              console.info(two);
              console.info(one, two);
              console.info(one, two, '!');
              console.info(one, two, '!', '!');
              console.info(float);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with boolean variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const t = true;
              const f = false;
              console.info(t);
              console.info(f);
              console.info(t, f);
              console.info(t, f, '!');
              console.info(t, f, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with object variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const o = { a: 1, b: 2 };
              console.info(o);
              console.info(o.a);
              console.info(o.b);
              console.info(o.a, o.b);
              console.info(o.a, o.b, '!');
              console.info(o.a, o.b, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with array variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              console.info(a);
              console.info(a[0]);
              console.info(a[1]);
              console.info(a[2]);
              console.info(a[0], a[1]);
              console.info(a[0], a[1], '!');
              console.info(a[0], a[1], '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with mixed variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
              console.info(a, o, t, f, float, '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with expressions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
              console.info(a, o, t, f, float, '!', 1 + 2);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with undefined values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.info(undefined);
              console.info(undefined, undefined);
              console.info(undefined, undefined, undefined);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('prints file path location info on log', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const msg = "log test with location";
              console.info(msg);
              ht_return([
                ht_testResult(true, true, 'console.info printed with file path info'),
              ]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/source\/main\.ts:\d+:\d+/);
      });

      it('should not print file paths when emitConsoleFilePathPrintStatements is false', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              console.info("hello world");
              ht_return([ht_testResult(true, true, "ran without error")]);
            }
          `)
        ],
          undefined,
          true,
          undefined,
          false,
          {
            transpileOptions: {
              emitConsoleFilePathPrintStatements: false
            }
          });

        expect(result.result.output).not.toMatch(/source\/main.ts/);
      });

    });

    describe('console.error', async () => {
      it('simple calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.error('hello');
              console.error('world');
              console.error('hello', 'world');
              console.error('hello', 'world', '!');
              console.error('hello', 'world', '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with string variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const hello = 'hello';
              const world = 'world';
              console.error(hello);
              console.error(world);
              console.error(hello, world);
              console.error(hello, world, '!');
              console.error(hello, world, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with number variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const one = 1;
              const two = 2;
              const float = 3.14;
              console.error(one);
              console.error(two);
              console.error(one, two);
              console.error(one, two, '!');
              console.error(one, two, '!', '!');
              console.error(float);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with boolean variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const t = true;
              const f = false;
              console.error(t);
              console.error(f);
              console.error(t, f);
              console.error(t, f, '!');
              console.error(t, f, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with object variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const o = { a: 1, b: 2 };
              console.error(o);
              console.error(o.a);
              console.error(o.b);
              console.error(o.a, o.b);
              console.error(o.a, o.b, '!');
              console.error(o.a, o.b, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with array variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              console.error(a);
              console.error(a[0]);
              console.error(a[1]);
              console.error(a[2]);
              console.error(a[0], a[1]);
              console.error(a[0], a[1], '!');
              console.error(a[0], a[1], '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with mixed variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
              console.error(a, o, t, f, float, '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with expressions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
              console.error(a, o, t, f, float, '!', 1 + 2);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with undefined values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.error(undefined);
              console.error(undefined, undefined);
              console.error(undefined, undefined, undefined);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('prints file path location info on error', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const msg = "log test with location";
              console.warn(msg);
              ht_return([
                ht_testResult(true, true, 'console.warn printed with file path info'),
              ]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/source\/main\.ts:\d+:\d+/);
      });

      it('prints error object with message and stack', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const err = { message: "oops", backtrace: [{ filename: "pkg:/source/main.ts", function: "main", line_number: 5 }] };
              console.error(err);
              ht_return([ht_testResult(true, true, 'ok')]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/\[ERROR\]/);
        expect(result.result.output).toMatch(/oops/);
        expect(result.result.output).toMatch(/at .*main/);
      });

      it('prints rethrow_backtrace when present', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const err = {
                message: "rethrown error",
                backtrace: [{ filename: "pkg:/source/outer.brs", function: "outer", line_number: 10 }],
                rethrow_backtrace: [{ filename: "pkg:/source/inner.brs", function: "inner", line_number: 3 }]
              };
              console.error(err);
              ht_return([ht_testResult(true, true, 'ok')]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/\[ERROR\]/);
        expect(result.result.output).toMatch(/rethrown error/);
        expect(result.result.output).toMatch(/rethrown from:/);
        expect(result.result.output).toMatch(/at inner/);
        expect(result.result.output).toMatch(/at outer/);
      });

    });

    describe('console.warn', async () => {
      it('simple calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.warn('hello');
              console.warn('world');
              console.warn('hello', 'world');
              console.warn('hello', 'world', '!');
              console.warn('hello', 'world', '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with string variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const hello = 'hello';
              const world = 'world';
              console.warn(hello);
              console.warn(world);
              console.warn(hello, world);
              console.warn(hello, world, '!');
              console.warn(hello, world, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with number variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const one = 1;
              const two = 2;
              const float = 3.14;
              console.warn(one);
              console.warn(two);
              console.warn(one, two);
              console.warn(one, two, '!');
              console.warn(one, two, '!', '!');
              console.warn(float);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with boolean variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const t = true;
              const f = false;
              console.warn(t);
              console.warn(f);
              console.warn(t, f);
              console.warn(t, f, '!');
              console.warn(t, f, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with object variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const o = { a: 1, b: 2 };
              console.warn(o);
              console.warn(o.a);
              console.warn(o.b);
              console.warn(o.a, o.b);
              console.warn(o.a, o.b, '!');
              console.warn(o.a, o.b, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with array variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              console.warn(a);
              console.warn(a[0]);
              console.warn(a[1]);
              console.warn(a[2]);
              console.warn(a[0], a[1]);
              console.warn(a[0], a[1], '!');
              console.warn(a[0], a[1], '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with mixed variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
              console.warn(a, o, t, f, float, '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with expressions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
              console.warn(a, o, t, f, float, '!', 1 + 2);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with undefined values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.warn(undefined);
              console.warn(undefined, undefined);
              console.warn(undefined, undefined, undefined);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('prints file path location info on warn', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const msg = "log test with location";
              console.warn(msg);
              ht_return([
                ht_testResult(true, true, 'console.warn printed with file path info'),
              ]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/source\/main\.ts:\d+:\d+/);
      });

      it('should not print file paths when emitConsoleFilePathPrintStatements is false', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              console.error("error");
              ht_return([ht_testResult(true, true, "ran without error")]);
            }
          `)
        ],
          undefined,
          true,
          undefined,
          false,
          {
            transpileOptions: {

              emitConsoleFilePathPrintStatements: false,
            }
          });

        expect(result.result.output).not.toMatch(/source\/main.ts/);
      });

    });

    describe('console.debug', async () => {
      it('simple calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
               console.log('hello');
               console.log('world');
               console.log('hello', 'world');
               console.log('hello', 'world', '!');
               console.log('hello', 'world', '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with string variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const hello = 'hello';
              const world = 'world';
               console.log(hello);
               console.log(world);
               console.log(hello, world);
               console.log(hello, world, '!');
               console.log(hello, world, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with number variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const one = 1;
              const two = 2;
              const float = 3.14;
               console.log(one);
               console.log(two);
               console.log(one, two);
               console.log(one, two, '!');
               console.log(one, two, '!', '!');
               console.log(float);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with boolean variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const t = true;
              const f = false;
               console.log(t);
               console.log(f);
               console.log(t, f);
               console.log(t, f, '!');
               console.log(t, f, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with object variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const o = { a: 1, b: 2 };
               console.log(o);
               console.log(o.a);
               console.log(o.b);
               console.log(o.a, o.b);
               console.log(o.a, o.b, '!');
               console.log(o.a, o.b, '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with array variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
               console.log(a);
               console.log(a[0]);
               console.log(a[1]);
               console.log(a[2]);
               console.log(a[0], a[1]);
               console.log(a[0], a[1], '!');
               console.log(a[0], a[1], '!', '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with mixed variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
               console.log(a, o, t, f, float, '!');
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with expressions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = [1, 2, 3];
              const o = { a: 1, b: 2 };
              const t = true;
              const f = false;
              const float = 3.14;
               console.log(a, o, t, f, float, '!', 1 + 2);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      it('with undefined values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
               console.log(undefined);
               console.log(undefined, undefined);
               console.log(undefined, undefined, undefined);
              ht_return([
                ht_testResult(true, true, 'none of the console output crashed'),
              ]);
            }
          `)
        ]);
      });

      //FIXME NOW
      it.skip('prints file path location info on debug', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const msg = "log test with location";
               console.log(msg);
              ht_return([
                ht_testResult(true, true, 'console.debug printed with file path info'),
              ]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/source\/main\.ts:\d+:\d+/);
      });

      it('should not print file paths when emitConsoleFilePathPrintStatements is false', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
               console.log("hello world");
              ht_return([ht_testResult(true, true, "ran without error")]);
            }
          `)
        ],
          undefined,
          true,
          undefined,
          false,
          {
            transpileOptions: {
              emitConsoleFilePathPrintStatements: false
            }
          });

        expect(result.result.output).not.toMatch(/source\/main.ts/);
      });

    });

    describe('console.trace', async () => {
      it('simple calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              let error = {
                backtrace: [{ filename: "pkg:/source/main.ts", function: "main", line_number: 4 }],
                message: 'hello'
              };
              console.trace(error);
              ht_return([ht_testResult(true, true, 'none of the console output crashed')]);
            }
          `)
        ]);
      });

      it('prints variadic args and trace stack', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const commandId = 'cmd-123';
              const err = { message: 'failed', backtrace: [{ filename: "pkg:/source/main.ts", function: "main", line_number: 5 }] };
              console.trace('Error executing hosannaCommand:', commandId, err);
              ht_return([ht_testResult(true, true, 'ok')]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/Error executing hosannaCommand:/);
        expect(result.result.output).toMatch(/cmd-123/);
        expect(result.result.output).toMatch(/\[ERROR\]/);
        expect(result.result.output).toMatch(/failed/);
        expect(result.result.output).toMatch(/Trace:/);
      });

      it('does not crash with wrong types', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              console.trace(1);
              console.trace(true);
              console.trace('hello');
              console.trace([1, 2, 3]);
              ht_return([ht_testResult(true, true, 'none of the console output crashed')]);
            }
          `)
        ]);
        expect(result.result.output).toMatch(/1/);
        expect(result.result.output).toMatch(/hello/);
        expect(result.result.output).toMatch(/Trace:/);
      });
      //END trace
      it('prints stack trace with paths left as-is (pkg:/...)', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            // @ts-expect-error
            hs_core_init();

              const error = {
                message: "Something went wrong",
                backtrace: [
                  {
                    filename: "pkg:/source/main.ts",
                    function: "main",
                    line_number: 3
                  }
                ]
              };
              console.trace(error);
              ht_return([
                ht_testResult(true, true, 'console.trace executed without crash'),
              ]);
            }
      `),
        ],
          undefined,
          true);

        expect(result.result.output).toMatch(/pkg:\/source\/main\.ts/);
      });
    });
  });



  describe('time time functions', async () => {
    // brs-engine: roDateTime has no AsMillisecondsLong() — hs_bridge_core uses it for console.time/timeEnd/timeLog/timeStamp. Run on Roku device or update brs-engine.
    it.skip('time and timeEnd', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main() {
          //@ts-ignore
          hs_native_roku(\`
          hs_core_init()
          \`);
          console.time('test');
          console.timeEnd('test');
          ht_return([
            ht_testResult(true, true, 'none of the console output crashed'),
          ]);
        }
      `)
      ]);
    });

    it.skip('time and timeEnd print source path', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            //@ts-ignore
            hs_native_roku(\`
              hs_core_init()
            \`);
            console.time('file-test');
            console.timeEnd('file-test');
            ht_return([
              ht_testResult(true, true, 'console.time/timeEnd auto path executed'),
            ]);
          }
        `)
      ]);

      expect(result.result.output).toMatch(/file-test:\s+\d+\s+ms/);
      expect(result.result.output).toMatch(/source\/main\.ts:\d+:\d+/);
    });

    it.skip('timeEnd without matching time prints a warning and does not crash', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            //@ts-ignore
            hs_native_roku(\`
              hs_core_init()
            \`);
            console.timeEnd('orphan');
            ht_return([
              ht_testResult(true, true, 'timeEnd orphan handled'),
            ]);
          }
        `)
      ]);

      expect(result.result.output).toMatch(/Warning: No timer started for label:\s+orphan/);
    });

    it.skip('should not print file paths when emitConsoleFilePathPrintStatements is false', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            //@ts-ignore
            hs_native_roku(\`
              hs_core_init()
            \`);
            console.time('file-test');
            console.timeEnd('file-test');
            ht_return([
              ht_testResult(true, true, 'console.time/timeEnd auto path executed'),
            ]);
          }
        `)
      ],
        undefined,
        true,
        undefined,
        false,
        {
          transpileOptions: {
            emitConsoleFilePathPrintStatements: false
          }
        });

      expect(result.result.output).not.toMatch(/source\/main.ts/);
    });

    it('should not emit console.time and console.timeEnd when emitLogTiming is false', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
      // hs:no-module
      function _main() {
        console.time("timer1");
        console.timeLog("timer1");
        console.timeEnd("timer1");
        ht_return([ht_testResult(true, true, "timing calls did not emit")]);
      }
    `)
      ],
        undefined,  // logLevel
        true,       // includeDiagnostics
        undefined,  // expectedError
        false,      // runCompiled
        {
          transpileOptions: {
            emitLogTimings: false
          }
        });

      // Ensure timing helpers were not emitted
      expect(result.result.output).not.toMatch(/hs_console_time/);
      expect(result.result.output).not.toMatch(/hs_console_timeEnd/);
      expect(result.result.output).not.toMatch(/hs_console_timeLog/);

      // Ensure file path was not printed
      expect(result.result.output).not.toMatch(/source\/main\.ts:\d+:\d+/);
    });
  });

  describe('console log level filtering in hsConfig', async () => {

    const sourceFile = new HsTestFile('source/main.ts', `
    // hs:no-module
    function _main() {
     console.log("log message");
      console.debug("debug message");
     console.info("info message");
     console.warn("warn message");
      console.error("error message");
      ht_return([
        ht_testResult(true, true, "ran without error")
      ]);
    }
  `);

    async function runWithLogLevel(level: string) {
      return await transpileAndRunBrs(
        [sourceFile],
        undefined,
        true,
        undefined,
        false,
        {
          transpileOptions: {
            logLevel: level as any
          }
        }
      );
    }
    it('should emit all console messages when logLevel is debug', async () => {
      const result = await runWithLogLevel('debug');
      expect(result.result.output).to.match(/.*\[LOG/g);
      expect(result.result.output).to.match(/.*\[DEBUG/g);
      expect(result.result.output).to.match(/.*\[INFO/g);
      expect(result.result.output).to.match(/.*\[WARN/g);
      expect(result.result.output).to.match(/.*\[ERROR/g);
    });

    it('should emit info, warn, error, and log when logLevel is info', async () => {
      const result = await runWithLogLevel('info');
      expect(result.result.output).to.match(/.*\[LOG/g);
      expect(result.result.output).to.not.match(/.*\[DEBUG/g);
      expect(result.result.output).to.match(/.*\[INFO/g);
      expect(result.result.output).to.match(/.*\[WARN/g);
      expect(result.result.output).to.match(/.*\[ERROR/g);
    });

    it('should emit warn, error, and log when logLevel is warn', async () => {
      const result = await runWithLogLevel('warn');
      expect(result.result.output).to.match(/.*\[LOG/g);
      expect(result.result.output).to.not.match(/.*\[DEBUG/g);
      expect(result.result.output).to.not.match(/.*\[INFO/g);
      expect(result.result.output).to.match(/.*\[WARN/g);
      expect(result.result.output).to.match(/.*\[ERROR/g);
    });

    it('should emit only error and log when logLevel is error', async () => {
      const result = await runWithLogLevel('error');
      expect(result.result.output).to.match(/.*\[LOG/g);
      expect(result.result.output).to.not.match(/.*\[DEBUG/g);
      expect(result.result.output).to.not.match(/.*\[INFO/g);
      expect(result.result.output).to.not.match(/.*\[WARN/g);
      expect(result.result.output).to.match(/.*\[ERROR/g);
    });

    it('should emit only console.log when logLevel is off', async () => {
      const result = await runWithLogLevel('off');
      expect(result.result.output).to.not.match(/.*\[LOG/g);
      expect(result.result.output).to.not.match(/.*\[DEBUG/g);
      expect(result.result.output).to.not.match(/.*\[INFO/g);
      expect(result.result.output).to.not.match(/.*\[WARN/g);
      expect(result.result.output).to.not.match(/.*\[ERROR/g);
    });



    it('hs_native_log emits quoted string and prints correctly with hs_core_init', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            hs_native_log('Configuring hosanna for async task...');
            // @ts-expect-error - hosanna call
            hs_core_init();
            ht_return([
              ht_testResult(true, true, 'ran without error')
            ]);
          }
        `)
      ]);
      expect(result.result.output).toMatch(/Configuring hosanna for async task\.\.\./);
    });

    //Multi line log statement code is unsupported
    it('can emit a comment, which has multiline code', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              console.log("hello world", ([1,
              2,
              3]));

              hs_native_log("running");
              ht_return([
                ht_testResult(true, true, "ran without error")
              ]);
            }
          `)
      ],
        undefined,
        true,
        undefined,
        false,
        {
          transpileOptions: {
            logLevel: 'off'
          }
        });

      //TODO make this a better test: debug sanity test for now.
      // eslint-disable-next-line @typescript-eslint/no-unused-expressions
      expect(true).to.be.true;
      // expect(result.result.output).to.match(/.*'console.info"/);
    });
    //END console log level filtering
  });

  describe('console.transpileError', () => {
    it('should emit transpile diagnostic with description and source code only', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          console.transpileError("basic error", "let x = doThing()");
        }
      `)
      ], /TranspileError.*basic error/g);
    });

    it('should emit transpile diagnostic with template literal arguments', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          console.transpileError(\`basic error\`, \`let x = doThing()\`, \`x = _doThing()\`, \`replace with _doThing()\`);
        }
      `)
      ], /TranspileError.*basic error/g);
    });

    it('should emit transpile diagnostic with both string and template literal arguments', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          console.transpileError("basic error", \`let x = doThing()\`, \`x = _doThing()\`, \`replace with _doThing()\`);
        }
      `)
      ], /TranspileError.*basic error/g);
    });



    it('should emit transpile diagnostic with workaround message', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          console.transpileError("error with workaround", "let x = doThing()", undefined, "Replace with myDoThing()");
        }
      `)
      ], /TranspileError.*error with workaround/g);
    });

    it('should emit transpile diagnostic with transpiled code and workaround', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          console.transpileError("full error", "let x = doThing()", "x = _doThing()", "replace with _doThing()");
        }
      `)
      ], /TranspileError.*full error/g);
    });
  });

  describe('ternary IIFE in print statement (multi-line IIFE regression)', () => {
    it('console.warn with ternary containing function call in branch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const options = { body: "foo" };
            if (options.body) {
              console.warn('Request Body:', typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
            }
            ht_return([ht_testResult(true, true, 'console.warn with ternary did not crash')]);
          }
        `)
      ]);
    });

    it('console.log with ternary containing function call in branch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const options = { body: "foo" };
            console.log('Body:', typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
            ht_return([ht_testResult(true, true, 'console.log with ternary did not crash')]);
          }
        `)
      ]);
    });

    it('console.info with ternary containing function call in branch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const options = { body: "foo" };
            console.info('Body:', typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
            ht_return([ht_testResult(true, true, 'console.info with ternary did not crash')]);
          }
        `)
      ]);
    });

    it('ternary with function call resolves correct value in variable assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const strBody = "hello";
            const objBody = { a: 1 };
            const resultStr = typeof strBody === 'string' ? strBody : JSON.stringify(strBody);
            const resultObj = typeof objBody === 'string' ? objBody : JSON.stringify(objBody);
            ht_return([
              ht_testResult(resultStr, "hello"),
              ht_testResult(typeof resultObj, "string"),
            ]);
          }
        `)
      ]);
    });
  });

  describe('nullish coalescing IIFE in print statement (multi-line IIFE regression)', () => {
    it('console.warn with nullish coalescing containing function call', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function getLabel(): string | undefined {
            return undefined;
          }
          function _main() {
            const label = getLabel() ?? "default";
            console.warn('Label:', label);
            ht_return([ht_testResult(label, "default")]);
          }
        `)
      ]);
    });

    it('console.log with nullish coalescing containing function call', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function getValue(): number | undefined {
            return undefined;
          }
          function _main() {
            console.log('Value:', getValue() ?? 42);
            ht_return([ht_testResult(true, true, 'console.log with nullish coalescing did not crash')]);
          }
        `)
      ]);
    });
  });

  describe('console.remote', () => {
    it('emits regular console log methods locally and through hs_console_remote when transpileOptions.remoteLog is true', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            hs_native_roku(\`hs_core_init()\`);
            console.log('log');
            console.debug('debug');
            console.info('info');
            console.warn('warn');
            console.error('error');
            ht_return([ht_testResult(true, true, 'ok')]);
          }
        `)
      ], undefined, true, undefined, false, {
        transpileOptions: {
          logLevel: 'off',
          remoteLog: true
        }
      });
      const main = suite.files.find(f => f.path.endsWith('main.brs'));
      expect(main?.contents.match(/hs_console_remote/g)?.length).toBe(5);
      expect(main?.contents).toMatch(/"LOG"/);
      expect(main?.contents).toMatch(/"DEBUG"/);
      expect(main?.contents).toMatch(/"INFO"/);
      expect(main?.contents).toMatch(/"WARN"/);
      expect(main?.contents).toMatch(/"ERROR"/);
      expect(main?.contents.match(/hs_console_print/g)?.length).toBe(4);
      expect(main?.contents.match(/hs_console_error/g)?.length).toBe(1);
    });

    it('emits console.remote when transpileOptions.remoteLog is true', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            hs_native_roku(\`hs_core_init()\`);
            console.remote('x');
            ht_return([ht_testResult(true, true, 'ok')]);
          }
        `)
      ], undefined, true, undefined, false, {
        transpileOptions: {
          remoteLog: true
        }
      });
      const main = suite.files.find(f => f.path.endsWith('main.brs'));
      expect(main?.contents.match(/hs_console_remote/g)?.length).toBe(1);
      expect(main?.contents).not.toMatch(/hs_console_print/);
      expect(main?.contents).not.toMatch(/hs_console_error/);
    });

    it('emits hs_console_remote when transpileOptions.remoteLogging is true', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            hs_native_roku(\`hs_core_init()\`);
            console.remote('a', 'b');
            ht_return([ht_testResult(true, true, 'ok')]);
          }
        `)
      ], undefined, true, undefined, false, {
        transpileOptions: {
          remoteLogging: true
        }
      });
      const main = suite.files.find(f => f.path.endsWith('main.brs'));
      expect(main?.contents).toMatch(/hs_console_remote/);
      expect(main?.contents).toMatch(/hs_new_array/);
    });

    it('strips console.remote when transpileOptions.remoteLogging is false', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            hs_native_roku(\`hs_core_init()\`);
            console.remote('x');
            ht_return([ht_testResult(true, true, 'ok')]);
          }
        `)
      ], undefined, true, undefined, false, {
        transpileOptions: {
          remoteLogging: false
        }
      });
      const main = suite.files.find(f => f.path.endsWith('main.brs'));
      expect(main?.contents).not.toMatch(/hs_console_remote/);
    });
  });

});
