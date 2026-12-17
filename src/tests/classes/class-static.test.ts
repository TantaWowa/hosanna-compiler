import { describe, it, expect } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Class tests', async () => {
  describe('Static classes', async () => {
    it(`correctly identifies static references and does not think all class member references are static!`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {SimpleStaticClass} from './SimpleStaticClass';
          function _main(){
            // @ts-expect-error
            hs_native_roku(\`
            ? " I AM SOME CUSTOM ROKU CODE"
            print "MODULE"
            print __hs_m_SimpleStaticClass_2()
            ? " FUNC IS" __hs_m_SimpleStaticClass_2().__hs_getStaticMember
            ? " I AM SOME CUSTOM ROKU CODE END"
            \`);
            let a = SimpleStaticClass.count;
            SimpleStaticClass.count++;
            let b = SimpleStaticClass.count;
            SimpleStaticClass.count = 10;
            let c = SimpleStaticClass.count;
            ht_return([
              ht_testResult(true, true),
              ht_testResult(a, 0),
              ht_testResult(b, 1),
              ht_testResult(c, 10)

            ]);
          }
          `),
        new HsTestFile('source/SimpleStaticClass.ts', `
export class SimpleStaticClass {
  static count = 0;
  count = 0;
}
          `)
      ])
    });

    it('Handles unassigned statics', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {Person} from './Person';
          function _main(){
          ht_return([
            ht_testResult(true, true)
            ]);
          }
        `),
        new HsTestFile('source/Person.ts',
          `
          export class Person {
            static sharedInstance: Person;
          }
        `),
      ]);
    });

    it(`Support for static class members, settings and getting`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            ht_return([
              ht_testResult(true, true),
            ]);
          }
          `),
        new HsTestFile('source/IObserver.ts',
          `
          export interface IObserver {
  _oid?: string;
}

export interface IObservable {
  _oid?: string;
  [key: string]: any;

  observe(field: string, observer: IObserver, callback: IObserverCallback, options?: IObserverOptions): void;

  unobserve(field: string, observer: IObserver): void;

  unobserveAll(): void;
}

export enum ObserverSendMode {
  Value = "value",
  Source = "source",
  None = "none",
  Both = "both"
}

export interface IObserverOptions {
  immediate?: boolean;
  once?: boolean;
  sendMode?: ObserverSendMode;
}

export type IObserverCallback = ((value?: any, observable?: IObservable) => void);

            `),
        new HsTestFile('source/ObserverManager.ts', `
import { IObserverCallback, IObserverOptions, IObservable, IObserver, ObserverSendMode } from './IObserver';

         export class ObserverManager {
  private static instance: ObserverManager = new ObserverManager();
  private observers: Map<string, Map<string, Set<{ observerId: string, callback: IObserverCallback, options: IObserverOptions }>>> = new Map();
  private batchedObserverUpdates: Map<string, { source: IObservable, value: any }> = new Map();
  private nextId = 0;


  private getObserverId(target: IObservable | IObserver): string {
    if (!target._oid) {
      this.nextId++;
      target._oid = \`observer-\${this.nextId}\`;
    }
      ObserverManager.getInstance();
      const a = ObserverManager.instance;
      ObserverManager.instance = null;
      console.info(ObserverManager.instance);
      console.info(ObserverManager.getInstance());
    return target._oid;
  }

  private constructor() { }

  //FIXME - static support
  public static getInstance(): ObserverManager {
    return ObserverManager.instance;
  }
  public static resetInstance() {
    ObserverManager.instance = new ObserverManager();
    ObserverManager.instance = [
    100,
    200,
    300] as any;
  }

          }
          `)
      ])
    });

    it('Supports static class method with optional param', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { StaticUtils } from './StaticUtils';
          function _main() {

            ht_return([
              ht_testResult(StaticUtils.sayText("Hello, World!", 5), 'Args: Hello, World!, Priority: 5, Origin: None, Flush Previous: false'),
            ]);
          }
          `),
        new HsTestFile('source/StaticUtils.ts',
          `
          export class StaticUtils {
            static sayText(
  text: string,
  priority = 10,
  origin?: string,
  flushPrevious = false
): string {
  return "Args: " + text + ", Priority: " + priority + ", Origin: " + (origin || "None") + ", Flush Previous: " + flushPrevious;
            }
          }
          `)
      ]);
    });

    /**
     * AppUtils.sayText scenario: static method with optional param (origin?) between params with defaults.
     * Verifies both runtime behavior and that transpiled BRS emits origin = invalid in the signature.
     */
    it('static method with optional param (origin?) emits origin = invalid and runs correctly', async () => {
      const testFiles = [
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { AppUtils } from './AppUtils';
          function _main() {
            // 2 args: text, priority - origin and flushPrevious use defaults
            const r1 = AppUtils.sayText("Hi", 5);
            // 3 args: text, priority, origin
            const r2 = AppUtils.sayText("Hi", 5, { id: "view-1" });
            // 4 args: all explicit
            const r3 = AppUtils.sayText("Hi", 5, { id: "view-2" }, true);
            ht_return([
              ht_testResult(r1, 'Args: Hi, Priority: 5, Origin: None, Flush Previous: false'),
              ht_testResult(r2, 'Args: Hi, Priority: 5, Origin: view-1, Flush Previous: false'),
              ht_testResult(r3, 'Args: Hi, Priority: 5, Origin: view-2, Flush Previous: true'),
            ]);
          }
          `),
        new HsTestFile('source/AppUtils.ts',
          `
          export interface IView { id?: string; }
          export class AppUtils {
            static sayText(
              text: string,
              priority = 10,
              origin?: IView,
              flushPrevious = false
            ): string {
              return "Args: " + text + ", Priority: " + priority + ", Origin: " + (origin?.id || "None") + ", Flush Previous: " + flushPrevious;
            }
          }
          `)
      ];

      // Runtime: verify correct behavior
      await transpileAndRunBrs(testFiles);

      // Transpile assertion: emitted BRS must have origin = invalid in sayText signature
      const builder = new ProgramBuilder();
      await builder.runTestFiles(testFiles, false);
      expect(builder.program.getDiagnostics().filter((d) => d.severity === 1).length).toBe(0);

      const allBrs = Object.values(builder.program.files)
        .map((f) => f.transpiledCode || '')
        .join('\n');
      const sayTextHasOriginInvalid = /sayText.*?=.*?function\s*\([^)]*origin\s*=\s*invalid/.test(allBrs);
      expect(sayTextHasOriginInvalid, 'transpiled BRS should emit origin = invalid in sayText function signature').toBe(true);
    });

    it('Supports static class method with variadic args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { StaticUtils } from './StaticUtils';
          function _main() {

            ht_return([
              ht_testResult(StaticUtils.sayText("Hello", "World", "!"), 'Args: Hello, World, !'),
            ]);
          }
          `),
        new HsTestFile('source/StaticUtils.ts',
          `
          export class StaticUtils {
            static sayText(...args: any[]): string {
              return "Args: " + args.join(", ");
            }
          }
          `)
      ]);
    });

    it(`Support for static class members, settings and getting`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            ht_return([
              ht_testResult(true, true),
            ]);
          }
          `),
        new HsTestFile('source/IObserver.ts',
          `
          export interface IObserver {
  _oid?: string;
}

export interface IObservable {
  _oid?: string;
  [key: string]: any;

  observe(field: string, observer: IObserver, callback: IObserverCallback, options?: IObserverOptions): void;

  unobserve(field: string, observer: IObserver): void;

  unobserveAll(): void;
}

export enum ObserverSendMode {
  Value = "value",
  Source = "source",
  None = "none",
  Both = "both"
}

export interface IObserverOptions {
  immediate?: boolean;
  once?: boolean;
  sendMode?: ObserverSendMode;
}

export type IObserverCallback = ((value?: any, observable?: IObservable) => void);

            `),
        new HsTestFile('source/ObserverManager.ts', `
import { IObserverCallback, IObserverOptions, IObservable, IObserver, ObserverSendMode } from './IObserver';

    export class ObserverManager {
      private static instance: ObserverManager = new ObserverManager();
      private observers: Map<string, Map<string, Set<{ observerId: string, callback: IObserverCallback, options: IObserverOptions }>>> = new Map();
      private batchedObserverUpdates: Map<string, { source: IObservable, value: any }> = new Map();
      private nextId = 0;


      private getObserverId(target: IObservable | IObserver): string {
        if (!target._oid) {
          this.nextId++;
          target._oid = \`observer-\${this.nextId}\`;
        }
          ObserverManager.getInstance();
          const a = ObserverManager.instance;
          ObserverManager.instance = null;
          console.info(ObserverManager.instance);
          console.info(ObserverManager.getInstance());
        return target._oid;
      }

      private constructor() { }

      //FIXME - static support
      public static getInstance(): ObserverManager {
        return ObserverManager.instance;
      }
      public static resetInstance() {
        console.info(\`is valid \${ObserverManager.verify()}\`);
        ObserverManager.instance = new ObserverManager();
        ObserverManager.instance = [
        100,
        200,
        300] as any;
      }

      static verify() {
        return true;
      }

    }
          `)
      ])
    });


    it('supports this for static field access in static methods', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { AppUtils } from './AppUtils';
        import { PlatformType } from './PlatformType';

        function _main() {

          // Register a service
          AppUtils.register('testService', { value: 42 });

          // Resolve the service
          const resolvedService = AppUtils.resolve<{ value: number }>('testService');

          // Check the platform
          const platform = AppUtils.getPlatform();

          ht_return([
            ht_testResult(resolvedService.value, 42),
            ht_testResult(platform, PlatformType.Roku)
          ]);
        }
        `),
        new HsTestFile('source/AppUtils.ts',
          `import { PlatformType } from './PlatformType';

        export class AppUtils {
          private __hs_global = {
            __hs_container: {} as Record<string, any>
          };
          private static instance: AppUtils = new AppUtils();

          static getPlatform(): PlatformType {
            hs_native_roku('return "roku"');
            return PlatformType.Web;
          }

          static resolve<T>(key: string): T {
            return this.instance.__hs_global.__hs_container[key] as T;
          }

          static register(key: string, service: any) {
            this.instance.__hs_global.__hs_container[key] = service;
          }
        }
        `),
        new HsTestFile('source/PlatformType.ts',
          `export enum PlatformType {
          Web = 'web',
          Roku = 'roku'
        }
        `)
      ]);
    });

    it('this and ClassName produce same result for static method calls', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Greeter } from './Greeter';

          function _main() {
            ht_return([
              ht_testResult(Greeter.hello(), 'hello'),
              ht_testResult(Greeter.helloViaClassName(), 'hello')
            ]);
          }
          `),
        new HsTestFile('source/Greeter.ts',
          `export class Greeter {
            static hello() {
              return this.greet('hello');
            }
            static helloViaClassName() {
              return Greeter.greet('hello');
            }
            static greet(greeting: string) {
              return greeting;
            }
          }`)
      ]);
    });

    it('resolves this in static methods for export default class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import DefaultGreeter from './DefaultGreeter';

          function _main() {
            ht_return([
              ht_testResult(DefaultGreeter.hello(), 'hello'),
              ht_testResult(DefaultGreeter.helloViaThis(), 'hello')
            ]);
          }
          `),
        new HsTestFile('source/DefaultGreeter.ts',
          `export default class DefaultGreeter {
            static hello() {
              return DefaultGreeter.greet('hello');
            }
            static helloViaThis() {
              return this.greet('hello');
            }
            static greet(greeting: string) {
              return greeting;
            }
          }`)
      ]);
    });

    it('resolves default import from combined import (import X, { Y }) when re-exported', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Greeter } from './MiddleModule';

          function _main() {
            ht_return([
              ht_testResult(Greeter.hello(), 'hello'),
              ht_testResult(Greeter.greet('world'), 'world')
            ]);
          }
          `),
        new HsTestFile('source/MiddleModule.ts',
          `import Greeter, { GREETER_LABEL } from './GreeterModule';
          export { Greeter, GREETER_LABEL };`),
        new HsTestFile('source/GreeterModule.ts',
          `export default class Greeter {
            static hello() { return 'hello'; }
            static greet(name: string) { return name; }
          }
          export const GREETER_LABEL = 'greeter';`)
      ]);
    });

    it('this resolves static property access in static methods', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Counter } from './Counter';

          function _main() {
            ht_return([
              ht_testResult(Counter.increment(), 1),
              ht_testResult(Counter.increment(), 2),
              ht_testResult(Counter.getCount(), 2)
            ]);
          }
          `),
        new HsTestFile('source/Counter.ts',
          `export class Counter {
            static count = 0;
            static increment() {
              this.count = this.count + 1;
              return this.count;
            }
            static getCount() {
              return this.count;
            }
          }`)
      ]);
    });

    it('should correctly resolve and register services when class name is used', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { AppUtils } from './AppUtils';
        import { PlatformType } from './PlatformType';

        function _main() {

          // Register a service
          AppUtils.register('testService', { value: 42 });

          // Resolve the service
          const resolvedService = AppUtils.resolve<{ value: number }>('testService');

          // Check the platform
          const platform = AppUtils.getPlatform();

          ht_return([
            ht_testResult(resolvedService.value, 42),
            ht_testResult(platform, PlatformType.Roku)
          ]);
        }
        `),
        new HsTestFile('source/AppUtils.ts',
          `import { PlatformType } from './PlatformType';

        export class AppUtils {
        constructor(){
        console.info('>>>> CREATING');
        console.info('__hs_global is: ', this.__hs_global);
        }
          //hack to get global working
          private __hs_global = {
            __hs_container: {}
          };

          private static instance: AppUtils = new AppUtils();


          /**
           * Detects the current running platform.
           * @returns {PlatformType} The type of the platform.
           */
          static getPlatform(): PlatformType {
            hs_native_roku('return "roku"');

            return PlatformType.Web;
          }

          static resolve<T>(key: string): T {
            return AppUtils.instance.__hs_global.__hs_container[key] as T;
          }

          static register(key: string, service: any) {
          console.info('>>>> REGISTERING');
            AppUtils.instance.__hs_global.__hs_container[key] = service;
          }
        }
        `),
        new HsTestFile('source/PlatformType.ts',
          `export enum PlatformType {
          Web = 'web',
          Roku = 'roku'
        }
        `)
      ]);
    });

    it('Supports static getters and setters', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            _hid?: string;
          }
          import { AppUtils } from './AppUtils';
          function _main(){
            // Test static getter access
            const instance1 = AppUtils.instance;
            const instance2 = AppUtils.instance;

            // Test that getter returns the same instance (singleton pattern)
            const sameInstance = instance1 === instance2;

            // Test static setter
            AppUtils.value = 42;
            const getValue = AppUtils.value;

            // Test getter/setter pair
            AppUtils.count = 10;
            const count1 = AppUtils.count;
            AppUtils.count = 20;
            const count2 = AppUtils.count;

            ht_return([
              ht_testResult(sameInstance, true),
              ht_testResult(getValue, 42),
              ht_testResult(count1, 10),
              ht_testResult(count2, 20)
            ]);
          }
          `),
        new HsTestFile('source/AppUtils.ts', `
          export class AppUtils {
            private static _instance: AppUtils | undefined;
            private static _value: number = 0;
            private static _count: number = 0;

            static get instance(): AppUtils {
              if (AppUtils._instance === undefined) {
                AppUtils._instance = new AppUtils();
              }
              return AppUtils._instance;
            }

            static get value(): number {
              return AppUtils._value;
            }

            static set value(newValue: number) {
              AppUtils._value = newValue;
            }

            static get count(): number {
              return AppUtils._count;
            }

            static set count(newValue: number) {
              AppUtils._count = newValue;
            }
          }
          `)
      ])
    });

    it('Supports static getter-only access', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Config } from './Config';
          function _main(){
            const apiUrl = Config.apiUrl;
            const version = Config.version;

            ht_return([
              ht_testResult(apiUrl, "https://api.example.com"),
              ht_testResult(version, "1.0.0")
            ]);
          }
          `),
        new HsTestFile('source/Config.ts', `
          export class Config {
            static get apiUrl(): string {
              return "https://api.example.com";
            }

            static get version(): string {
              return "1.0.0";
            }
          }
          `)
      ])
    });

    it('Supports static setter-only assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Logger } from './Logger';
          function _main(){
            Logger.logLevel = "debug";
            Logger.logLevel = "info";

            ht_return([
              ht_testResult(true, true)
            ]);
          }
          `),
        new HsTestFile('source/Logger.ts', `
          export class Logger {
            private static _logLevel: string = "info";

            static set logLevel(level: string) {
              Logger._logLevel = level;
            }

            static getLogLevel(): string {
              return Logger._logLevel;
            }
          }
          `)
      ])
    });

    it('Supports static getter then setter (getter defined first)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { ConfigManager } from './ConfigManager';
          function _main(){
            // Test getter first (defined before setter in class)
            const initialValue = ConfigManager.apiKey;

            // Test setter
            ConfigManager.apiKey = "new-key-123";
            const afterSet = ConfigManager.apiKey;

            // Test setter again
            ConfigManager.apiKey = "another-key-456";
            const afterSecondSet = ConfigManager.apiKey;

            ht_return([
              ht_testResult(initialValue, "default-key"),
              ht_testResult(afterSet, "new-key-123"),
              ht_testResult(afterSecondSet, "another-key-456")
            ]);
          }
          `),
        new HsTestFile('source/ConfigManager.ts', `
          export class ConfigManager {
            private static _apiKey: string = "default-key";

            // Getter defined first
            static get apiKey(): string {
              return ConfigManager._apiKey;
            }

            // Setter defined second
            static set apiKey(value: string) {
              ConfigManager._apiKey = value;
            }
          }
          `)
      ])
    });

    it('Supports static setter then getter (setter defined first)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Settings } from './Settings';
          function _main(){
            // Test setter first (setter defined before getter in class)
            Settings.theme = "dark";
            const theme1 = Settings.theme;

            // Test setter again
            Settings.theme = "light";
            const theme2 = Settings.theme;

            // Test getter
            const finalTheme = Settings.theme;

            ht_return([
              ht_testResult(theme1, "dark"),
              ht_testResult(theme2, "light"),
              ht_testResult(finalTheme, "light")
            ]);
          }
          `),
        new HsTestFile('source/Settings.ts', `
          export class Settings {
            private static _theme: string = "default";

            // Setter defined first
            static set theme(value: string) {
              Settings._theme = value;
            }

            // Getter defined second
            static get theme(): string {
              return Settings._theme;
            }
          }
          `)
      ])
    });

    it('Supports multiple static getter/setter pairs without collisions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MultiProperty } from './MultiProperty';
          function _main(){
            // Test first property (getter first, then setter)
            const val1a = MultiProperty.prop1;
            MultiProperty.prop1 = 100;
            const val1b = MultiProperty.prop1;

            // Test second property (setter first, then getter)
            MultiProperty.prop2 = 200;
            const val2a = MultiProperty.prop2;
            MultiProperty.prop2 = 300;
            const val2b = MultiProperty.prop2;

            // Test third property (getter only)
            const val3 = MultiProperty.prop3;

            ht_return([
              ht_testResult(val1a, 10),
              ht_testResult(val1b, 100),
              ht_testResult(val2a, 200),
              ht_testResult(val2b, 300),
              ht_testResult(val3, 999)
            ]);
          }
          `),
        new HsTestFile('source/MultiProperty.ts', `
          export class MultiProperty {
            private static _prop1: number = 10;
            private static _prop2: number = 20;

            // Property 1: getter first, then setter
            static get prop1(): number {
              return MultiProperty._prop1;
            }
            static set prop1(value: number) {
              MultiProperty._prop1 = value;
            }

            // Property 2: setter first, then getter
            static set prop2(value: number) {
              MultiProperty._prop2 = value;
            }
            static get prop2(): number {
              return MultiProperty._prop2;
            }

            // Property 3: getter only
            static get prop3(): number {
              return 999;
            }
          }
          `)
      ])
    });

    it('Supports update expressions (++/--) on static setters with getters', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Counter } from './Counter';
          function _main(){
            // Test prefix increment on static setter with getter
            Counter.value = 10;
            const beforePrefix = Counter.value;
            const resultPrefix = ++Counter.value;
            const afterPrefix = Counter.value;

            // Test postfix increment on static setter with getter
            Counter.value = 20;
            const beforePostfix = Counter.value;
            const resultPostfix = Counter.value++;
            const afterPostfix = Counter.value;

            // Test prefix decrement on static setter with getter
            Counter.value = 30;
            const beforePrefixDec = Counter.value;
            const resultPrefixDec = --Counter.value;
            const afterPrefixDec = Counter.value;

            // Test postfix decrement on static setter with getter
            Counter.value = 40;
            const beforePostfixDec = Counter.value;
            const resultPostfixDec = Counter.value--;
            const afterPostfixDec = Counter.value;

            ht_return([
              ht_testResult(beforePrefix, 10),
              ht_testResult(resultPrefix, 11),
              ht_testResult(afterPrefix, 11),
              ht_testResult(beforePostfix, 20),
              ht_testResult(resultPostfix, 20),
              ht_testResult(afterPostfix, 21),
              ht_testResult(beforePrefixDec, 30),
              ht_testResult(resultPrefixDec, 29),
              ht_testResult(afterPrefixDec, 29),
              ht_testResult(beforePostfixDec, 40),
              ht_testResult(resultPostfixDec, 40),
              ht_testResult(afterPostfixDec, 39)
            ]);
          }
          `),
        new HsTestFile('source/Counter.ts', `
          export class Counter {
            private static _value: number = 0;

            static get value(): number {
              return Counter._value;
            }

            static set value(newValue: number) {
              Counter._value = newValue;
            }
          }
          `)
      ])
    });

    it('Supports update expressions (++/--) on static setters reading underlying field directly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Accumulator } from './Accumulator';
          function _main(){
            // Initialize the value first
            Accumulator.total = 5;

            // Test prefix increment on static setter (reads underlying _total field directly)
            ++Accumulator.total;
            const afterPrefix = Accumulator.getTotal();

            // Test postfix increment
            Accumulator.total++;
            const afterPostfix = Accumulator.getTotal();

            // Test prefix decrement
            --Accumulator.total;
            const afterPrefixDec = Accumulator.getTotal();

            // Test postfix decrement
            Accumulator.total--;
            const afterPostfixDec = Accumulator.getTotal();

            ht_return([
              ht_testResult(afterPrefix, 6),
              ht_testResult(afterPostfix, 7),
              ht_testResult(afterPrefixDec, 6),
              ht_testResult(afterPostfixDec, 5)
            ]);
          }
          `),
        new HsTestFile('source/Accumulator.ts', `
          export class Accumulator {
            private static _total: number = 0;

            static get total(): number {
              return Accumulator._total;
            }

            static set total(newValue: number) {
              Accumulator._total = newValue;
            }

            static getTotal(): number {
              return Accumulator._total;
            }
          }
          `)
      ])
    });

    it('Supports multiple update expressions on static setters in sequence', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Score } from './Score';
          function _main(){
            Score.points = 100;
            Score.points++;
            Score.points++;
            Score.points--;
            const final = Score.points;

            ht_return([
              ht_testResult(final, 101)
            ]);
          }
          `),
        new HsTestFile('source/Score.ts', `
          export class Score {
            private static _points: number = 0;

            static get points(): number {
              return Score._points;
            }

            static set points(newValue: number) {
              Score._points = newValue;
            }
          }
          `)
      ])
    });

    it('Supports compound assignment operators (+=, -=, *=, /=) on static setters with getters', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Counter } from './Counter';
          function _main(){
            // Initialize value
            Counter.value = 10;
            const initial = Counter.value;

            // Test += operator
            Counter.value += 5;
            const afterAdd = Counter.value;

            // Test -= operator
            Counter.value -= 3;
            const afterSubtract = Counter.value;

            // Test *= operator
            Counter.value *= 2;
            const afterMultiply = Counter.value;

            // Test /= operator
            Counter.value /= 4;
            const afterDivide = Counter.value;

            ht_return([
              ht_testResult(initial, 10),
              ht_testResult(afterAdd, 15),
              ht_testResult(afterSubtract, 12),
              ht_testResult(afterMultiply, 24),
              ht_testResult(afterDivide, 6)
            ]);
          }
          `),
        new HsTestFile('source/Counter.ts', `
          export class Counter {
            private static _value: number = 0;

            static get value(): number {
              return Counter._value;
            }

            static set value(newValue: number) {
              Counter._value = newValue;
            }
          }
          `)
      ])
    });

    it('Supports compound assignment operators on static setters reading underlying field directly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Accumulator } from './Accumulator';
          function _main(){
            // Initialize the value first
            Accumulator.total = 20;

            // Test += operator
            Accumulator.total += 10;
            const afterAdd = Accumulator.getTotal();

            // Test -= operator
            Accumulator.total -= 5;
            const afterSubtract = Accumulator.getTotal();

            // Test *= operator
            Accumulator.total *= 2;
            const afterMultiply = Accumulator.getTotal();

            // Test /= operator
            Accumulator.total /= 5;
            const afterDivide = Accumulator.getTotal();

            ht_return([
              ht_testResult(afterAdd, 30),
              ht_testResult(afterSubtract, 25),
              ht_testResult(afterMultiply, 50),
              ht_testResult(afterDivide, 10)
            ]);
          }
          `),
        new HsTestFile('source/Accumulator.ts', `
          export class Accumulator {
            private static _total: number = 0;

            static get total(): number {
              return Accumulator._total;
            }

            static set total(newValue: number) {
              Accumulator._total = newValue;
            }

            static getTotal(): number {
              return Accumulator._total;
            }
          }
          `)
      ])
    });

    it('Supports multiple compound assignments on static setters in sequence', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Score } from './Score';
          function _main(){
            Score.points = 100;
            Score.points += 10;
            Score.points -= 5;
            Score.points *= 2;
            Score.points /= 3;
            const final = Score.points;

            ht_return([
              ht_testResult(final, 70)
            ]);
          }
          `),
        new HsTestFile('source/Score.ts', `
          export class Score {
            private static _points: number = 0;

            static get points(): number {
              return Score._points;
            }

            static set points(newValue: number) {
              Score._points = newValue;
            }
          }
          `)
      ])
    });
  });
});
