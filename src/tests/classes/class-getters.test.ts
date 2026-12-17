import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Class tests', async () => {
  describe('getter and setter transpilation', async () => {
    it('Handles getter and setter correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              if (newValue >= 0) {
                this._value = newValue;
              } else {
                throw new Error("Value must be non-negative");
              }
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            const firstValue = example.value;
            example.value = 20;
            ht_return([
              ht_testResult(firstValue, 10),
              ht_testResult(example.value, 20)
            ]);
          }
          `),
      ]);
    });

    it('Handles setter with other operators ', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              if (newValue >= 0) {
                this._value = newValue;
              } else {
                throw new Error("Value must be non-negative");
              }
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            const firstValue = example.value;
            example.value = 20;
            const second = example.value;
            example.value += 10;
            const third = example.value;
            example.value++;
            const fourth = example.value;
            example.value *= 10;
            const fifth = example.value;
            ht_return([
              ht_testResult(firstValue, 10),
              ht_testResult(second, 20),
              ht_testResult(third, 30),
              ht_testResult(fourth, 31),
              ht_testResult(fifth, 310)
            ]);
          }
          `),
      ]);
    });
    it('Handles setter with if statements on this ', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `

          export enum ViewPhase {
            Initial,
            Pending,
            Mounted,
            Unmounted,
            Hibernating,
          }

          export class BaseClass {
          private _viewPhase: ViewPhase = ViewPhase.Initial;

              get viewPhase(): ViewPhase {
                return this._viewPhase;
            }

            set viewPhase(phase: ViewPhase) {
              if (this._viewPhase !== phase) {
                this._viewPhase = phase;
              }
            }

            configure() {
              if(this.viewPhase === ViewPhase.Initial) {
                this.viewPhase = ViewPhase.Pending;
              }
              const vp = this.viewPhase;
              console.info(\` ViewPhase is \${vp}\`);
            }
          }

          export class Example extends BaseClass {
              configure2() {
              if(this.viewPhase === ViewPhase.Pending) {
                this.viewPhase = ViewPhase.Mounted;
              }
              const vp = this.viewPhase;
              console.info(\` ViewPhase is \${vp}\`);
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example, ViewPhase } from './Example';

          function _main() {
            const example = new Example();
            example.configure();
            example.configure2();
            ht_return([
              ht_testResult(true, true),
              ht_testResult(example.viewPhase, ViewPhase.Mounted),
            ]);
          }
          `),
      ]);
    });


    it('Handles setting values on something with a getter settter ', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `
          type Value = { i: number };
          export class Example {
            private _value: Value;

            constructor(value: Value) {
              this._value = value;
            }

            get value(): Value {
              return this._value;
            }

            set value(newValue: Value) {
              this._value = newValue;
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const value = {i: 10};
            const example = new Example(value);
            const firstValue = example.value.i;
            example.value.i = 20;
            const second = example.value.i;
            example.value.i += 10;
            const third = example.value.i;
            example.value.i++;
            const fourth = example.value.i;
            example.value.i *= 10;
            const fifth = example.value.i;
            ht_return([
              ht_testResult(firstValue, 10),
              ht_testResult(second, 20),
              ht_testResult(third, 30),
              ht_testResult(fourth, 31),
              ht_testResult(fifth, 310)
            ]);
          }
          `),
      ]);
    });


    it('Handles getter only and setter when they refer to this', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              if (newValue >= 0) {
                this._value = newValue;
              } else {
                throw new Error("Value must be non-negative");
              }
            }

            get doubleValue(): number {
              return this.value * 2;
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            const firstValue = example.value;
            example.value = 20;
            const doubleValue = example.doubleValue;
            ht_return([
              ht_testResult(firstValue, 10),
              ht_testResult(example.value, 20),
              ht_testResult(doubleValue, 40)
            ]);
          }
          `),
      ]);
    });

    it('Handles getter and setter correctly when updated on this', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            setTo20(){
              this.value = 20;
            }

            getThisValue() {
              return this.value;
            }
            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              if (newValue >= 0) {
                this._value = newValue;
              } else {
                throw new Error("Value must be non-negative");
              }
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            const firstValue = example.value;
            example.setTo20();
            const secondValue = example.getThisValue();
            ht_return([
              ht_testResult(firstValue, 10),
              ht_testResult(secondValue, 20),
              ht_testResult(example.value, 20)
            ]);
          }
          `),
      ]);
    });

    it('Handles getter and setter with generics and undefined in interface implementation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `// Mock types for dependencies
          export interface ViewState {}
          export interface ISGNGroup {}
          export interface IFocusable {}
          export interface ILayoutable {}
          export interface IReusable {}
          export interface IHsIdentifiable {}

          // Interface with getter and setter
          export interface IHosannaView<T extends ViewState> extends IFocusable, ILayoutable, IReusable {
            get renderer(): ISGNGroup | undefined;
            set renderer(renderer: ISGNGroup | undefined);
          }

          // Generic class implementing the interface
          export class BaseView<T extends ViewState, R extends ISGNGroup = ISGNGroup> implements IHosannaView<T>, IHsIdentifiable {
            private _renderer: R | undefined;

            get renderer(): R | undefined {
              return this._renderer;
            }

            set renderer(value: R | undefined) {
              this._renderer = value;
            }

            // Helper methods to interact with renderer
            setRenderer(newRenderer: R) {
              this.renderer = newRenderer;
            }

            getRenderer() {
              return this.renderer;
            }
          }

          // Mock implementation of ISGNGroup
          export class MockRenderer implements ISGNGroup {
            public id: number;
            constructor(id: number) {
              this.id = id;
            }
          }

          // Mock ViewState
          export class MockViewState implements ViewState {}
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { BaseView, MockRenderer, MockViewState } from './Example';

          function _main() {
            const view = new BaseView<MockViewState, MockRenderer>();
            const renderer = new MockRenderer(42);

            view.setRenderer(renderer); // Set the renderer
            const retrievedRenderer = view.getRenderer(); // Get the renderer
            ht_return([
              ht_testResult(retrievedRenderer?.id, 42),
              ht_testResult(view.renderer.id, 42),
              ht_testResult(view?.renderer.id, 42),
              ht_testResult(view?.renderer?.id, 42)
            ]);
          }
          `),
      ]);
    });

    it('Handles getter and setter correctly when updated on this, with other operators', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            setValues(){
              this.value = 20;
              this.value += 10;
              this.value++;
              this.value *= 10;
            }

            getThisValue() {
              return this.value;
            }
            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              if (newValue >= 0) {
                this._value = newValue;
              } else {
                throw new Error("Value must be non-negative");
              }
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            example.setValues();
            ht_return([
              ht_testResult(example.value, 310)
            ]);
          }
          `),
      ]);
    });

    it('transpiles getters that return objects, as part of call expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            get value(): { value: number } {
              return { value: this._value };
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            const value = example.value.value;
            ht_return([
              ht_testResult(value, 10)
            ]);
          }
          `),
      ]);


    });

    it('transpiles getters that return objects, and allows method calls on them', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private namer = new ExampleSub();

            get value(): ExampleSub {
              return this.namer;
            }
          }

          export class ExampleSub {
            name = 'sub';

            getName(){
              return this.name;
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example();
            const value = example.value.getName();
            ht_return([
              ht_testResult(value, 'sub')
            ]);
          }
          `),
      ]);
    });

    it('Handles getter and setter with different types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `export class Example {
            private _value: number;

            constructor(value: number) {
              this._value = value;
            }

            get value(): number {
              return this._value;
            }

            set value(newValue: string) {
              // hs:disable-next-line HS-1105
              const parsedValue = parseInt(newValue, 10);
              if (!isNaN(parsedValue) && parsedValue >= 0) {
                this._value = parsedValue;
              } else {
                throw new Error("Value must be a non-negative number");
              }
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example(10);
            const firstValue = example.value;
            example.value = "20";
            ht_return([
              ht_testResult(firstValue, 10),
              ht_testResult(example.value, 20)
            ]);
          }
          `),
      ]);
    });

    describe('Transpiler - Class Method and Getter Handling', async () => {

      // **Test 1: Ensure getRenderer() is used instead of direct property access**
      it('Ensures BaseView.getRenderer() is used for renderer property access', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { BaseView, ISGNGroup } from './views';

            function _main() {
              const child = new BaseView();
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

            export class BaseView {
              private _renderer: ISGNGroup = { visible: false };

              get renderer(): ISGNGroup {
                return this._renderer;
              }

            }
            `
          ),
        ]);
      });
      it('Ensures BaseView.getRenderer() is used for renderer property access with getter and setter', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { BaseView, ISGNGroup, IHosannaView } from './views';

            function _main() {
              const child: IHosannaView = new BaseView();
              child.renderer.visible = true;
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
              get renderer(): ISGNGroup;  //Interface now expects a getter
              set renderer(value: ISGNGroup);
            }

            export class BaseView implements IHosannaView {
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
        ]);
      });
      it('Ensures BaseView.getRenderer() is used for renderer property access with getter and setter on this', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { BaseView, ISGNGroup } from './views';

            function _main() {
              const child = new BaseView();
              child.setShowOnScreen(true);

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
              get renderer(): ISGNGroup;  //Interface now expects a getter
              set renderer(value: ISGNGroup);
            }

            export class BaseView implements IHosannaView {
              private _renderer: ISGNGroup = { visible: false };

              get renderer(): ISGNGroup {
                return this._renderer;
              }

              set renderer(renderer: ISGNGroup) {
                this._renderer = renderer;
              }


            setShowOnScreen(shown: boolean) {
              this.renderer.visible = shown;
              console.info(this.renderer);
              let a = this.renderer;
              console.info(a);
              if (this.renderer) {
                this.renderer.visible = shown;
              }
            }

            }
            `
          ),
        ]);
      });
      it('[CONDITIONAL] Ensures BaseView.getRenderer() is used for renderer property access with getter and setter on this', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { BaseView, ISGNGroup } from './views';

            function _main() {
              const child = new BaseView();
              child.setShowOnScreen(true);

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
              get renderer(): ISGNGroup;  //Interface now expects a getter
              set renderer(value: ISGNGroup);
            }

            export class BaseView implements IHosannaView {
              private _renderer: ISGNGroup = { visible: false };

              get renderer(): ISGNGroup {
                return this._renderer;
              }

              set renderer(renderer: ISGNGroup) {
                this._renderer = renderer;
              }


            setShowOnScreen(shown: boolean) {
              this.renderer.visible = shown;
              console.info(this?.renderer);
              console.info(this?.renderer?.visible);
              let a = this?.renderer;
              console.info(a);
              if (this.renderer) {
                this.renderer.visible = shown;
              }
            }

            }
            `
          ),
        ]);
      });

      it('Extended class getter used for renderer property access with getter and setter on this', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { ButtonView, ISGNGroup } from './views';

            function _main() {
              const child = new ButtonView();
              child.setShowOnScreen(true);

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
              get renderer(): ISGNGroup;  //Interface now expects a getter
              set renderer(value: ISGNGroup);
            }

            export class BaseView implements IHosannaView {
              private _renderer: ISGNGroup = { visible: false };

              get renderer(): ISGNGroup {
                return this._renderer;
              }

              set renderer(renderer: ISGNGroup) {
                this._renderer = renderer;
              }
            }


            export class ButtonView extends BaseView{
              setShowOnScreen(shown: boolean) {
                this.renderer.visible = shown;
                console.info(this.renderer);
                let a = this.renderer;
                console.info(a);
                if (this.renderer) {
                  this.renderer.visible = shown;
                }
              }
            }
            `
          ),
        ]);
      });

    });

    //END getter and setter transpilation
  });
});
