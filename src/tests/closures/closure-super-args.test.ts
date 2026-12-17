import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Closures created inside super() arguments must capture bare constructor
// params of the subclass ctor. Documented failure: hosanna-ui level scenes
// had to assign function-valued properties after super() because a closure
// passed in the super() options object lost the capture of the bare ctor
// param (it was uninitialized on device).

describe('closures in super() arguments', async () => {
  it('captures a bare ctor param in a closure passed via super() options object', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class Base {
          handler: (x: string) => string;
          constructor(options: { handler: (x: string) => string }) {
            this.handler = options.handler;
          }
          run(x: string): string {
            return this.handler(x);
          }
        }
        class Child extends Base {
          constructor(name: string) {
            super({ handler: (x) => name + ':' + x });
          }
        }
        function _main() {
          const s = new Child('pre');
          ht_return([
            ht_testResult(s.run('a'), 'pre:a', 'closure in super() arg captures bare ctor param'),
          ]);
        }
      `)
    ]);
  });

  it('captures a bare ctor param in a closure passed directly as super() argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class Base {
          handler: (x: number) => number;
          constructor(handler: (x: number) => number) {
            this.handler = handler;
          }
        }
        class Child extends Base {
          constructor(offset: number) {
            super((x) => x + offset);
          }
        }
        function _main() {
          const s = new Child(10);
          ht_return([
            ht_testResult(s.handler(5), 15, 'closure as direct super() arg captures bare ctor param'),
          ]);
        }
      `)
    ]);
  });

  it('captures both a bare ctor param and this-state in a super() arg closure', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class Base {
          resolve: (key: string) => string;
          constructor(options: { resolve: (key: string) => string }) {
            this.resolve = options.resolve;
          }
        }
        class Child extends Base {
          private prefix = 'p';
          constructor(bundleId: string) {
            super({ resolve: (key) => bundleId + '/' + key });
          }
          lookup(key: string): string {
            return this.resolve(key);
          }
        }
        function _main() {
          const s = new Child('bundle-1');
          ht_return([
            ht_testResult(s.lookup('asset'), 'bundle-1/asset', 'super() arg closure resolves with captured ctor param'),
          ]);
        }
      `)
    ]);
  });

  it('captures a bare parameter property in a super() options-object closure (level-scene shape)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function resolveUri(context: { bundleId: string }, key: string): string {
          return context.bundleId + '/' + key;
        }
        interface SceneContext {
          bundleId: string;
          screenWidth?: number;
        }
        class Base {
          width: number;
          resolveAssetUri: (key: string) => string;
          constructor(options: { width: number, resolveAssetUri: (key: string) => string }) {
            this.width = options.width;
            this.resolveAssetUri = options.resolveAssetUri;
          }
        }
        class Child extends Base {
          constructor(private readonly context: SceneContext) {
            super({
              width: context.screenWidth ? context.screenWidth : 1280,
              resolveAssetUri: (key) => resolveUri(context, key),
            });
          }
          resolve(key: string): string {
            return this.resolveAssetUri(key);
          }
        }
        function _main() {
          const s = new Child({ bundleId: 'b1' });
          ht_return([
            ht_testResult(s.width, 1280, 'non-closure super() option computed from ctor param'),
            ht_testResult(s.resolve('asset'), 'b1/asset', 'super() arg closure captures bare parameter property'),
          ]);
        }
      `)
    ], undefined, true);
  });

  it('captures a bare parameter property in a super() closure across module files', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/base.ts', `
        export interface BaseOptions {
          width?: number;
          resolveAssetUri?: (key: string) => string;
        }
        export class Base {
          width: number;
          protected resolveAssetUri?: (key: string) => string;
          constructor(options: BaseOptions) {
            this.width = options.width ? options.width : 1280;
            this.resolveAssetUri = options.resolveAssetUri;
          }
          resolve(key: string): string {
            return this.resolveAssetUri ? this.resolveAssetUri(key) : 'none';
          }
        }
      `),
      new HsTestFile('source/util.ts', `
        export function resolveUri(context: { bundleId: string }, key: string): string {
          return context.bundleId + '/' + key;
        }
      `),
      new HsTestFile('source/child.ts', `
        import { Base } from './base';
        import { resolveUri } from './util';
        export interface SceneContext {
          bundleId: string;
          screenWidth?: number;
        }
        export class Child extends Base {
          constructor(private readonly context: SceneContext) {
            super({
              width: context.screenWidth ? context.screenWidth : 1280,
              resolveAssetUri: (key) => resolveUri(context, key),
            });
          }
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Child } from './child';
        function _main() {
          const s = new Child({ bundleId: 'b1' });
          ht_return([
            ht_testResult(s.resolve('asset'), 'b1/asset', 'cross-file super() arg closure captures bare parameter property'),
          ]);
        }
      `)
    ]);
  });

  it('captures a bare parameter property in a super() closure through a multi-level chain', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/root.ts', `
        export class Root {
          tag = 'root';
        }
      `),
      new HsTestFile('source/base.ts', `
        import { Root } from './root';
        export interface BaseOptions {
          width?: number;
          resolveAssetUri?: (key: string) => string;
        }
        export class Base extends Root {
          width: number;
          protected resolveAssetUri?: (key: string) => string;
          constructor(options: BaseOptions) {
            super();
            this.width = options.width ? options.width : 1280;
            this.resolveAssetUri = options.resolveAssetUri;
          }
          resolve(key: string): string {
            return this.resolveAssetUri ? this.resolveAssetUri(key) : 'none';
          }
        }
      `),
      new HsTestFile('source/util.ts', `
        export function resolveUri(context: { bundleId: string }, key: string): string {
          return context.bundleId + '/' + key;
        }
      `),
      new HsTestFile('source/child.ts', `
        import { Base } from './base';
        import { resolveUri } from './util';
        export interface SceneContext {
          bundleId: string;
          screenWidth?: number;
        }
        export class Child extends Base {
          constructor(private readonly context: SceneContext) {
            super({
              width: context.screenWidth ? context.screenWidth : 1280,
              resolveAssetUri: (key) => resolveUri(context, key),
            });
          }
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Child } from './child';
        function _main() {
          const s = new Child({ bundleId: 'b1' });
          ht_return([
            ht_testResult(s.resolve('asset'), 'b1/asset', 'multi-level super() arg closure captures bare parameter property'),
          ]);
        }
      `)
    ]);
  });
});
