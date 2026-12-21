import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Class tests', async () => {
  describe('General classes tests', async () => {

    //FIXME -export aliasing is not supported
    it('exported module function will alias to real version, via multiple redirects', async () => {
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
        import { module4Method } from './module4';
        function _main(){
          ht_return([ht_testResult(module4Method(), "hello")]);
        }
          `),
        new HsTestFile('source/module1.ts',
          `export function module1Method(){
          return "hello";
        }
        `),
        new HsTestFile('source/module3.ts',
          `import { module1Method } from './module2';
          export { module1Method as module3Method };
        `),
        new HsTestFile('source/module4.ts',
          `import { module3Method } from './module3';
          export { module3Method as module4Method};
        `),

      ], '', false, /NoExportAliasing.*/);

    });

    it('reports diagnostic if a class declaration has fields that collide across case: brs is case-insensitive', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/NameCollidingClass.ts',
          `
          export class NameCollidingClass{
            public name = "hello";
            public Name = "world";
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { NameCollidingClass } from './NameCollidingClass';
        function _main(){
          ht_return([ht_testResult(true, true)]);
        }
          `),
      ], '', false, /CaseInsensitiveClassCollision.*/);
    });

    it('reports diagnostic if a class declaration has fields that collide with function name across case: brs is case-insensitive', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/NameCollidingClass.ts',
          `
          export class NameCollidingClass{
            public name = "hello";
            public Name() {
              return this.name;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { NameCollidingClass } from './NameCollidingClass';
        function _main(){
          ht_return([ht_testResult(true, true)]);
        }
          `),
      ], '', false, /CaseInsensitiveClassCollision.*/);
    });

    it('reports diagnostic with correct location for _defaultLocale collision', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/DateClass.ts',
          `
          export class DateClass {
            private _defaultLocale = "en-US";
            private _DefaultLocale = "fr-FR"; // Collision with _defaultLocale
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { DateClass } from './DateClass';
        function _main(){
          ht_return([ht_testResult(true, true)]);
        }
          `),
      ], /CaseInsensitiveClassCollision.*_defaultLocale/);
    });

    it('reports diagnostic pointing to first occurrence, not duplicate', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/TestClass.ts',
          `
          export class TestClass {
            public name = "first";
            public Name = "second"; // Should report collision at "name" (first occurrence)
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { TestClass } from './TestClass';
        function _main(){
          ht_return([ht_testResult(true, true)]);
        }
          `),
      ], /CaseInsensitiveClassCollision.*name/);
    });

    it('does NOT report collision for static getter/setter pair with same name', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/DateClass.ts',
          `
          export class DateClass {
            private static _defaultLocaleValue: string | undefined;
            static get _defaultLocale(): string {
              if (DateClass._defaultLocaleValue === undefined) {
                DateClass._defaultLocaleValue = "en-US";
              }
              return DateClass._defaultLocaleValue;
            }
            static set _defaultLocale(value: string) {
              DateClass._defaultLocaleValue = value;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { DateClass } from './DateClass';
        function _main(){
          DateClass._defaultLocale = "fr-FR";
          const locale = DateClass._defaultLocale;
          ht_return([ht_testResult(locale, "fr-FR")]);
        }
          `),
      ]);
    });

    it('instance method can read static property from same class (not treated as setter)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/HsDate.ts',
          `
          export class HsDate {
            static _defaultLocale: string = "en-US";
            getLocaleString(): string {
              let locale: string | undefined;
              if (locale === undefined) {
                locale = HsDate._defaultLocale;
              }
              return locale;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { HsDate } from './HsDate';
        function _main() {
          const d = new HsDate();
          const result = d.getLocaleString();
          ht_return([ht_testResult(result, "en-US")]);
        }
        `),
      ]);
    });

    it('does NOT report collision for instance getter/setter pair with same name', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/TestClass.ts',
          `
          export class TestClass {
            private _value: string = "default";
            get value(): string {
              return this._value;
            }
            set value(v: string) {
              this._value = v;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { TestClass } from './TestClass';
        function _main(){
          const t = new TestClass();
          t.value = "test";
          ht_return([ht_testResult(t.value, "test")]);
        }
          `),
      ]);
    });

    it('DOES report collision for static property and static property with different case', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/TestClass.ts',
          `
          export class TestClass {
            static _defaultLocale = "en-US";
            static _DefaultLocale = "fr-FR"; // Case-insensitive collision
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { TestClass } from './TestClass';
        function _main(){
          ht_return([ht_testResult(true, true)]);
        }
          `),
      ], /CaseInsensitiveClassCollision.*_defaultLocale/);
    });

    it('correctly sets own module field, using m.', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Logger } from './Logger';
      import { IocContainer, sayHello } from './IocContainer';
      function _main(){
        const container = IocContainer.getInstance();

        // console.info(container);
        console.info('container');
        // container.console.info('Hosanna app started');

      ht_return([
        ht_testResult(true, true),
        // ht_testResult(container.logger !== null, true),
      ]);
      }
        `),
        new HsTestFile('source/Logger.ts',
          `
export class Logger {
  log(message: string) {
    console.info(message);
  }
  info(message: string) {
    console.info(message);
  }
  error(message: string) {
    console.error(message);
  }
}

          `),
        new HsTestFile('source/IocContainer.ts',
          `import { Logger } from './Logger';

export function sayHello() {
  console.info('Creating IocContainer');
}

console.info(" CREATED IOC CONTAINER MODULE");
console.info(" CREATED PRINT STATEMENT 2.. has Carriage Return?");
const logger = new Logger() as any;
console.info("created IocContainer module");
// hs:disable-next-line HS-1163
logger.someVar = 100;
const someVar = 999;
export class IocContainer {
  private static instance: IocContainer = new IocContainer();
  private services: Map<string, any> = new Map();

  logger = logger;
  public static getInstance(): IocContainer {
    return IocContainer.instance;
  }
  private constructor() {
    console.info('created Container');
  }
  }

      `),
      ]);
    });

    it('supports module level classes', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person, PrivatePerson } from './creatures';
      function _main(){
      const bob = new Person("bob");
      const privateBob = new PrivatePerson("bob");
      console.info("<<<<<<<<>>>>>>>>>>ALIVE");
      console.info(bob.name);
      console.info(bob.sayHello());
      ht_return([
          ht_testResult(bob.sayHello(), "Hello, my name is bob"),
          ht_testResult(privateBob.sayHello(), "I do not tell people my Name")
      ]);
      }
        `),
        new HsTestFile('source/creatures.ts',
          `export function makePerson(name: string){
        return new Person(name);
      }
      function _init(){
          console.info("made creatures module");
      }
      export class Person{
        constructor(public name: string){
        }
        sayHello(){
          return "Hello, my name is " + this.name;
          }
      }
      export class PrivatePerson{
        constructor(public name: string){
        }
        sayHello(){
          return "I do not tell people my Name";
          }
      }
      _init();
      `),
      ]);
    });

    it('supports class inheritence', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    import { Person, Cat } from './creatures';
    function _main(){
    const bob = new Person("bob");
    const cat = new Cat("smoky");
    // console.info(bob.sayHello());
      ht_return([
      ht_testResult(cat.sayHello(), "Meow"),
       ht_testResult(bob.sayHello(), "[Mammal]Hello, my name is bob")]
      );
    }
      `),
        new HsTestFile('source/creatures.ts',
          `export function makePerson(name: string){
      // return new Person(name);
    }
    function _init(){
        console.info("made creatures module");
    }
      class Mammal{
      constructor(public name: string){
    }
      sayHello(){
      return "[Mammal]";
      }
    }
    export class Person extends Mammal{
      constructor(public name: string){
        super(name);
      }
      someOtherFunc(arg: string) {
        return "hello";
      }
      sayHello(){
        return super.sayHello() + "Hello, my name is " + this.name;
      }
    }
    export class Cat extends Mammal{
      sayHello(){
        return "Meow";
        }
    }
    _init();
    `),
      ]);
    });

    it('supports super class call on constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person, Cat } from './creatures';

      function _main(){
        console.info('PRINT');
        const bob = new Person("bob");
        const cat = new Cat("smoky");
        ht_return([
          ht_testResult(true, true),
          ht_testResult(cat.sayHello(), "Meow"),
          ht_testResult(bob.sayHello(), "[Mammal]Hello, my name is bob")
        ]);
      }
      `),
        new HsTestFile('source/creatures.ts',
          `
        export function makePerson(name: string){
      return new Person(name);
    }

    function _init(){
        console.info("made creatures module");
    }
      class Mammal{
      public type = "None";
      public age = 0;
      constructor(public name: string){
      this.name = name;
    }
      sayHello(){
      return "[Mammal]";
      }
    }
    export class Person extends Mammal{
      constructor(public name: string){
        super(name);
      }
      public job= "programmer";
      someOtherFunc(arg: string) {
        return "hello";
      }
      sayHello(){
        return super.sayHello() + "Hello, my name is " + this.name;
      }
    }
    export class Cat extends Mammal{
      sayHello(){
        return "Meow";
        }
        public furType= "fluffy";
    }
    _init();
    `),
      ]);
    });

    it('can extend a class with constructor params, when the subclass has no constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person, Cat } from './beings';

      function _main(){
        const bob = new Person("bob", 20);
        const cat = new Cat("smoky", 10);
        ht_return([
          ht_testResult(true, true),
          ht_testResult(cat.sayHello(), "Meow"),
          ht_testResult(bob.sayHello(), "[Mammal]Hello, my name is bob")
        ]);
      }
      `),
        new HsTestFile('source/creatures.ts',
          `
        export class Mammal{
          public type = "None";
          public age = 0;
          constructor(public name: string, age: number){
            this.name = name;
            this.age = age;
          }
          sayHello(){
            return "[Mammal]";
          }
        }
          `),
        new HsTestFile('source/beings.ts',
          `import { Mammal } from './creatures';
        export class Person extends Mammal{
          public job= "programmer";
          sayHello(){
            return super.sayHello() + "Hello, my name is " + this.name;
          }
        }

        export class Cat extends Mammal{
          sayHello(){
            return "Meow";
          }
        }
    `),
      ]);
    });

    it('supports deep inheritance with super calls and promise-like returns', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { ExampleApp } from './apps';

          function _main() {
            const app = new ExampleApp();
            const result = app.runAppLaunchSequence();
            ht_return([
              ht_testResult(result, "BaseView init | BaseApp launched | ExampleApp completed", "Full launch sequence")
            ]);
          }
          `),
        new HsTestFile('source/views.ts',
          `
          export class BaseView {
            initialize() {
              return "BaseView init";
            }
          }
          `),
        new HsTestFile('source/baseApps.ts',
          `
          import { BaseView } from './views';

          export class BaseApp extends BaseView {
            constructor() {
              super();
              console.info('constructor');
            }
            runAppLaunchSequence() {
              console.info("BaseApp running app launch sequence");
              return this.initialize() + " | BaseApp launched";
            }
          }
          `),
        new HsTestFile('source/apps.ts',
          `
          import { BaseApp } from './baseApps';

          export class IntermediateApp extends BaseApp {
            // Empty intermediate layer to deepen inheritance
            configure() {
              console.info("IntermediateApp configuring");
            }
          }

          export class ExampleApp extends IntermediateApp {
            runAppLaunchSequence() {
              console.info("ExampleApp overriding app launch sequence");
              return super.runAppLaunchSequence() + " | ExampleApp completed";
            }
          }
          `),
      ]);
    });

    it('can extend a class with constructor params, when the subclass has no constructor and the superclass is not yet parsed', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person, Cat } from './beings';

      function _main(){
        const bob = new Person("bob", 20);
        const cat = new Cat("smoky", 10);
        ht_return([
          ht_testResult(true, true),
          ht_testResult(cat.sayHello(), "Meow"),
          ht_testResult(bob.sayHello(), "[Mammal]Hello, my name is bob")
        ]);
      }
      `),

        new HsTestFile('source/beings.ts',
          `import { Mammal } from './creatures';
        export class Person extends Mammal{
          public job= "programmer";
          sayHello(){
            return super.sayHello() + "Hello, my name is " + this.name;
          }
        }

        export class Cat extends Mammal{
          sayHello(){
            return "Meow";
          }
        }
    `),
        new HsTestFile('source/creatures.ts',
          `
    export class Mammal{
      public type = "None";
      public age = 0;
      constructor(public name: string, age: number){
        this.name = name;
        this.age = age;
      }
      sayHello(){
        return "[Mammal]";
      }
    }
      `),
      ]);
    });

    it('can extend a class with constructor params, when the subclass has no constructor and the superclass is not yet parsed - optional params', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person, Cat } from './beings';

      function _main(){
        const bob = new Person("bob", 20);
        const cat = new Cat("smoky", 10);
        ht_return([
          ht_testResult(true, true),
          ht_testResult(cat.sayHello(), "Meow"),
          ht_testResult(bob.sayHello(), "[Mammal]Hello, my name is bob")
        ]);
      }
      `),

        new HsTestFile('source/beings.ts',
          `import { Mammal } from './creatures';
        export class Person extends Mammal{
          public job= "programmer";
          sayHello(){
            return super.sayHello() + "Hello, my name is " + this.name;
          }
        }

        export class Cat extends Mammal{
          sayHello(){
            return "Meow";
          }
        }
    `),
        new HsTestFile('source/creatures.ts',
          `
    export class Mammal{
      public type = "None";
      public age = 0;
      constructor(public name: string, age?: number){
        this.name = name;
        this.age = age;
      }
      sayHello(){
        return "[Mammal]";
      }
    }
      `),
      ]);
    });

    it('can manage complex super class scenarios', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { Person, MootMan, Cat, Lion, Tiger, Cheetah, Jaguar, NoConstructorMammal, HybridMammal } from './beings';
            import { IAsyncManager } from './manager';

            function _main(){
              const doSomething = function(){
                console.info('something');
              };
              const manager: IAsyncManager = {
                doSomething: doSomething
              };

              const bob = new Person(manager, {});
              const cat = new Cat(manager, {});
              const lion = new Lion(manager, {});
              const mootMan = new MootMan(manager, {});
              const tiger = new Tiger(manager, {});
              const cheetah = new Cheetah(manager, {});
              const jaguar = new Jaguar(manager, {});
              const noConstructorMammal = new NoConstructorMammal(manager, {});
              const hybridMammal = new HybridMammal(manager, {});

              ht_return([
                ht_testResult(true, true),
                ht_testResult(cat.sayHello(), "Meow"),
                ht_testResult(bob.sayHello(), "[Mammal]Hello, my name is bob"),
                ht_testResult(lion.sayHello(), "Meow, I mean.. Roar"),
                ht_testResult(mootMan.sayHello(), "[Mammal]Nothing"),
                ht_testResult(tiger.sayHello(), "[Mammal]Roar"),
                ht_testResult(cheetah.sayHello(), "Fast and Furious!"),
                ht_testResult(jaguar.sayHello(), "Fast and Furious! + Jag Precision"),
                ht_testResult(noConstructorMammal.sayHello(), "[Mammal]"),
                ht_testResult(hybridMammal.sayHello(), "Hybrid Mammal with complex ancestry")
              ]);
            }
          `),
        new HsTestFile('source/manager.ts', `
          export interface IAsyncManager {
            // Function-typed PROPERTY (not a method signature) so call sites emit .call,
            // which works with the closure-object value produced by an arrow / function
            // expression. Avoids HS-1135 — see hosanna-lint rule of the same name.
            doSomething: () => void;
          }
        `),
        new HsTestFile('source/creatures.ts',
          `
          import { IAsyncManager } from './manager';
          export class Mammal {
            public type = "None";
            public age = 0;
            public name = '';
            manager: IAsyncManager;
            ageMap: Record<string, string>;
            constructor(manager: IAsyncManager, ageMap: Record<string, string>) {
              this.name = 'bob';
              this.age = 20;
              this.manager = manager;
              this.ageMap = ageMap;
            }
            sayHello() {
              return "[Mammal]";
            }
            breath() {
              return 'breathing';
            }
          }
          `),
        new HsTestFile('source/beings.ts',
          `import { Mammal } from './creatures';

          export class Person extends Mammal {
            public job= "programmer";
            sayHello() {
              return super.sayHello() + "Hello, my name is " + this.name;
            }
          }

          export class Cat extends Mammal {
            breath() {
              return super.breath();
            }
            sayHello() {
              return "Meow";
            }
          }

          export class Lion extends Cat {
            sayHello() {
              return super.sayHello() + ", I mean.. Roar";
            }
            breath() {
              return super.breath() + " and Roaring";
            }
          }

          export class MootMan extends Mammal {
            sayHello() {
              return super.sayHello() + "Nothing";
            }
          }

          // Skipping a level in the hierarchy (directly extends Mammal instead of Cat)
          export class Tiger extends Mammal {
            sayHello() {
              return super.sayHello() + "Roar";
            }
          }

          // Overriding but NOT calling super
          export class Cheetah extends Cat {
            sayHello() {
              return "Fast and Furious!";
            }
          }

          // Extending multiple levels (Cheetah → Cat → Mammal)
          export class Jaguar extends Cheetah {
            sayHello() {
              return super.sayHello() + " + Jag Precision";
            }
          }

          // Class that extends another without declaring a constructor
          export class NoConstructorMammal extends Mammal {}

          // Complex Multi-inheritance (simulating mixins by merging behaviors)
          export class HybridMammal extends Mammal {
            sayHello() {
              return "Hybrid Mammal with complex ancestry";
            }
          }
        `),
      ]);
    });
  });
});
