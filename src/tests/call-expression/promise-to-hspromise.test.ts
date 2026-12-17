import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Tests for automatic Promise to HsPromise remapping.
 *
 * When TypeScript uses Promise (instantiation or static methods), it should be
 * automatically converted to use HsPromise via reflection. Supported methods
 * emit a warning, unsupported methods emit an error.
 */
describe('Promise to HsPromise remapping', () => {

  describe('new Promise() instantiation', () => {

    it('converts new Promise(executor) to hs_getClassByName("HsPromise")(executor)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = new Promise<void>((resolve) => resolve());
           }`)
      ], /PromiseConvertedToHsPromise.*new Promise\(\)/);
    });

    it('converts new Promise with resolve and reject', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = new Promise((resolve, reject) => {});
           }`)
      ], /PromiseConvertedToHsPromise.*new Promise\(\)/);
    });
  });

  describe('supported static methods (warning + conversion)', () => {

    it('converts Promise.resolve() to HsPromise.resolve()', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = Promise.resolve();
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.resolve\(\)/);
    });

    it('converts Promise.resolve(value) with argument', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = Promise.resolve(42);
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.resolve\(\)/);
    });

    it('converts Promise.reject(err)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = Promise.reject(new Error('fail'));
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.reject\(\)/);
    });

    it('converts Promise.all([p1, p2])', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p1 = Promise.resolve(1);
             const p2 = Promise.resolve(2);
             const all = Promise.all([p1, p2]);
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.all\(\)/);
    });

    it('converts Promise.race([p1, p2])', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p1 = Promise.resolve(1);
             const p2 = Promise.resolve(2);
             const race = Promise.race([p1, p2]);
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.race\(\)/);
    });

    it('converts Promise.allSettled([p1])', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p1 = Promise.resolve(1);
             const settled = Promise.allSettled([p1]);
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.allSettled\(\)/);
    });

    it('converts Promise.any([p1, p2])', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p1 = Promise.resolve(1);
             const p2 = Promise.resolve(2);
             const anyResult = Promise.any([p1, p2]);
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.any\(\)/);
    });

    it('converts (Promise).resolve() with parenthesized expression', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = (Promise).resolve();
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.resolve\(\)/);
    });

    it('converts (Promise as any).resolve() with type assertion', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const p = (Promise as any).resolve(42);
           }`)
      ], /PromiseConvertedToHsPromise.*Promise\.resolve\(\)/);
    });
  });

  describe('type positions (no error)', () => {

    it('allows Promise<void> in return type annotation', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface Config { configure(): Promise<void>; }
           class Impl implements Config {
             async configure(): Promise<void> { return Promise.resolve(); }
           }
           function _main() {
             const p = new Impl().configure();
           }`)
      ], /PromiseConvertedToHsPromise/); // Only from Promise.resolve(), not from type annotations
    });

    it('allows Promise<void>[] in variable type annotation', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const initPromises: Promise<void>[] = [];
             initPromises.push(Promise.resolve());
           }`)
      ], /PromiseConvertedToHsPromise/); // Only from Promise.resolve(), not from type
    });
  });

  describe('unsupported static methods (error)', () => {

    it('emits error for unsupported static method with string literal computed property', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const result = Promise['withResolvers']();
           }`)
      ], /PromiseStaticMethodNotSupported.*withResolvers/);
    });

  });

  describe('runtime execution with mock HsPromise', () => {

    it('new Promise() executes correctly with HsPromise class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           export class HsPromise<T> {
             value?: T;
             constructor(executor?: (resolve: (v: T) => void, reject: (e: any) => void) => void) {
               if (executor) {
                 executor((v: T) => { this.value = v; }, () => {});
               }
             }
           }

           function _main() {
             const p = new Promise<number>((resolve) => resolve(42));
             ht_return([
               ht_testResult((p as any).value, 42, 'HsPromise constructor received resolve(42)'),
             ]);
           }`),
      ], undefined, true, /PromiseConvertedToHsPromise/, true);
    });

    it('Promise.resolve() executes correctly with HsPromise.resolve()', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           export class HsPromise<T> {
             value?: T;
             constructor(executor?: (resolve: (v: T) => void) => void) {
               if (executor) executor((v: T) => { this.value = v; });
             }
             static resolve<T>(value?: T): HsPromise<T> {
               return new HsPromise<T>((resolve) => resolve(value as T));
             }
           }

           function _main() {
             const p = Promise.resolve(99);
             ht_return([
               ht_testResult((p as any).value, 99, 'HsPromise.resolve(99) returned expected value'),
             ]);
           }`),
      ], undefined, true, /PromiseConvertedToHsPromise/, true);
    });
  });
});
