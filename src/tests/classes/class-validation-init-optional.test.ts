import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Class tests', async () => {
  describe('validation', async () => {

    it('Throws unsupported diagnostics when an interface field does not match class getter or setter', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { BaseView, IHosannaView, ISGNGroup } from './views';

          function _main() {
            const child: IHosannaView = new BaseView();
            (child.renderer as ISGNGroup).visible = true;

            ht_return([
              // @ts-expect-error
              ht_testResult(child.get_renderer().visible, true), // Ensures getter was used
            ]);
          }
          `
        ),
        new HsTestFile('source/views.ts',
          `export interface ISGNGroup {
            visible: boolean;
          }

          export interface IHosannaView {
            renderer?: ISGNGroup;
          }

          export class BaseView implements IHosannaView{
            private _renderer: ISGNGroup = { visible: false };

            get renderer(): ISGNGroup {
              return this._renderer;
            }

            set renderer(renderer: ISGNGroup) {
              this._renderer = renderer;
            }

          }
          `
        ),
      ], /GetterSetterMismatch.*/);
    });

    it('Throws unsupported diagnostics when an interface getter/setter does not match class field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { BaseView, IHosannaView, ISGNGroup } from './views';

          function _main() {
            const child: IHosannaView = new BaseView();
            (child.renderer as ISGNGroup).visible = true;

            ht_return([
              ht_testResult(child.renderer.visible, true), // Ensures direct field access
            ]);
          }
          `
        ),
        new HsTestFile('source/views.ts',
          `export interface ISGNGroup {
            visible: boolean;
          }

          export interface IHosannaView {
            get renderer(): ISGNGroup;  //Interface now expects a getter
            set renderer(value: ISGNGroup);
          }

          export class BaseView implements IHosannaView {
            public renderer: ISGNGroup = { visible: false };  // ❌ Direct field instead of getter/setter
          }
          `
        ),
      ], /GetterSetterMismatch.*/);
    });

    it('throws diagnostic if an inline (i.e. not top-level declared) class is found) ', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module

    function _main() {
      class InlineClass {} // should trigger InlineClassNotAllowed

      ht_return([
        // @ts-expect-error
        ht_testResult(true, true),
      ]);
    }
    `
        ),
      ], /InlineClassNotAllowed.*/);
    });

    it('duplicate class: throws validation error if 2 classes, in different files have the same name', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { ClassA } from './ClassA';

          function _main() {
            const objA = new ClassA();

            ht_return([
              ht_testResult(true, true)
            ]);
          }
          `),
        new HsTestFile('source/ClassA.ts',
          `export class ClassA {
            getName() {
              return "ClassA";
            }
          }`),
        new HsTestFile('source/ClassB.ts',
          `export class ClassA {
            getName() {
              return "ClassB";
            }
          }`),
      ], /DuplicateClassName.*/);
    });
    //END validation
  });
  describe('initialization scenarios', async () => {
    it('simple override scenario', async () => {
      await transpileAndRunBrs([

        new HsTestFile('source/SubClass.ts',
          `
          import { Base } from './Base';
          export class SubClass extends Base {
            override runAppLaunchSequence() {
              return "hello from sub. " + super.runAppLaunchSequence();
            }
        }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SubClass } from './SubClass';

          function _main() {
            const obj = new SubClass("test");

            ht_return([
              ht_testResult(obj.runAppLaunchSequence(), "hello from sub. hello")
            ]);
          }
          `),

        new HsTestFile('source/Root.ts',
          `
            export class Root {
              constructor(initial: string) {
              }

              runAppLaunchSequence() {
                return "hello";
                }

                }
                `),

        new HsTestFile('source/Base.ts',
          `
                  import { Root } from './Root';
                  export class Base extends Root {
                    constructor(initial: string) {
                      super(initial);
                    }

                  }
                      `),
      ]);
    });

    it('can initialize field with local method in a class with no inheritance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Standalone } from './standalone';

          function _main() {
            const obj = new Standalone("test");
            ht_return([
              // @ts-expect-error
              ht_testResult(obj.status, "test-initialized")
            ]);
          }
          `),
        new HsTestFile('source/standalone.ts',
          `
          export class Standalone {
            private status = this.getStatus();

            constructor(private initial: string) {
            }

            getStatus() {
              return this.initial + "-initialized";
            }
          }
          `),
      ]);
    });

    it('can initialize field with local method in a class with no inheritance and no constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Standalone } from './standalone';

          function _main() {
            const obj = new Standalone();
            ht_return([
              // @ts-expect-error
              ht_testResult(obj.status, "test-initialized")
            ]);
          }
          `),
        new HsTestFile('source/standalone.ts',
          `
          export class Standalone {
            private initial = 'test';
            private status = this.getStatus();

            getStatus() {
              return this.initial + "-initialized";
            }
          }
          `),
      ]);
    });

    it('subclass class property initializers run after super() when base overwrites same property', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SortToggleView } from './beings';

          function _main() {
            const view = new SortToggleView();
            const opts = view.getStateOptions();
            ht_return([
              ht_testResult(opts.length, 3),
              ht_testResult(opts[0], "none"),
              ht_testResult(opts[1], "asc"),
              ht_testResult(opts[2], "desc")
            ]);
          }
          `),
        new HsTestFile('source/beings.ts',
          `
          export class MultiStateControlView {
            protected stateOptions: string[] = [];

            constructor() {
              this.stateOptions = [];
            }

            getStateOptions(): string[] {
              return this.stateOptions;
            }
          }

          export class SortToggleView extends MultiStateControlView {
            protected stateOptions: string[] = ["none", "asc", "desc"];

            constructor() {
              super();
            }
          }
          `),
      ]);
    });

    it('can initialize subclass field with method from superclass', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SubWithSuperMethod } from './beings';

          function _main() {
            const subIntance = new SubWithSuperMethod("initial");
            ht_return([
              // @ts-expect-error
              ht_testResult(subIntance.subField, "-from-super")
            ]);
          }
          `),
        new HsTestFile('source/beings.ts',
          `
          export class SuperClass {
            getStatus() {
              return "-from-super";
            }
          }

          export class SubWithSuperMethod extends SuperClass {
            private subField = this.getStatus();

            constructor(private initial: string) {
              super();
            }
          }
          `),
      ]);
    });

    it('can initialize superclass field with overridden method from subclass', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SubWithOverride } from './beings';

          function _main() {
            const subClass = new SubWithOverride("child");
            ht_return([
              // @ts-expect-error
              ht_testResult(subClass.superField, "child-override")
            ]);
          }
          `),
        new HsTestFile('source/beings.ts',
          `
          export class SuperClass {
            private superField = this.getStatus();

            getStatus() {
              return "default";
            }
          }

          export class SubWithOverride extends SuperClass {
            constructor(private name: string) {
              super();
            }

            getStatus() {
              return this.name + "-override"; // Overrides superclass method
            }
          }
          `),
      ]);
    });

    it('can initialize when extending multiple times', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Lion } from './beings';

          function _main() {
            const lion = new Lion("Simba");
            lion.breath();
            ht_return([
              ht_testResult(true, true),
              ht_testResult(lion.sayHello(), "Meow, I mean.. Roar"),
              // ht_testResult(lion.breath(), "breathing and Roaring")
            ]);
          }
          `),
        new HsTestFile('source/beings.ts',
          `
          export class Being {
            sayHello() {
              return "[Being] Hello";
            }

            breath() {
              return "breathing";
            }
          }

          export class Mammal extends Being {
            sayHello() {
              return "[Mammal] Hello";
            }

            breath() {
              return super.breath() + " and Being";
            }
          }
          export class Cat extends Mammal {
            sayHello() {
              return "Meow";
            }
          }

          export class Lion extends Cat {
            constructor(private name: string) {
              super();
            }

            sayHello() {
              return super.sayHello() + ", I mean.. Roar";
            }

            breath() {
              return super.breath() + " and Roaring";
            }
          }
          `),
      ]);
    });

    it('can extend a class, multiple times, without a constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Lion } from './beings';
          import { Cat } from './beings';

          function _main() {
            const lion = new Lion("Simba");
            const cat = new Cat("Smokes");
            ht_return([
              ht_testResult(true, true),
              // @ts-expect-error
              ht_testResult(cat.name, "Smokes"),
              // @ts-expect-error
              ht_testResult(lion.name, "Simba"),
            ]);
          }
          `),
        new HsTestFile('source/beings.ts',
          `
          export class Being {

            constructor(name: string) {
              // @ts-expect-error
              this.name = name;
            }
          }
          export class Mammal extends Being {
          }
          export class Cat extends Mammal {
          }
          export class Lion extends Cat {
          }
          `),
      ]);
    });

    it('can extend a class with default params, when the subclass has no constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Lion } from './Lion';

          function _main() {
            const lion = new Lion("Simba");
            ht_return([
            // @ts-expect-error
              ht_testResult(lion.name, "Simba"),
            ]);
          }
          `),
        new HsTestFile('source/Lion.ts',
          `
            import { Cat } from './Cat';
            export class Lion extends Cat {
            }
            `),
        new HsTestFile('source/Being.ts',
          `
          export class Being {
            constructor(){
            }
          }
          `),
        new HsTestFile('source/Cat.ts',
          `
          import { Being } from './Being';
          export class Cat extends Being{
            private name = 'none';
            constructor(name: string, doNotBegin: boolean = false){
              super();
              this.name = name;
            }
          }
          `),

      ]);
    });

    //FIXME BROKEN TEST
    it.skip('correctly handles superclass constructor when subclass lacks a constructor', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { ComboBoxCardViewStruct } from './components';

          function _main() {
            const instance = new ComboBoxCardViewStruct();
            ht_return([
              ht_testResult(instance.state.initialized, true), // Ensure state initializes properly
              ht_testResult(instance.constructorCalled, true) // Ensure constructor does not override params incorrectly
            ]);
          }
          `),
        new HsTestFile('source/components.ts',
          `
          export class ViewStruct<T extends ViewState> {
            constructor(public state: T = { initialized: true } as T) {
              this.constructorCalled = true;
            }
          }

          export class _ComboBoxCardViewStruct<T extends ComboBoxCardState> extends ViewStruct<T> {
          }

          export class ComboBoxCardViewStruct extends _ComboBoxCardViewStruct<ComboBoxCardState> {
          }
          `),
      ]);
    });
    //END initialiation scenarios
  });

  describe('optional parameter on generic class', async () => {
    it('can handle optional parameter on generic class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { GenericClass } from './GenericClass';

          function _main() {
            const instance = new GenericClass<string>('Test');
            instance.setValue("Hello");
            ht_return([
              ht_testResult(instance.getValue(), "Hello")
            ]);
          }
          `),
        new HsTestFile('source/GenericClass.ts',
          `
          export class GenericClass<T> {
            private value: T | undefined;

            constructor(name: string, data?: T) {
              this.value = data;
            }

            setValue(value: T) {
              this.value = value;
            }

            getValue(): T | undefined {
              return this.value;
            }
          }
          `),
      ]);
    });
  });
});
