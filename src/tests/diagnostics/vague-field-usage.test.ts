import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { getBridgeFiles, transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Vague field usage tests', async () => {

  describe('State field warnings', async () => {

    it('should warn when accessing @state field through interface and use hs_safe_get', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            const value = instance.myStateField; // Should warn and use hs_safe_get
            ht_return([ht_testResult(value, "test")]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

    it('should warn when setting @state field through interface and use hs_safe_set', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            instance.myStateField = "new value"; // Should warn and use hs_safe_set
            ht_return([
              ht_testResult(instance.myStateField, "new value")
            ]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });
    it('should warn when setting @state field via [] dereferencing through interface and use hs_safe_set', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            instance['myStateField'] = "new value"; // Should warn and use hs_safe_set
            const fieldName = 'myStateField';
            instance[fieldName] = "new value"; // Should warn and use hs_safe_set
            ht_return([
              ht_testResult(instance['myStateField'], "new value"),
              ht_testResult(instance[fieldName], "new value")
            ]);
          }
        `)
      ], /VagueComputedAccess.*/);
    });

    it('should warn and use hs_safe_set when doing unary operation on @state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: number;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}
          export class StateClass implements IStateInterface {
            @state myStateField: number = 10;
            incrementField() {
              this.myStateField++; // Should warn and use hs_safe_set
            }
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';
          function _main() {
            const instance: IStateInterface = new StateClass();
            instance.myStateField++; // Should warn and use hs_safe_set
            ht_return([
              ht_testResult(instance.myStateField, 11)
              ]);
          }
        `)
      ], /VagueStateFieldUsage.*/);

    });
  });

  describe('Observable field warnings', async () => {

    it('should warn when accessing @observable field through interface', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IObservableInterface.ts', `
          export interface IObservableInterface {
            myObservableField: string;
          }
        `),
        new HsTestFile('source/ObservableClass.ts', `
          import { IObservableInterface } from './IObservableInterface';
          export function observable(target: any, propertyKey: string): void {}

          export class ObservableClass implements IObservableInterface {
            @observable myObservableField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IObservableInterface } from './IObservableInterface';
          import { ObservableClass } from './ObservableClass';

          function _main() {
            const instance: IObservableInterface = new ObservableClass();
            const value = instance.myObservableField;
            ht_return([ht_testResult(value, "test")]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

    it('should warn when accessing @observable field through child interface extending parent', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IProfileData.ts', `
          export interface IProfileData {
            myObservableField: string;
          }
        `),
        new HsTestFile('source/IProfile.ts', `
          import { IProfileData } from './IProfileData';
          export interface IProfile extends IProfileData {
            // No additional fields, just extends IProfileData
          }
        `),
        new HsTestFile('source/SharedProfile.ts', `
          import { IProfile } from './IProfile';
          export function observable(target: any, propertyKey: string): void {}

          export class SharedProfile implements IProfile {
            @observable myObservableField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IProfile } from './IProfile';
          import { SharedProfile } from './SharedProfile';

          function _main() {
            const instance: IProfile = new SharedProfile();
            const value = instance.myObservableField;
            ht_return([ht_testResult(value, "test")]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

  });

  describe('InjectObservable field warnings', async () => {

    it('should warn when accessing @injectobservable field through interface', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IInjectObservableInterface.ts', `
          export interface IInjectObservableInterface {
            myInjectObservableField: string;
          }
        `),
        new HsTestFile('source/InjectObservableClass.ts', `
          import { IInjectObservableInterface } from './IInjectObservableInterface';
          export function injectObservable(target: any, propertyKey: string): void {}

          export class InjectObservableClass implements IInjectObservableInterface {
            @injectObservable myInjectObservableField: string;
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IInjectObservableInterface } from './IInjectObservableInterface';
          import { InjectObservableClass } from './InjectObservableClass';

          function _main() {
            const instance: IInjectObservableInterface = new InjectObservableClass();
            const value = instance.myInjectObservableField;
            ht_return([ht_testResult(value, "")]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

  });

  describe('LayoutState field warnings', async () => {

    it('should warn when accessing @layoutstate field through interface', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/ILayoutStateInterface.ts', `
          export interface ILayoutStateInterface {
            myLayoutStateField: number;
          }
        `),
        new HsTestFile('source/LayoutStateClass.ts', `
          import { ILayoutStateInterface } from './ILayoutStateInterface';
          export function layoutState(target: any, propertyKey: string): void {}

          export class LayoutStateClass implements ILayoutStateInterface {
            @layoutState myLayoutStateField: number = 100;
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ILayoutStateInterface } from './ILayoutStateInterface';
          import { LayoutStateClass } from './LayoutStateClass';

          function _main() {
            const instance: ILayoutStateInterface = new LayoutStateClass();
            const value = instance.myLayoutStateField;
            ht_return([ht_testResult(value, 100)]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

  });

  describe('No warnings for non-vague fields', async () => {

    it('should not warn when accessing @state field directly through class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/StateClass.ts', `
          export function state(target: any, propertyKey: string): void {}

          export class StateClass {
            @state myStateField: string = "test";

            getField(key: string): string {
              return "test"; // Direct access, should not warn
            }
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { StateClass } from './StateClass';

          function _main() {
            const instance = new StateClass();
            const value = instance.myStateField; // Should not warn
            ht_return([ht_testResult(value, "test")]);
          }
        `)
      ]);
    });

    it('should not warn for regular interface fields', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/IRegularInterface.ts', `
          export interface IRegularInterface {
            regularField: string; // No decorator
          }
        `),
        new HsTestFile('source/RegularClass.ts', `
          import { IRegularInterface } from './IRegularInterface';
          export class RegularClass implements IRegularInterface {
            regularField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IRegularInterface } from './IRegularInterface';
          import { RegularClass } from './RegularClass';

          function _main() {
            const instance: IRegularInterface = new RegularClass();
            const value = instance.regularField;
            ht_return([ht_testResult(value, "test")]);
          }
        `)
      ]);
    });

  });

  describe('Inherited interface fields', () => {
    it.each([
      ['state', 'setField'],
      ['layoutState', 'setLayoutField'],
      ['observable', 'setObservableStateField'],
      ['injectObservable', 'setObservableStateField'],
      ['observableField', 'setField'],
    ])(
      'preserves @%s reads and writes through ancestors of the implementing interface',
      async (decorator, setter) => {
        const models = new HsTestFile('source/models.ts', `
          export interface Root { value: number; }
          export interface Middle extends Root { middle: boolean; }
          export interface Left extends Middle { left: boolean; }
          export interface Right extends Middle { right: boolean; }
          export interface Leaf extends Left, Right {}
          export function ${decorator}(target: any, key: string): void {}
          export class Model implements Leaf {
            middle = true;
            left = true;
            right = true;
            store = { value: 10 };
            @${decorator} value!: number;

            getField(key: string) { return this.store[key]; }
            ${setter}(key: string, value: number) { this.store[key] = value; }
          }
          export function readRoot(root: Root) { return root.value; }
          export function readMiddle(middle: Middle) { return middle.value; }
          export function writeRoot(root: Root) { root.value = 20; }
          export function writeMiddle(middle: Middle) { middle.value += 2; }
          export function increment(root: Root) { return root.value++; }
        `);
        const main = new HsTestFile('source/main.ts', `// hs:no-module
          import { Model, readRoot, readMiddle, writeRoot, writeMiddle, increment } from './models';
          function _main() {
            const model = new Model();
            const initial = readRoot(model);
            writeRoot(model);
            const afterWrite = readMiddle(model);
            writeMiddle(model);
            const plain = { value: 1, setField: () => { throw new Error('unexpected setter'); } };
            writeRoot(plain);
            ht_return([
              ht_testResult(plain.value, 20),
              ht_testResult(initial, 10),
              ht_testResult(afterWrite, 20),
              ht_testResult(increment(model), 22),
              ht_testResult(model.store.value, 23),
            ]);
          }
        `);
        const builder = new ProgramBuilder();
        try {
          await builder.runTestFiles([models, main, ...getBridgeFiles()]);
          const diagnostics = builder.program.getDiagnostics();
          expect(diagnostics.filter(d => d.severity === 1 || d.message.includes('VagueStateFieldUsage')).map(d => d.message)).toEqual([]);
          const code = models.hsFile.transpiledCode;
          for (const receiver of ['root', 'middle']) {
            expect(code).toContain(`hs_read_interface_field(${receiver}, "value")`);
            expect(code).not.toContain(`${receiver}.value`);
          }
          expect(code).toContain('hs_write_interface_field(root, "value", 20)');
          expect(code).toContain('hs_update_interface_field(root, "value", "++", false)');
        } finally {
          builder.program.cleanup();
        }
        await transpileAndRunBrs([models, main]);
      },
    );

    it('writes lazy injections and accessor pairs through a root interface', async () => {
      const files = [
        new HsTestFile('source/models.ts', `
          export interface Root { value: string; }
          export interface Middle extends Root { kind: string; }
          export interface Leaf extends Middle { name: string; }
          export function inject(key: string): PropertyDecorator { return () => {}; }
          export class Lazy implements Leaf {
            kind = 'lazy';
            name = 'name';
            @inject('label') value!: string;
          }
          export class Accessor implements Leaf {
            kind = 'accessor';
            name = 'name';
            stored = 'initial';
            get value() { return this.stored; }
            set value(replacement: string) { this.stored = replacement; }
          }
          export function change(root: Root) { root.value = 'updated'; return root.value; }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { Lazy, Accessor, change } from './models';
          function _main() {
            const accessor = new Accessor();
            const lazy = new Lazy();
            ht_return([
              ht_testResult(change(accessor), 'updated'),
              ht_testResult(accessor.stored, 'updated'),
              ht_testResult(change(lazy), 'updated'),
              ht_testResult(lazy.value, 'updated'),
            ]);
          }
        `),
      ];
      await transpileAndRunBrs(files, undefined, true, undefined, false, { transpileOptions: { lazyInject: true } });
    });

    it('reports invalid cyclic interface heritage without recursing indefinitely', async () => {
      const file = new HsTestFile('source/models.ts', `
        export interface A extends B { value: string; }
        export interface B extends A { label: string; }
        export class Model implements B { value = 'value'; label = 'label'; }
        export function read(item: A) { return item.value; }
      `);
      const builder = new ProgramBuilder();
      try {
        await builder.runTestFiles([file, ...getBridgeFiles()]);
        const diagnostics = builder.program.tsProgram.tsProgram.getSemanticDiagnostics(file.hsFile.tsSourceFile);
        expect(diagnostics.filter(d => d.code === 2310)).toHaveLength(2);
      } finally {
        builder.program.cleanup();
      }
    });
  });

  describe('Sub-interface narrowing (should NOT inherit vague from parent)', () => {

    it('should NOT warn when accessing .id through sub-interface with no @state implementor', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('source/IIdentifiable.ts', `
          export interface IIdentifiable { id: string; }
        `),
        new HsTestFile('source/ISimpleItem.ts', `
          import { IIdentifiable } from './IIdentifiable';
          export interface ISimpleItem extends IIdentifiable { label: string; }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IIdentifiable } from './IIdentifiable';
          export function state(target: any, propertyKey: string): void {}
          export class BaseView implements IIdentifiable {
            @state id: string = "view1";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISimpleItem } from './ISimpleItem';
          import { BaseView } from './StateClass';
          function _main() {
            const item: ISimpleItem = { id: 'item1', label: 'test' };
            const value = item.id;
            ht_return([ht_testResult(value, "item1")]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const vagueDiag = diagnostics.find(d => d.message?.includes('VagueStateFieldUsage') && d.message?.includes('id'));
      expect(vagueDiag).toBeUndefined();
      expect(files.find(file => file.path === 'source/main.ts').hsFile.transpiledCode).toContain('value = item.id');
      builder.program.cleanup();
    });

    it('should STILL warn when accessing .id through parent interface that has @state implementor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IIdentifiable.ts', `
          export interface IIdentifiable { id: string; }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IIdentifiable } from './IIdentifiable';
          export function state(target: any, propertyKey: string): void {}
          export class BaseView implements IIdentifiable {
            @state id: string = "view1";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IIdentifiable } from './IIdentifiable';
          import { BaseView } from './StateClass';
          function _main() {
            const item: IIdentifiable = new BaseView();
            const value = item.id;
            ht_return([ht_testResult(value, "view1")]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

    it('should warn when sub-interface has a class that extends BaseView implementing it', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/IIdentifiable.ts', `
          export interface IIdentifiable { id: string; }
        `),
        new HsTestFile('source/ISimpleItem.ts', `
          import { IIdentifiable } from './IIdentifiable';
          export interface ISimpleItem extends IIdentifiable { label: string; }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IIdentifiable } from './IIdentifiable';
          import { ISimpleItem } from './ISimpleItem';
          export function state(target: any, propertyKey: string): void {}
          export class BaseView implements IIdentifiable {
            @state id: string = "view1";
          }
          export class ViewItem extends BaseView implements ISimpleItem {
            label: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { ISimpleItem } from './ISimpleItem';
          import { ViewItem } from './StateClass';
          function _main() {
            const item: ISimpleItem = new ViewItem();
            const value = item.id;
            ht_return([ht_testResult(value, "view1")]);
          }
        `)
      ], /VagueStateFieldUsage.*/);
    });

    it('should NOT warn for multi-level sub-interface with no @state implementor', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('source/IIdentifiable.ts', `
          export interface IIdentifiable { id: string; }
        `),
        new HsTestFile('source/IChannelItem.ts', `
          import { IIdentifiable } from './IIdentifiable';
          export interface IChannelItem extends IIdentifiable { channel: string; }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IIdentifiable } from './IIdentifiable';
          export function state(target: any, propertyKey: string): void {}
          export class BaseView implements IIdentifiable {
            @state id: string = "view1";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IChannelItem } from './IChannelItem';
          import { BaseView } from './StateClass';
          function _main() {
            const item: IChannelItem = { id: 'ch1', channel: 'test' };
            const value = item.id;
            ht_return([ht_testResult(value, "ch1")]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const vagueDiag = diagnostics.find(d => d.message?.includes('VagueStateFieldUsage') && d.message?.includes('id'));
      expect(vagueDiag).toBeUndefined();
    });

  });

});