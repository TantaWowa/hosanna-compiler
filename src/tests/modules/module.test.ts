import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';


describe('Module tests', async () => {

  describe('General Module tests', async () => {
    it('Compiles module code', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { makeFive } from './maths';
        function _main(){
        const s = makeFive();
          ht_return([ht_testResult(s, 5)]);
        }
          `),
        new HsTestFile('source/maths.ts',
          `export function makeFive(){
          return sum(2,3);
        }
        function _init(){
            console.info("maths module initialized");
        }
        export function sum(a, b){
        // hs:disable-next-line HS-1163
        return a+b
        }
        _init();
        `),
      ]);
    });

    it('Supports cascading imports', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { module2Method } from './module2';
        function _main(){
          ht_return([ht_testResult(module2Method(), "hello world")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),
        new HsTestFile('source/module2.ts',
          `import { module1Method } from './module1';
          export function module2Method(){
          return module1Method() + " world";
        }
        `),
      ]);
    });

    it('Supports import renaming', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { module2Method as myMethod } from './module2';
        import { module2Method } from './module2';
        function _main(){
          ht_return([ht_testResult(myMethod(), "hello world")]);
          ht_return([ht_testResult(module2Method(), "hello world")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),
        new HsTestFile('source/module2.ts',
          `import { module1Method } from './module1';
          export function module2Method(){
          return module1Method() + " world";
        }
        `),
      ]);
    });

    it('Supports exporting cascading imports', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { module2Method } from './module2';
        function _main(){
          ht_return([ht_testResult(module2Method(), "hello world")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),
        new HsTestFile('source/module2.ts',
          `import { module1Method } from './module1';
          export function module2Method(){
          return module1Method() + " world";
        }
        `),
      ]);
    });

    it('Supports export assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/module2.ts',
          `import { module1Method } from './module1';
          export { module1Method };
          export function module2Method(){
          return module1Method() + " world";
        }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { module2Method } from './module2';
        function _main(){
          ht_return([ht_testResult(module2Method(), "hello world")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),

      ]);
    });

    it('exported module function will alias to real version', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/module2.ts',
          `import { module1Method } from './module1';
          export { module1Method };
          export function module2Method(){
          return module1Method() + " world";
        }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { module1Method } from './module2';
        function _main(){
          ht_return([ht_testResult(module1Method(), "hello")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),

      ]);
    });

    it('exported module function will alias to real version, via multiple redirects - WITHOUT NAMED ALIASING', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/module2.ts',
          `import { module1Method } from './module1';
          export { module1Method };
          export function module2Method(){
            return module1Method() + " world";
            }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { module1Method } from './module4';
        function _main(){
          ht_return([ht_testResult(module1Method(), "hello")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),
        new HsTestFile('source/module3.ts',
          `import { module1Method } from './module2';
          export { module1Method};
        `),
        new HsTestFile('source/module4.ts',
          `import { module1Method } from './module3';
          export { module1Method};
        `),

      ]);
    });

    it('supports redirect-only index files that re-export module items', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { makeGreeting, makeNumber } from './index';
        function _main(){
          ht_return([
            ht_testResult(makeGreeting(), "hello"),
            ht_testResult(makeNumber(), 7)
          ]);
        }
          `),
        new HsTestFile('source/index.ts',
          `export { makeGreeting } from './greeting';
        export * from './numbers';
        `),
        new HsTestFile('source/greeting.ts',
          `export function makeGreeting(){
          return "hello";
        }
        `),
        new HsTestFile('source/numbers.ts',
          `export function makeNumber(){
          return 7;
        }
        `),
      ]);
    });

    it('does not warn for redirect-only index files', async () => {
      const originalWarn = console.warn;
      const warningMessages: string[] = [];
      console.warn = (...args: unknown[]) => {
        warningMessages.push(args.join(' '));
      };

      const builder = new ProgramBuilder();
      try {
        await builder.runTestFiles([
          new HsTestFile('source/index.ts',
            `export { makeGreeting } from './greeting';
          export * from './numbers';
          `),
          new HsTestFile('source/greeting.ts',
            `export function makeGreeting(){
            return "hello";
          }
          `),
          new HsTestFile('source/numbers.ts',
            `export function makeNumber(){
            return 7;
          }
          `),
        ], false);
        const errorDiagnostics = builder.program.getDiagnostics().filter(diagnostic => diagnostic.severity === 1);
        expect(errorDiagnostics).toHaveLength(0);
      } finally {
        if (builder.program && typeof builder.program.cleanup === 'function') {
          builder.program.cleanup();
        }
        console.warn = originalWarn;
      }

      expect(warningMessages).not.toContainEqual(expect.stringContaining('No module items found in file'));
    });

    it(`normalizes illegal characters in module names`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { sayHello } from './decorators-roku';
            import { sayHello2 } from './decorators2@roku';
          function _main(){

            ht_return([
              ht_testResult(sayHello(), "hello"),
              ht_testResult(sayHello2(), "hello"),
            ]);
          }
          `),
        new HsTestFile('source/decorators-roku.ts',
          `
            export function sayHello() {
              return "hello";
            }
            `),
        new HsTestFile('source/decorators2@roku.ts',
          `
            export function sayHello2() {
              return "hello";
            }
            `)
      ])
    });

  });

  describe('module types', async () => {

    it('supports exported functions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { makeFive } from './maths';
        function _main(){
          const s = makeFive();
          ht_return([ht_testResult(s, 5)]);
        }
          `),
        new HsTestFile('source/maths.ts',
          `export function makeFive(){
          return sum(2,3);
        }
        function _init(){
            console.info("maths module initialized");
        }
        export function sum(a, b){
        // hs:disable-next-line HS-1163
        return a+b
        }
        _init();
        `),
      ]);
    });

    it('supports exported variables', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { myVar } from './maths';
        function _main(){
          const s = myVar;
          ht_return([ht_testResult(s, 5)]);
        }
          `),
        new HsTestFile('source/maths.ts',
          `export const myVar = 5;

        `),
      ]);
    });

    // END Module types
  });

  describe('import json', async () => {

    // babel will not compile these anyhow.
    it.skip('warns if you try to import json', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `import { getData } from './json-module';
          // hs:no-module
          function _main(){
            const s = getData();
            ht_return([ht_testResult(s, 5)]);
            }
            `),
        new HsTestFile('source/json-module.ts',
          `
              import data from './data.json';
              export function getData(){
                return data;
              }
        `),
        new HsTestFile('source/data.json',
          `{ "hello": "world"}`)
      ], /JsonImportsAreNotSupported.*/);
    });
  // END import json
  });

});
