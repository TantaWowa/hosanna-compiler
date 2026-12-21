import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * This covers static string call expressions
 */
describe('String Call expressions', async () => {
  describe('global string funcs', async () => {
    describe('toUpperCase', async () => {
      it('s.toUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.toUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });

      it('\'hello\'.toUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.toUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });

      it('"hello".toUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".toUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });

      it('`hello`.toUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.toUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });
    });

    describe('toLocaleUpperCase', async () => {
      it('s.toLocaleUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.toLocaleUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });

      it('\'hello\'.toLocaleUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.toLocaleUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });

      it('"hello".toLocaleUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".toLocaleUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });

      it('`hello`.toLocaleUpperCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.toLocaleUpperCase(), 'HELLO')]);
              }
            `),
        ]);
      });
    });

    describe('toLowerCase', async () => {
      it('s.toLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'HELLO';
                ht_return([ht_testResult(s.toLowerCase(), 'hello')]);
              }
            `),
        ]);
      });

      it('\'HELLO\'.toLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('HELLO'.toLowerCase(), 'hello')]);
              }
            `),
        ]);
      });

      it('"HELLO".toLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("HELLO".toLowerCase(), 'hello')]);
              }
            `),
        ]);
      });

      it('`HELLO`.toLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`HELLO\`.toLowerCase(), 'hello')]);
              }
            `),
        ]);
      });
    });

    describe('toLocaleLowerCase', async () => {
      it('s.toLocaleLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'HELLO';
                ht_return([ht_testResult(s.toLocaleLowerCase(), 'hello')]);
              }
            `),
        ]);
      });

      it('\'HELLO\'.toLocaleLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('HELLO'.toLocaleLowerCase(), 'hello')]);
              }
            `),
        ]);
      });

      it('"HELLO".toLocaleLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("HELLO".toLocaleLowerCase(), 'hello')]);
              }
            `),
        ]);
      });

      it('`HELLO`.toLocaleLowerCase()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`HELLO\`.toLocaleLowerCase(), 'hello')]);
              }
            `),
        ]);
      });
    });
  });

  describe('static string funcs', async () => {
    describe('fromCharCode', async () => {
      it('String.fromCharCode(104)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(String.fromCharCode(104), 'h')]);
              }
            `),
        ]);
      });

      it('String.fromCharCode(101)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(String.fromCharCode(101), 'e')]);
              }
            `),
        ]);
      });

      it('String.fromCharCode(108)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(String.fromCharCode(108), 'l')]);
              }
            `),
        ]);
      });
    });

    describe('warns when an unknown static string function is called', async () => {
      it('String.unknownFunc()', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  //@ts-ignore
                  ht_testResult(String.unknownFunc(), 'h')
                ]);
              }
            `),
        ], /StringStaticFunctionNotSupported.*"unknownFunc".*/);
      });
    });
  });

  describe('instance string funcs', async () => {
    describe('indexOf', async () => {
      it('uses a zero-based start position when searching a string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const url = 'http://127.0.0.1:8793/catalog';
                const start = url.indexOf('://') + 3;
                ht_return([
                  ht_testResult(url.indexOf('/'), 5),
                  ht_testResult(url.indexOf('/', start), 21),
                  ht_testResult(url.indexOf('/', 21), 21),
                  ht_testResult(url.indexOf('/', 22), -1),
                  ht_testResult(url.indexOf('/', -2), 5),
                  ht_testResult(url.indexOf('/', 5.9), 5),
                  ht_testResult(url.indexOf('/', undefined), 5),
                  ht_testResult(url.indexOf('', 7), 7),
                  ht_testResult(url.indexOf('', 250), url.length),
                ]);
              }
            `),
        ]);
      });

      it('s.indexOf("l")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.indexOf('l'), 2)]);
              }
            `),
        ]);
      });

      it('s.indexOf("z")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.indexOf('z'), -1)]);
              }
            `),
        ]);
      });

      it('\'hello\'.indexOf("l")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.indexOf('l'), 2)]);
              }
            `),
        ]);
      });

      it('"hello".indexOf("l")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".indexOf('l'), 2)]);
              }
            `),
        ]);
      });

      it('`hello`.indexOf("l")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.indexOf('l'), 2)]);
              }
            `),
        ]);
      });

      it('`hello`.indexOf("z")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.indexOf('z'), -1)]);
              }
            `),
        ]);
      });

      it('preserves JS indexOf semantics when parsing a state marker from formatted logs', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function extractState(log: string): string {
                const marker = 'state=';
                const start = log.indexOf(marker);
                if (start < 0) return '';
                const rest = log.slice(start + marker.length);
                const stateEndIndex = rest.indexOf('  ');
                return stateEndIndex < 0 ? rest : rest.slice(0, stateEndIndex);
              }

              function _main() {
                ht_return([
                  ht_testResult(extractState('state=press  key=OK'), 'press', 'marker at start'),
                  ht_testResult(extractState('1.  key=OK  state=release  source=roku'), 'release', 'marker after prefix'),
                  ht_testResult(extractState('1.  key=OK  source=roku'), '', 'missing marker'),
                  ht_testResult(extractState('1.  state=longPress'), 'longPress', 'state at end')
                ]);
              }
            `),
        ]);
      });
    });

    describe('toString', async () => {
      it('s.toString()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.toString(), 'hello', "s.toString()")]);
              }
            `),
        ]);
      });

      it('calls toString with optional member expression', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s: any = {};
                // hs:disable-next-line HS-1163
                ht_return([ht_testResult(s.optional?.toString(), undefined)]);
              }
            `),
        ]);
      });
      it('calls toString with result from generic function defaulting to interface type', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            type IStyle = | string
  | number
  | unknown[]
  | null
  | undefined;

              function _main() {
                const style = getStyle('test')?.toString();
                ht_return([
                  ht_testResult(style, undefined)
                ]);
              }

              function getStyle<T = IStyle>(key: string): T{
                return undefined as any;
                }

            `),
        ]);
      });
    });

    describe('substring', async () => {
      it('s.substring(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(2), 'llo', "s.substring(2)")]);
              }
            `),
        ]);
      });

      it('\'hello\'.substring(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.substring(2), 'llo', "'hello'.substring(2)")]);
              }
            `),
        ]);
      });

      it('"hello".substring(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".substring(2), 'llo', '"hello".substring(2)')]);
              }
            `),
        ]);
      });

      it('`hello`.substring(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.substring(2), 'llo', "\`hello\`.substring(2)")]);
              }
            `),
        ]);
      });

      it('s.substring(1, 3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(1, 3), 'el', "s.substring(1, 3)")]);
              }
            `),
        ]);
      });

      it('s.substring(0, 5)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(0, 5), 'hello', "s.substring(0, 5)")]);
              }
            `),
        ]);
      });

      it('s.substring(0, 0)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(0, 0), '', "s.substring(0, 0)")]);
              }
            `),
        ]);
      });

      it('s.substring(5, 5)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(5, 5), '', "s.substring(5, 5)")]);
              }
            `),
        ]);
      });

      it('s.substring(3, 100)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(3, 100), 'lo', "s.substring(3, 100)")]);
              }
            `),
        ]);
      });

      it('s.substring(100, 105)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(100, 105), '', "s.substring(100, 105)")]);
              }
            `),
        ]);
      });

      it('s.substring(4, 1)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(4, 1), 'ell', "s.substring(4, 1) // reversed indices")]);
              }
            `),
        ]);
      });

      it('s.substring(-2, 3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(-2, 3), 'hel', "s.substring(-2, 3) // negative coerced to 0")]);
              }
            `),
        ]);
      });

      it('s.substring(-2, -1)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(-2, -1), '', "s.substring(-2, -1) // both negative")]);
              }
            `),
        ]);
      });

      it('s.substring(2, -1)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(2, -1), 'he', "s.substring(2, -1) // negative end coerced to 0, swap")]);
              }
            `),
        ]);
      });

      it('s.substring(-1, 2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.substring(-1, 2), 'he', "s.substring(-1, 2) // negative start coerced to 0")]);
              }
            `),
        ]);
      });
    });

    describe('slice', async () => {
      it('s.slice(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(2), 'llo', "s.slice(2)")]);
              }
            `),
        ]);
      });

      it('\'hello\'.slice(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.slice(2), 'llo', "'hello'.slice(2)")]);
              }
            `),
        ]);
      });

      it('"hello".slice(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".slice(2), 'llo', '"hello".slice(2)')]);
              }
            `),
        ]);
      });

      it('`hello`.slice(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.slice(2), 'llo', "\`hello\`.slice(2)")]);
              }
            `),
        ]);
      });

      it('s.slice(1, 3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(1, 3), 'el', "s.slice(1, 3)")]);
              }
            `),
        ]);
      });

      it('s.slice(0, 5)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(0, 5), 'hello', "s.slice(0, 5)")]);
              }
            `),
        ]);
      });

      it('s.slice(0, 0)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(0, 0), '', "s.slice(0, 0)")]);
              }
            `),
        ]);
      });

      it('s.slice(5, 5)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(5, 5), '', "s.slice(5, 5)")]);
              }
            `),
        ]);
      });

      it('s.slice(3, 100)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(3, 100), 'lo', "s.slice(3, 100)")]);
              }
            `),
        ]);
      });

      it('s.slice(-2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(-2), 'lo', "s.slice(-2)")]);
              }
            `),
        ]);
      });

      it('s.slice(-4, -1)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(-4, -1), 'ell', "s.slice(-4, -1)")]);
              }
            `),
        ]);
      });

      it('s.slice(-5, -1)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'world';
                ht_return([ht_testResult(s.slice(-5, -1), 'worl', "s.slice(-5, -1)")]);
              }
            `),
        ]);
      });

      it('s.slice(-100, 2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(-100, 2), 'he', "s.slice(-100, 2)")]);
              }
            `),
        ]);
      });

      it('s.slice(2, -1)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(2, -1), 'll', "s.slice(2, -1)")]);
              }
            `),
        ]);
      });

      it('s.slice(100, 105)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.slice(100, 105), '', "s.slice(100, 105)")]);
              }
            `),
        ]);
      });
    });

    describe('split', async () => {
      it('s.split(" ")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.split(' '), ['hello', 'world'])]);
              }
            `),
        ]);
      });

      it('\'hello world\'.split(" ")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.split(' '), ['hello', 'world'])]);
              }
            `),
        ]);
      });

      it('"hello world".split(" ")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".split(' '), ['hello', 'world'])]);
              }
            `),
        ]);
      });

      it('`hello world`.split(" ")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.split(' '), ['hello', 'world'])]);
              }
            `),
        ]);
      });
    });

    describe('trim', async () => {
      it('s.trim()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = ' hello ';
                ht_return([ht_testResult(s.trim(), 'hello')]);
              }
            `),
        ]);
      });

      it('\' hello \'.trim()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(' hello '.trim(), 'hello')]);
              }
            `),
        ]);
      });

      it('" hello ".trim()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(" hello ".trim(), 'hello')]);
              }
            `),
        ]);
      });

      it('` hello `.trim()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\` hello \`.trim(), 'hello')]);
              }
            `),
        ]);
      });
    });

    describe('startsWith', async () => {
      it('s.startsWith("hello")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.startsWith('hello'), true)]);
              }
            `),
        ]);
      });

      it('\'hello world\'.startsWith("hello")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.startsWith('hello'), true)]);
              }
            `),
        ]);
      });

      it('"hello world".startsWith("hello")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".startsWith('hello'), true)]);
              }
            `),
        ]);
      });

      it('`hello world`.startsWith("hello")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.startsWith('hello'), true)]);
              }
            `),
        ]);
      });
    });

    describe('endsWith', async () => {
      it('s.endsWith("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.endsWith('world'), true)]);
              }
            `),
        ]);
      });

      it('\'hello world\'.endsWith("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.endsWith('world'), true)]);
              }
            `),
        ]);
      });

      it('"hello world".endsWith("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".endsWith('world'), true)]);
              }
            `),
        ]);
      });

      it('`hello world`.endsWith("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.endsWith('world'), true)]);
              }
            `),
        ]);
      });

      it('videoContent.url?.endsWith(".mp3") - mp3 url returns MP3 format', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const videoContent = { url: 'https://example.com/audio.mp3' };
                const streamFormat = videoContent.url?.endsWith('.mp3') ? 'mp3' : 'hls';
                ht_return([ht_testResult(streamFormat, 'mp3')]);
              }
            `),
        ]);
      });

      it('videoContent.url?.endsWith(".mp3") - m3u8 url returns HLS format', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const videoContent = { url: 'https://example.com/stream.m3u8' };
                const streamFormat = videoContent.url?.endsWith('.mp3') ? 'mp3' : 'hls';
                ht_return([ht_testResult(streamFormat, 'hls')]);
              }
            `),
        ]);
      });

      it('videoContent.url?.endsWith(".mp3") - undefined url returns HLS format', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const videoContent: { url?: string } = {};
                const streamFormat = videoContent.url?.endsWith('.mp3') ? 'mp3' : 'hls';
                ht_return([ht_testResult(streamFormat, 'hls')]);
              }
            `),
        ]);
      });
    });

    describe('charAt', async () => {
      it('s.charAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.charAt(2), 'l')]);
              }
            `),
        ]);
      });

      it('\'hello\'.charAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.charAt(2), 'l')]);
              }
            `),
        ]);
      });

      it('"hello".charAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".charAt(2), 'l')]);
              }
            `),
        ]);
      });

      it('`hello`.charAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.charAt(2), 'l')]);
              }
            `),
        ]);
      });
    });

    describe('charCodeAt', async () => {
      it('s.charCodeAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.charCodeAt(2), 108)]);
              }
            `),
        ]);
      });

      it('\'hello\'.charCodeAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.charCodeAt(2), 108)]);
              }
            `),
        ]);
      });

      it('"hello".charCodeAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".charCodeAt(2), 108)]);
              }
            `),
        ]);
      });

      it('`hello`.charCodeAt(2)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.charCodeAt(2), 108)]);
              }
            `),
        ]);
      });
    });

    describe('padStart', async () => {
      it('s.padStart(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.padStart(10, 'a'), 'aaaaahello')]);
              }
            `),
        ]);
      });

      it('converts number to string and then does padStart(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const s = 123;
              const minutes = 12;
              const formattedMinutes = String(minutes).padStart(2, '0');

              ht_return([
                ht_testResult(String(s).padStart(10, 'a'), 'aaaaaaa123'),
                ht_testResult(formattedMinutes, '12'),

              ]);
            }
          `),
        ]);
      });

      it('\'hello\'.padStart(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.padStart(10, 'a'), 'aaaaahello')]);
              }
            `),
        ]);
      });

      it('"hello".padStart(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".padStart(10, 'a'), 'aaaaahello')]);
              }
            `),
        ]);
      });

      it('`hello`.padStart(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.padStart(10, 'a'), 'aaaaahello')]);
              }
            `),
        ]);
      });
    });

    describe('padEnd', async () => {
      it('s.padEnd(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.padEnd(10, 'a'), 'helloaaaaa')]);
              }
            `),
        ]);
      });

      it('\'hello\'.padEnd(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.padEnd(10, 'a'), 'helloaaaaa')]);
              }
            `),
        ]);
      });

      it('"hello".padEnd(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".padEnd(10, 'a'), 'helloaaaaa')]);
              }
            `),
        ]);
      });

      it('`hello`.padEnd(10, "a")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.padEnd(10, 'a'), 'helloaaaaa')]);
              }
            `),
        ]);
      });
    });

    describe('repeat', async () => {
      it('s.repeat(3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.repeat(3), 'hellohellohello')]);
              }
            `),
        ]);
      });

      it('\'hello\'.repeat(3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello'.repeat(3), 'hellohellohello')]);
              }
            `),
        ]);
      });

      it('"hello".repeat(3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello".repeat(3), 'hellohellohello')]);
              }
            `),
        ]);
      });

      it('`hello`.repeat(3)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello\`.repeat(3), 'hellohellohello')]);
              }
            `),
        ]);
      });
    });

    describe('includes', async () => {
      it('s.includes("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.includes('world'), true)]);
              }
            `),
        ]);
      });

      it('\'hello world\'.includes("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.includes('world'), true)]);
              }
            `),
        ]);
      });

      it('"hello world".includes("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".includes('world'), true)]);
              }
            `),
        ]);
      });

      it('`hello world`.includes("world")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.includes('world'), true)]);
              }
            `),
        ]);
      });
    });

    describe('lastIndexOf', async () => {
      it('s.lastIndexOf("o")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.lastIndexOf('o'), 7)]);
              }
            `),
        ]);
      });

      it('\'hello world\'.lastIndexOf("o")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.lastIndexOf('o'), 7)]);
              }
            `),
        ]);
      });

      it('"hello world".lastIndexOf("o")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".lastIndexOf('o'), 7)]);
              }
            `),
        ]);
      });

      it('`hello world`.lastIndexOf("o")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.lastIndexOf('o'), 7)]);
              }
            `),
        ]);
      });
    });

    describe('match', async () => {
      it('s.match(/world/)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.match(/world/), ['world'])]);
              }
            `),
        ]);
      });

      it('line.match(/URI="([^"]+)"/) should return the capture group as a string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
             function _main() {
               const line = 'URI="https://example.com"';
               const result = line.match(/URI="([^"]+)"/)?.[1];
               ht_return([
                  ht_testResult(result, "https://example.com")
               ]);
             }
            `),
        ]);
      });

      it('\'hello world\'.match(/world/)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.match(/world/), ['world'])]);
              }
            `),
        ]);
      });

      it('"hello world".match(/world/)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".match(/world/), ['world'])]);
              }
            `),
        ]);
      });

      it('`hello world`.match(/world/)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.match(/world/), ['world'])]);
              }
            `),
        ]);
      });
    });
    describe('replace', async () => {
      it('s.replace("world", "there")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.replace('world', 'there'), 'hello there')]);
              }
            `),
        ]);
      });

      it('\'hello world\'.replace("world", "there")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult('hello world'.replace('world', 'there'), 'hello there')]);
              }
            `),
        ]);
      });

      it('"hello world".replace("world", "there")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult("hello world".replace('world', 'there'), 'hello there')]);
              }
            `),
        ]);
      });

      it('`hello world`.replace("world", "there")', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([ht_testResult(\`hello world\`.replace('world', 'there'), 'hello there')]);
              }
            `),
        ]);
      });

      it('s.replace(/world/, "there") - regex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.replace(/world/, 'there'), 'hello there')]);
              }
            `),
        ]);
      });

      it('s.replace(/l/, "x") - first occurrence only', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.replace(/l/, 'x'), 'hexlo world')]);
              }
            `),
        ]);
      });

      it('s.replace("missing", "none") - no match', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.replace('missing', 'none'), 'hello world')]);
              }
            `),
        ]);
      });

      it('s.replace("", "start") - empty string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello';
                ht_return([ht_testResult(s.replace('', 'start'), 'starthello')]);
              }
            `),
        ]);
      });

      it('s.replace(/o/g, "0") - global regex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.replace(/o/g, '0'), 'hell0 w0rld')]);
              }
            `),
        ]);
      });

      it('s.replace(/L/i, "x") - case insensitive regex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const s = 'hello world';
                ht_return([ht_testResult(s.replace(/L/i, 'x'), 'hexlo world')]);
              }
            `),
        ]);
      });
    });
  });

  describe('replaceAll', async () => {
    it('s.replaceAll("l", "x") - replace all occurrences', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world';
              ht_return([ht_testResult(s.replaceAll('l', 'x'), 'hexxo worxd')]);
            }
          `),
      ]);
    });

    it('s.replaceAll("world", "there") - multiple occurrences', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world world';
              ht_return([ht_testResult(s.replaceAll('world', 'there'), 'hello there there')]);
            }
          `),
      ]);
    });

    it('s.replaceAll("", "x") - empty string inserts between all chars', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hi';
              ht_return([ht_testResult(s.replaceAll('', 'x'), 'xhxix')]);
            }
          `),
      ]);
    });

    it('s.replaceAll("", "start") - empty string with longer replacement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'ab';
              ht_return([ht_testResult(s.replaceAll('', 'start'), 'startastartbstart')]);
            }
          `),
      ]);
    });

    it('s.replaceAll("missing", "none") - no matches', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world';
              ht_return([ht_testResult(s.replaceAll('missing', 'none'), 'hello world')]);
            }
          `),
      ]);
    });

    it('s.replaceAll(/l/g, "x") - regex with global flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world';
              ht_return([ht_testResult(s.replaceAll(/l/g, 'x'), 'hexxo worxd')]);
            }
          `),
      ]);
    });

    it('s.replaceAll(/o/i, "0") - case insensitive regex', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'Hello World';
              ht_return([ht_testResult(s.replaceAll(/o/i, '0'), 'Hell0 W0rld')]);
            }
          `),
      ]);
    });

    it('s.replaceAll(/l/, "x") - regex without global flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world';
              ht_return([ht_testResult(s.replaceAll(/l/, 'x'), 'hexxo worxd')]);
            }
          `),
      ]);
    });

    it('s.replaceAll("ll", "y") - multi-character pattern', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world';
              ht_return([ht_testResult(s.replaceAll('ll', 'y'), 'heyo world')]);
            }
          `),
      ]);
    });

    it('s.replaceAll(" ", "") - remove all spaces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s = 'hello world again';
              ht_return([ht_testResult(s.replaceAll(' ', ''), 'helloworldagain')]);
            }
          `),
      ]);
    });
  });

  describe('instance string funcs on conditional code', async () => {
    it('s?.toUpperCase()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s: string | undefined = undefined;
              ht_return([ht_testResult(s?.toUpperCase(), undefined)]);
            }
          `),
      ]);
    });

    it('s?.toLowerCase()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const s: string | undefined = undefined;
              ht_return([ht_testResult(s?.toLowerCase(), undefined)]);
            }
          `),
      ]);
    });
  });

  describe('String class', () => {
    it('Can create a String instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const str = new String("hello");
            ht_return([
              ht_testResult(str.valueOf(), "hello")
            ]);
          }
        `)
      ]);
    });

    it('Can use string in a map and string instance function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const str = new String("hello") as string;
            const result = [str].map(s => s.toUpperCase());
            ht_return([
              ht_testResult(result, ["HELLO"])
            ]);
          }
        `)
      ]);
    });
  });
  it('Can use String constructor to map', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {

            const result = [1, 2, 3].map(String).join(",");
            ht_return([
              ht_testResult(result, "1,2,3")
            ]);
          }
        `)
    ]);
  });

  describe('StringMethodOnNonStringType diagnostic', () => {
    it('emits warning when toUpperCase is called on number (via any cast)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const n: number = 42;
            const result = (n as any).toUpperCase();
            ht_return([ht_testResult(result, '42')]);
          }
        `)
      ], /StringMethodOnNonStringType.*toUpperCase/);
    });

    it('emits warning when toLowerCase is called on boolean (via any cast)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const b: boolean = true;
            const result = (b as any).toLowerCase();
            ht_return([ht_testResult(result, 'true')]);
          }
        `)
      ], /StringMethodOnNonStringType.*toLowerCase/);
    });

    it('emits warning when toUpperCase is called on any', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x: any = 'hello';
            const result = x.toUpperCase();
            ht_return([ht_testResult(result, 'HELLO')]);
          }
        `)
      ], /StringMethodOnNonStringType.*toUpperCase/);
    });

    it('emits warning when trim is called on union type number|boolean (no string)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x: number | boolean = 42;
            const result = (x as any).trim();
            ht_return([ht_testResult(result, '42')]);
          }
        `)
      ], /StringMethodOnNonStringType.*trim/);
    });

    it('emits warning when value is typed as number (e.g. from row.data.title)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          interface Row { data?: { title?: string | number } }
          function _main() {
            const row: Row = { data: { title: 123 } };
            const rowDataTitle = row.data?.title ?? '';
            const title = (rowDataTitle as any).toUpperCase();
            ht_return([ht_testResult(title, '123')]);
          }
        `)
      ], /StringMethodOnNonStringType.*toUpperCase/);
    });

    it('does NOT warn for hasOwnProperty() on object', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const fields: Record<string, boolean> = { a: true };
            const hasA = fields.hasOwnProperty('a');
            ht_return([ht_testResult(hasA, true)]);
          }
        `)
      ]);
    });

    it('does NOT warn for toString() on number', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const n = 2020;
            const s = n.toString();
            ht_return([ht_testResult(s, '2020')]);
          }
        `)
      ]);
    });

    it('does NOT warn for toString() on boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const b = true;
            const s = b.toString();
            ht_return([ht_testResult(s, 'true')]);
          }
        `)
      ]);
    });

    it('does NOT warn for toString() on object', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const o: Record<string, number> = { a: 1 };
            const s = o.toString();
            ht_return([ht_testResult(typeof s, 'string')]);
          }
        `)
      ]);
    });

    it('does NOT warn for toString() on array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [1, 2, 3];
            const s = arr.toString();
            ht_return([ht_testResult(typeof s, 'string')]);
          }
        `)
      ]);
    });

    it('DOES warn for toString() on any (ambiguous type)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x: any = 42;
            const s = x.toString();
            ht_return([ht_testResult(s, '42')]);
          }
        `)
      ], /StringMethodOnNonStringType.*toString/);
    });

    it('does NOT warn when receiver type has the method (e.g. class method this.repeat())', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          class VideoPlayerState {
            repeat(): string {
              return 'repeated';
            }
          }
          function _main() {
            const player = new VideoPlayerState();
            const result = player.repeat();
            ht_return([ht_testResult(result, 'repeated')]);
          }
        `)
      ]);
    });

    it('code still runs correctly with hs_toString wrapper (suppress warning to verify runtime)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const n: number = 123;
            // hs:disable-next-line StringMethodOnNonStringType, HS-1163
            const result = (n as any).toUpperCase();
            ht_return([ht_testResult(result, '123')]);
          }
        `)
      ]);
    });
  });

  describe('Issue 8 validation: .toString() on any from Record<string, any>', () => {
    it('emits HS-1106 for .toString() on Record<string, any> property', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          type JsonData = Record<string, any>;
          function _main() {
            const item: JsonData = { userId: 123 };
            const filterId = "123";
            const result = item.userId.toString() === filterId;
            ht_return([ht_testResult(result, true)]);
          }
        `)
      ], /StringMethodOnNonStringType.*toString/);
    });
  });
});
