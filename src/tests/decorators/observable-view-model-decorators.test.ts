/** Observable view-model emission and runtime contracts, including known regressions. */
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Observable view-model decorators', () => {
  it('sanity: 01 observableField reads, writes, increments and notification policy', async () => {
    const result = await runModelTest(`
      export class Model extends HsObservable {
        @observableField x = 0;
        @observableField(true) loud = 0;

        exercise(v: number) {
          this.x = v;
          const read = this.x;
          this.x += 1;
          this.x++;
          return [read, this.x];
        }
      }
    `, `
      import { Model } from './Models';
      function _main() {
        const model = new Model();
        const owner = { _hid: 'observer' };
        const changes: unknown[][] = [];
        model.addObserver('x', owner, (key, value) => { changes.push([key, value]); });
        model.addObserver('loud', owner, (key, value) => { changes.push([key, value]); });
        const internal = model.exercise(2);
        model.x = 4;
        model.x = 10;
        model.x = 10;
        const external = model.x;
        model.loud = 5;
        model.loud = 5;
        ht_return([
          ht_testResult(internal, [2, 4], 'internal reads and increments'),
          ht_testResult(external, 10, 'external read and write'),
          ht_testResult(model.loud, 5, 'always-notify value'),
          ht_testResult(changes, [['x', 2], ['x', 3], ['x', 4], ['x', 10], ['loud', 5], ['loud', 5]], 'field names, values and duplicate suppression'),
        ]);
      }
    `);
    const modelSource = getBrs(result, 'Models');
    const mainSource = getBrs(result, 'main');
    expect.soft(modelSource).toContain('m.setField("x", v)');
    expect.soft(modelSource).toContain('read = m.getField("x")');
    expect.soft(modelSource).toMatch(/m\.setField\("x", m\.getField\("x"\) \+ 1\)\s+m\.setField\("x", m\.getField\("x"\) \+ 1\)/);
    expect.soft(modelSource).toContain('m.onlyNotifyOnChangeKeys["loud"] = true');
    expect.soft(mainSource).toContain('model.setField("x", 10)');
    expect.soft(mainSource).toContain('external = model.getField("x")');
    expect.soft(mainSource).toContain('model.setField("loud", 5)');
    verifyRuntime(result);
  });

  it('02 observable filters, replacement, owner notification, disposal and resume', async () => {
    const result = await runModelTest(`
      export class Model extends HsObservable {
        @observable(['a', 'b']) other?: Other;
        updates: string[][] = [];

        attach(value: Other) {
          this.other = value;
          return this.other;
        }

        protected override onObservableFieldUpdated(name: string, field: string) {
          this.updates.push([name, field]);
        }
      }
    `, `
      import { Model, Other } from './Models';
      function _main() {
        const model = new Model();
        const first = new Other();
        const second = new Other();
        const owner = { _hid: 'observer' };
        const ownChanges: unknown[][] = [];
        model.addObserver('other', owner, (key, value) => { ownChanges.push([key, (value as Other).a]); });
        const attached = model.attach(first);
        first.a = 1;
        first.b = 2;
        first.c = 3;
        second.a = 10;
        model.other = second;
        const readBack = model.other;
        first.a = 4;
        first.b = 5;
        second.b = 6;
        second.c = 7;
        model.dispose();
        second.a = 8;
        second.b = 9;
        const afterDispose = model.updates.slice();
        model.resumeObserving();
        second.a = 11;
        second.b = 12;
        second.c = 13;
        ht_return([
          ht_testResult(attached === first, true, 'internal assignment read'),
          ht_testResult(readBack === second, true, 'external assignment read'),
          ht_testResult(ownChanges, [['other', 0], ['other', 10]], 'owner observes both assignments and values'),
          ht_testResult(afterDispose, [['other', 'a'], ['other', 'b'], ['other', 'b']], 'replacement detaches old object and dispose stops callbacks'),
          ht_testResult(model.updates, [['other', 'a'], ['other', 'b'], ['other', 'b'], ['other', 'a'], ['other', 'b']], 'resume restores only listed fields with correct callback arguments'),
        ]);
      }
    `);
    const modelSource = getBrs(result, 'Models');
    const mainSource = getBrs(result, 'main');
    expect.soft(modelSource).toMatch(/m\.other = hs_core_setObservable\(m, invalid, "other", \[\s*"a",\s*"b"\s*\]\)/);
    expect.soft(modelSource).toContain('m.setObservableStateField("other", value)');
    expect.soft(modelSource).toContain('return m.getField("other")');
    expect.soft(mainSource).toContain('model.setObservableStateField("other", second)');
    expect.soft(mainSource).toContain('readBack = model.getField("other")');
    expect.soft(modelSource).toContain('observableObjects[key].removeObservers(m)');
    expect.soft(modelSource).toContain('value = m.getField(key)');
    verifyRuntime(result);
  });

  it('03 observable without arguments observes every field through internal state', async () => {
    const result = await runModelTest(`
      export class Model extends HsObservable {
        @observable() other?: Other;
        updates: string[][] = [];

        protected override onObservableFieldUpdated(name: string, field: string) {
          this.updates.push([name, field]);
        }
      }
    `, `
      import { Model, Other } from './Models';
      function _main() {
        const model = new Model();
        const other = new Other();
        model.other = other;
        other.a = 1;
        other.b = 2;
        other.c = 3;
        ht_return([
          ht_testResult(model.other === other, true, 'default observable read'),
          ht_testResult(model.updates, [['other', 'a'], ['other', 'b'], ['other', 'c']], 'all fields arrive with their original names'),
        ]);
      }
    `);
    expect.soft(getBrs(result, 'Models')).toContain('m.other = hs_core_setObservable(m, invalid, "other", ["__internalState"])');
    expect.soft(getBrs(result, 'main')).toContain('model.setObservableStateField("other", other)');
    expect.soft(getBrs(result, 'main')).toContain('model.getField("other")');
    verifyRuntime(result);
  });

  it('04 observable registrations inherit and remain isolated across siblings and instances', async () => {
    const result = await runModelTest(`
      export class Parent extends HsObservable {
        @observable(['a']) inherited?: Other;
        updates: string[][] = [];

        registrations() { return this.decoratedObservables!; }

        mutateRegistrations() {
          this.decoratedObservables!['extra'] = ['a'];
          this.decoratedObservables!['own'].push('a');
        }

        protected override onObservableFieldUpdated(name: string, field: string) {
          this.updates.push([name, field]);
        }
      }

      export class Left extends Parent { @observable(['b']) own?: Other; }
      export class Right extends Parent { @observable(['c']) own?: Other; }
    `, `
      import { Left, Right, Other } from './Models';
      function _main() {
        const left = new Left();
        const right = new Right();
        const anotherLeft = new Left();
        const inherited = new Other();
        const own = new Other();
        left.inherited = inherited;
        right.inherited = inherited;
        left.own = own;
        right.own = own;
        inherited.a = 1;
        own.a = 2;
        own.b = 3;
        own.c = 4;
        left.mutateRegistrations();
        ht_return([
          ht_testResult(left.registrations(), { inherited: ['a'], own: ['b', 'a'], extra: ['a'] }, 'left inherited and own registrations'),
          ht_testResult(right.registrations(), { inherited: ['a'], own: ['c'] }, 'sibling map and filter remain isolated'),
          ht_testResult(anotherLeft.registrations(), { inherited: ['a'], own: ['b'] }, 'same-class instance map and filter remain isolated'),
          ht_testResult(left.updates, [['inherited', 'a'], ['own', 'b']], 'left observes inherited and own fields'),
          ht_testResult(right.updates, [['inherited', 'a'], ['own', 'c']], 'right observes inherited and own fields'),
        ]);
      }
    `);
    const source = getBrs(result, 'Models');
    expect.soft(getBuilder(source, 'Parent')).toMatch(/m\.inherited = hs_core_setObservable\(m, invalid, "inherited", \[\s*"a"\s*\]\)/);
    expect.soft(getBuilder(source, 'Left')).toMatch(/m\.own = hs_core_setObservable\(m, invalid, "own", \[\s*"b"\s*\]\)/);
    expect.soft(getBuilder(source, 'Right')).toMatch(/m\.own = hs_core_setObservable\(m, invalid, "own", \[\s*"c"\s*\]\)/);
    expect.soft(getBuilder(source, 'Left')).toContain('m.super1_constructor()');
    expect.soft(getBuilder(source, 'Right')).toContain('m.super1_constructor()');
    verifyRuntime(result);
  });

  it('05 cross-file observable and observableField assignments preserve field types', async () => {
    const result = await runModelTest(`
      export class Model extends HsObservable {
        @observableField x = 0;
        @observable(['a']) other?: Other;
        updates: string[][] = [];

        protected override onObservableFieldUpdated(name: string, field: string) {
          this.updates.push([name, field]);
        }
      }
    `, `
      import { Model, Other } from './Models';
      import { change } from './Caller';
      function _main() {
        const model = new Model();
        const other = new Other();
        const owner = { _hid: 'observer' };
        const changes: unknown[][] = [];
        model.addObserver('x', owner, (key, value) => { changes.push([key, value]); });
        const values = change(model, other);
        ht_return([
          ht_testResult(values, [7, 9], 'cross-file reads after assignments'),
          ht_testResult(changes, [['x', 7]], 'cross-file field notification'),
          ht_testResult(model.updates, [['other', 'a']], 'cross-file observation attachment'),
        ]);
      }
    `, [new HsTestFile('source/Caller.ts', `
      import { Model, Other } from './Models';
      export function change(obj: Model, value: Other) {
        obj.other = value;
        obj.x = 7;
        const observed = obj.other;
        const x = obj.x;
        observed.a = 9;
        return [x, observed.a];
      }
    `)]);
    const callerSource = getBrs(result, 'Caller');
    expect.soft(callerSource).toContain('obj.setObservableStateField("other", value)');
    expect.soft(callerSource).toContain('obj.setField("x", 7)');
    expect.soft(callerSource).toContain('observed = obj.getField("other")');
    expect.soft(callerSource).toContain('x = obj.getField("x")');
    expect.soft(callerSource).toContain('observed.setField("a", 9)');
    verifyRuntime(result);
  });

  it('06 reference focus and requesting accessors dispatch internally, externally and from subclasses', async () => {
    const result = await runModelTest(`
      export class Model extends HsScreenViewModel {
        internal(target: string, value: boolean) {
          this.focus = target;
          this.requesting = value;
          return [this.focus, this.requesting];
        }
      }

      export class Child extends Model {
        fromChild(target: string, value: boolean) {
          this.focus = target;
          this.requesting = value;
          return [this.focus, this.requesting];
        }
      }
    `, `
      import { Child } from './Models';
      function _main() {
        const model = new Child();
        const owner = { _hid: 'observer' };
        const focusChanges: unknown[][] = [];
        const requestingChanges: unknown[][] = [];
        model.addObserver('focus', owner, (key, value) => { focusChanges.push([key, value]); });
        model.addObserver('requesting', owner, (key, value) => { requestingChanges.push([key, value]); });
        const initial = [model.focus, model.requesting];
        model.focus = 'external';
        model.requesting = true;
        const external = [model.focus, model.requesting];
        const internal = model.internal('internal', false);
        const child = model.fromChild('child', true);
        ht_return([
          ht_testResult(initial, ['', false], 'accessor defaults'),
          ht_testResult(external, ['external', true], 'external accessors'),
          ht_testResult(internal, ['internal', false], 'inherited internal accessors'),
          ht_testResult(child, ['child', true], 'subclass accessors'),
          ht_testResult(focusChanges, [['focus', 'external'], ['focus', 'internal'], ['focus', 'child']], 'base focus setter notifications'),
          ht_testResult(requestingChanges, [['requesting', true], ['requesting', false], ['requesting', true]], 'base requesting setter notifications'),
        ]);
      }
    `);
    const source = getBrs(result, 'Models');
    expect.soft(source).toContain('instance.get_focus = function()');
    expect.soft(source).toContain('return m.focusTarget');
    expect.soft(source).toContain('instance.set_focus = function(target)');
    expect.soft(source).toContain('m.focusTarget = target');
    expect.soft(source).toContain('m.setField("focus", target)');
    expect.soft(source).toContain('instance.get_requesting = function()');
    expect.soft(source).toContain('return m.isRequesting');
    expect.soft(source).toContain('instance.set_requesting = function(value)');
    expect.soft(source).toContain('m.isRequesting = value');
    expect.soft(source).toContain('m.setField("requesting", value)');
    for (const name of ['Model', 'Child']) {
      const builder = getBuilder(source, name);
      expect.soft(builder).toContain('m.set_focus(target)');
      expect.soft(builder).toContain('m.get_focus()');
      expect.soft(builder).toContain('m.set_requesting(value)');
      expect.soft(builder).toContain('m.get_requesting()');
    }
    const mainSource = getBrs(result, 'main');
    expect.soft(mainSource).toContain('model.set_focus("external")');
    expect.soft(mainSource).toContain('model.get_focus()');
    expect.soft(mainSource).toContain('model.set_requesting(true)');
    expect.soft(mainSource).toContain('model.get_requesting()');
    verifyRuntime(result);
  });

  it('07 view-style constructor, read and write output remains unchanged', async () => {
    const result = await runModelTest(`
      export class View {
        state: Record<string, any> = { x: 0 };
        @observableField x = 0;
        @observable(['a', 'b']) other = new Other();
        registeredKey!: string;
        registeredFields!: string[];
        updatedKey!: string;
        updatedValue!: Other;

        change(value: Other) {
          this.x = 1;
          this.other = value;
          return [this.x, this.other.a];
        }

        getField(field: string) { return this.state[field]; }
        setField(field: string, value: any) { this.state[field] = value; }
        setObservableStateField(field: string, value: any) { this.state[field] = value; }

        registerObservableField(key: string, fields: string[]) {
          this.registeredKey = key;
          this.registeredFields = fields;
        }

        updateObservable(key: string, value: Other) {
          this.updatedKey = key;
          this.updatedValue = value;
        }
      }
    `, `
      import { View, Other } from './Models';
      function _main() {
        const view = new View();
        const initialX = view.x;
        const other = new Other();
        other.a = 7;
        const changed = view.change(other);
        view.x = 2;
        view.other = other;
        ht_return([
          ht_testResult(initialX, 0, 'view initial state'),
          ht_testResult(view.registeredKey, 'other', 'view constructor registration'),
          ht_testResult(view.registeredFields, ['a', 'b'], 'view constructor filters'),
          ht_testResult(view.updatedKey, 'other', 'view constructor observation'),
          ht_testResult(view.updatedValue.a, 0, 'view initialized observable'),
          ht_testResult(changed, [1, 7], 'view internal access'),
          ht_testResult([view.x, view.other.a], [2, 7], 'view external access'),
        ]);
      }
    `);
    const viewSource = getBuilder(getBrs(result, 'Models'), 'View');
    expect.soft(viewSource).toContain('m.x = 0');
    expect.soft(viewSource).toMatch(/m\.other = hs_core_setObservable\(m, __hs_m_Models_1\(\)\.Other\(\), "other", \[\s*"a",\s*"b"\s*\]\)/);
    expect.soft(viewSource).toContain('m.setField("x", 1)');
    expect.soft(viewSource).toContain('m.setObservableStateField("other", value)');
    expect.soft(viewSource).toContain('m.getField("x"),');
    expect.soft(viewSource).toContain('m.getField("other").getField("a")');
    const mainSource = getBrs(result, 'main');
    expect.soft(mainSource).toContain('initialX = view.getField("x")');
    expect.soft(mainSource).toContain('view.setField("x", 2)');
    expect.soft(mainSource).toContain('view.setObservableStateField("other", other)');
    expect.soft(mainSource).toContain('view.getField("other").getField("a")');
    verifyRuntime(result);
  });

  it('08 regression: initialized observableField enters state and clears on its first write', async () => {
    const result = await runModelTest(`
      export class InitializedField extends HsObservable {
        @observableField x: number | undefined = 0;
      }
    `, `
      import { InitializedField } from './Models';
      function _main() {
        const model = new InitializedField();
        const initialData = model.getData<{ x: number }>();
        const owner = { _hid: 'observer' };
        const changes: unknown[][] = [];
        model.addObserver('x', owner, (key, value) => { changes.push([key, value]); });
        model.x = undefined;
        ht_return([
          ht_testResult(initialData, { x: 0 }, 'initializer is present in getData before any write'),
          ht_testResult(model.x, undefined, 'first write clears initialized observableField'),
          ht_testResult(changes, [['x', undefined]], 'first clear notifies field and value exactly once'),
        ]);
      }
    `);
    const constructor = getBuilder(getBrs(result, 'Models'), 'InitializedField');
    expect.soft(constructor, 'observableField initializer must enter observable state').not.toContain('m.x = 0');
    verifyRuntime(result);
  });

  it('09 regression: initialized observable clears, notifies and stays detached after resume', async () => {
    const result = await runModelTest(`
      export class InitializedObservable extends HsObservable {
        @observable(['a']) other: Other | undefined = new Other();
        updates: string[][] = [];

        protected override onObservableFieldUpdated(name: string, field: string) {
          this.updates.push([name, field]);
        }
      }
    `, `
      import { InitializedObservable } from './Models';
      function _main() {
        const model = new InitializedObservable();
        const previous = model.other!;
        const owner = { _hid: 'observer' };
        const changes: unknown[][] = [];
        model.addObserver('other', owner, (key, value) => { changes.push([key, value]); });
        previous.a = 1;
        const beforeClear = model.updates.slice();
        model.other = undefined;
        const cleared = model.other;
        previous.a = 2;
        const afterClear = model.updates.slice();
        model.resumeObserving();
        previous.a = 3;
        ht_return([
          ht_testResult(beforeClear, [['other', 'a']], 'initializer attached observation'),
          ht_testResult(cleared, undefined, 'first write clears initialized observable reference'),
          ht_testResult(changes, [['other', undefined]], 'owner notified of clear exactly once'),
          ht_testResult(afterClear, [['other', 'a']], 'old object stops delivering after clear'),
          ht_testResult(model.updates, [['other', 'a']], 'resume must not reattach cleared object'),
        ]);
      }
    `);
    const mainSource = getBrs(result, 'main');
    expect.soft(mainSource).toContain('model.setObservableStateField("other", invalid)');
    expect.soft(mainSource).toContain('cleared = model.getField("other")');
    verifyRuntime(result);
  });

  it('11 initialized observable fields use state setters through cross-file ancestry', async () => {
    const result = await transpileAndRunBrs([
      getObservableTestFile(''),
      new HsTestFile('source/Subclasses.ts', `
        import { HsObservable, HsScreenViewModel, Other, observable, observableField } from './Models';
        type roLongInteger = number & { __brand: 'roLongInteger' };

        export class DirectModel extends HsObservable {
          @observableField x = 0;
        }

        export class InitializedModel extends HsScreenViewModel {
          @observableField x = 0;
          @observableField(true) loud = 0;
          @observableField longValue: roLongInteger = 15 as roLongInteger;
          @observableField(true) longLoud: roLongInteger = 16 as roLongInteger;
          @observable(['a']) other = new Other();
          @observable(['a']) optional?: Other;
          updates: string[][] = [];

          protected override onObservableFieldUpdated(name: string, field: string) {
            this.updates.push([name, field]);
          }
        }
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { DirectModel, InitializedModel } from './Subclasses';
        function _main() {
          const direct = new DirectModel();
          const model = new InitializedModel();
          const initial = model.getData<{ x: number; loud: number }>();
          const changes: unknown[][] = [];
          model.addObserver('loud', { _hid: 'observer' }, (key, value) => { changes.push([key, value]); });
          model.loud = 0;
          model.loud = 0;
          model.other.a = 1;
          ht_return([
            ht_testResult(direct.getData<{ x: number }>(), { x: 0 }, 'direct cross-file ancestor initializes state'),
            ht_testResult([initial.x, initial.loud], [0, 0], 'indirect cross-file ancestor initializes state'),
            ht_testResult(changes, [['loud', 0], ['loud', 0]], 'always-notify flag survives initialization'),
            ht_testResult([model.longValue, model.longLoud], [15, 16], 'long initializers retain their values'),
            ht_testResult([hs_isLong(model.longValue), hs_isLong(model.longLoud)], [true, true], 'long initializers retain their runtime types'),
            ht_testResult(model.optional, undefined, 'uninitialized observable remains empty'),
            ht_testResult(model.updates, [['other', 'a']], 'initialized observable still registers observation'),
          ]);
        }
      `),
    ], undefined, false);
    const source = getBrs(result, 'Subclasses');
    expect.soft(getBuilder(source, 'DirectModel')).toContain('m.setField("x", 0)');
    const builder = getBuilder(source, 'InitializedModel');
    expect.soft(builder).toContain('m.setField("x", 0)');
    expect.soft(builder).not.toContain('m.x = 0');
    expect.soft(builder).toMatch(/m\.onlyNotifyOnChangeKeys\["loud"\] = true\s+m\.setField\("loud", 0\)/);
    expect.soft(builder).toMatch(/m\.setField\("longValue", hs_makeLong\(15&?\)\)/);
    expect.soft(builder).toMatch(/m\.onlyNotifyOnChangeKeys\["longLoud"\] = true\s+m\.setField\("longLoud", hs_makeLong\(16&?\)\)/);
    expect.soft(builder).toContain('m.setField("other", hs_core_setObservable(m, __hs_m_Models_1().Other(), "other", [\n        "a"\n]))');
    expect.soft(builder).toContain('m.optional = hs_core_setObservable(m, invalid, "optional", [\n        "a"\n])');
    verifyRuntime(result);
  });

  it('12 initialized decorators without an HsObservable ancestor keep raw assignments', async () => {
    const result = await runModelTest(`
      export class Unrelated {
        onlyNotifyOnChangeKeys: Record<string, boolean> = {};
        registered: Record<string, string[]> = {};
        @observableField x = 0;
        @observableField(true) loud = 0;
        @observable(['a']) other = new Other();

        getField(key: string) { return (this as Record<string, any>)[key]; }
        setField(key: string, value: any) { (this as Record<string, any>)[key] = value; }
        registerObservableField(key: string, fields: string[]) { this.registered[key] = fields; }
        updateObservable(key: string, value: Other) { return value; }
      }
    `, `
      import { Unrelated } from './Models';
      function _main() {
        const model = new Unrelated();
        ht_return([
          ht_testResult([model.x, model.loud, model.other.a], [0, 0, 0], 'unrelated initial values'),
          ht_testResult(model.onlyNotifyOnChangeKeys['loud'], true, 'unrelated always-notify flag'),
          ht_testResult(model.registered, { other: ['a'] }, 'unrelated observable registration'),
        ]);
      }
    `);
    const builder = getBuilder(getBrs(result, 'Models'), 'Unrelated');
    expect.soft(builder).toContain('m.x = 0');
    expect.soft(builder).toMatch(/m\.loud = 0\s+m\.onlyNotifyOnChangeKeys\["loud"\] = true/);
    expect.soft(builder).toMatch(/m\.other = hs_core_setObservable\(m, __hs_m_Models_1\(\)\.Other\(\), "other", \[\s*"a"\s*\]\)/);
    expect.soft(builder).not.toContain('m.setField("x", 0)');
    expect.soft(builder).not.toContain('m.setField("other", hs_core_setObservable(');
    verifyRuntime(result);
  });

});

function getObservableTestFile(classes: string): HsTestFile {
  return new HsTestFile('source/Models.ts', `
    type JsonData = Record<string, any>;
    interface IIdentifiable { _hid: string; }
    type ObservableStateCallback = (key: string, value: unknown) => void;
    let nextObservableId = 0;

    function getUniqueViewId(): number {
      nextObservableId += 1;
      return nextObservableId;
    }

    export function observable(fields?: string[]) {
      return function (target: any, key?: string): void {};
    }

    export function observableField(target: any, key: string): void;
    export function observableField(alwaysNotify?: boolean): (target: any, key: string) => void;
    export function observableField(targetOrAlwaysNotify?: any, key?: string): void | ((target: any, propertyKey: string) => void) {
      if (arguments.length >= 2 && typeof key === 'string') {
        return;
      }
      return function (target: any, propertyKey: string): void {};
    }

    export class HsObservable {
      version = 0;
      private _state: JsonData = {};
      protected onlyNotifyOnChangeKeys: Record<string, boolean> = {};
      private eventHandlers: Record<string, Record<string, ObservableStateCallback>> = {};
      _hid?: string;
      protected observableObjects?: Record<string, HsObservable>;
      protected decoratedObservables?: Record<string, string[]>;

      constructor() {
        this._hid = \`observable_\${getUniqueViewId()}\`;
      }

      getData<T>(): T {
        const data: Partial<T> = {};
        for (const key in this._state) {
          if (Object.keys(this._state).includes(key)) {
            (data as JsonData)[key as string] = this._state[key] as T[keyof T];
          }
        }
        return data as T;
      }

      addObserver(key: string, owner: IIdentifiable, handler: ObservableStateCallback) {
        if (!this.eventHandlers[key]) {
          this.eventHandlers[key] = {};
        }
        this.eventHandlers[key][owner._hid!] = handler;
      }

      removeObservers(owner: IIdentifiable) {
        for (const key in this.eventHandlers) {
          delete this.eventHandlers[key][owner._hid!];
        }
      }

      registerObservableField(field: string, fieldFilters?: string[]): void {
        if (!this.decoratedObservables) {
          this.decoratedObservables = {};
        }
        this.decoratedObservables[field] = fieldFilters ?? ['__internalState'];
      }

      updateObservable(observedFieldName: string, value?: HsObservable): HsObservable | undefined {
        if (!this._hid) {
          this._hid = \`observable_\${getUniqueViewId()}\`;
        }
        if (!this.observableObjects) {
          this.observableObjects = {};
        }
        const previous = this.observableObjects[observedFieldName];
        if (previous) {
          previous.removeObservers(this as unknown as IIdentifiable);
        }
        if (value) {
          const fields = this.decoratedObservables?.[observedFieldName] ?? ['__internalState'];
          for (const subField of fields) {
            value.addObserver(subField, this as unknown as IIdentifiable, (changedField) => {
              this.onObservableFieldUpdated(observedFieldName, changedField);
            });
          }
          this.observableObjects[observedFieldName] = value;
        } else {
          delete this.observableObjects[observedFieldName];
        }
        return value;
      }

      setObservableStateField(key: string, value: unknown) {
        this.updateObservable(key, value as HsObservable | undefined);
        this.setField(key, value);
      }

      protected onObservableFieldUpdated(observableFieldName: string, field: string): void {}

      dispose(): void {
        const observableObjects = this.observableObjects;
        if (observableObjects) {
          for (const key in observableObjects) {
            observableObjects[key].removeObservers(this as unknown as IIdentifiable);
          }
        }
        this.observableObjects = {};
      }

      resumeObserving(): void {
        const decoratedObservables = this.decoratedObservables;
        if (!decoratedObservables) {
          return;
        }
        for (const key in decoratedObservables) {
          const value = this.getField(key) as HsObservable | undefined;
          if (value) {
            this.updateObservable(key, value);
          }
        }
      }

      protected notifyValueChanged(key: string, value: unknown) {
        this.version++;
        for (const currentKey of [key, '__internalState']) {
          if (this.eventHandlers[currentKey]) {
            for (const handlerKey in this.eventHandlers[currentKey]) {
              this.eventHandlers[currentKey][handlerKey](key, value);
            }
          }
        }
      }

      setField(key: string, value: unknown) {
        if (!this.onlyNotifyOnChangeKeys[key] && this._state[key] === value) {
          return;
        }
        this._state[key] = value;
        this.notifyValueChanged(key, value);
      }

      getField(key: string): unknown {
        if (Object.keys(this._state).includes(key)) {
          return this._state[key];
        } else {
          return (this as JsonData)[key];
        }
      }
    }

    export class HsViewModel extends HsObservable {
      private focusTarget = '';

      get focus(): string {
        return this.focusTarget;
      }

      set focus(target: string) {
        this.focusTarget = target;
        this.setField('focus', target);
      }
    }

    export class HsScreenViewModel extends HsViewModel {
      private isRequesting = false;

      get requesting(): boolean {
        return this.isRequesting;
      }

      set requesting(value: boolean) {
        this.isRequesting = value;
        this.setField('requesting', value);
      }
    }

    export class Other extends HsObservable {
      @observableField a = 0;
      @observableField b = 0;
      @observableField c = 0;
    }

    ${classes}
  `);
}

async function runModelTest(classes: string, main: string, extraFiles: HsTestFile[] = []) {
  return transpileAndRunBrs([
    getObservableTestFile(classes),
    ...extraFiles,
    new HsTestFile('source/main.ts', `// hs:no-module\n${main}`),
  ], undefined, false);
}

type TestRun = Awaited<ReturnType<typeof runModelTest>>;

function getBrs(result: TestRun, name: string): string {
  const file = result.files.find(file => file.path.endsWith(`/${name}.brs`));
  expect(file, `emitted ${name}.brs`).toBeDefined();
  return file!.contents;
}

function getBuilder(source: string, name: string): string {
  const start = source.indexOf(`module.__${name}_builder = function()`);
  const end = source.indexOf(`module.${name} = function(`, start);
  expect(start, `${name} builder start`).toBeGreaterThanOrEqual(0);
  expect(end, `${name} builder end`).toBeGreaterThan(start);
  return source.slice(start, end);
}

function verifyRuntime(result: TestRun): void {
  expect(result.result.exitReason).toBe(result.expectedResult.exitReason);
  expect(Array.isArray(result.result.returnValue), 'ht_return supplied runtime assertions').toBe(true);
  expect(result.result.returnValue.length).toBeGreaterThan(0);
  for (const check of result.result.returnValue) {
    expect.soft(check.v, check.d).toEqual(check.e);
  }
}

describe('Observable view-model super accessor forwarding', () => {
  it('10 regression: accessor override reaches the base backing field and notification', async () => {
    const result = await runModelTest(`
      export class ForwardViewModel extends HsViewModel {
        override get focus(): string { return super.focus; }
        override set focus(target: string) { super.focus = target; }
      }
    `, `
      import { ForwardViewModel } from './Models';
      function _main() {
        const model = new ForwardViewModel();
        const owner = { _hid: 'observer' };
        const changes: unknown[][] = [];
        model.addObserver('focus', owner, (key, value) => { changes.push([key, value]); });
        const initial = model.focus;
        model.focus = 'target';
        const readBack = model.focus;
        const backing = (model as unknown as Record<string, unknown>)['focusTarget'];
        ht_return([
          ht_testResult(initial, '', 'super getter reads base initial backing field'),
          ht_testResult(readBack, 'target', 'forwarding accessor read after write'),
          ht_testResult(backing, 'target', 'super setter updates base backing field'),
          ht_testResult(changes, [['focus', 'target']], 'super setter notifies through base setField'),
          ht_testResult(model.getData<{ focus: string }>(), { focus: 'target' }, 'super setter populates base observable state'),
        ]);
      }
    `);
    const source = getBuilder(getBrs(result, 'Models'), 'ForwardViewModel');
    expect.soft(source, 'super setter must call the base accessor').not.toContain('m.super1_focus = target');
    expect.soft(getBrs(result, 'main')).toContain('model.set_focus("target")');
    expect.soft(getBrs(result, 'main')).toContain('readBack = model.get_focus()');
    verifyRuntime(result);
  });

  it('13 super accessor forwarding reaches each parent in a three-level chain', async () => {
    const result = await runModelTest(`
      export class Middle extends HsViewModel {
        override get focus(): string { return '[' + super.focus + ']'; }
        override set focus(target: string) { super.focus = target + ':middle'; }
      }
      export class Leaf extends Middle {
        override get focus(): string { return '{' + super.focus + '}'; }
        override set focus(target: string) { super.focus = target + ':leaf'; }
      }
    `, `
      import { Leaf } from './Models';
      function _main() {
        const model = new Leaf();
        const changes: unknown[][] = [];
        model.addObserver('focus', { _hid: 'observer' }, (key, value) => { changes.push([key, value]); });
        const initial = model.focus;
        model.focus = 'target';
        ht_return([
          ht_testResult(initial, '{[]}', 'each getter reaches its parent'),
          ht_testResult(model.focus, '{[target:leaf:middle]}', 'three-level getter and setter forwarding'),
          ht_testResult(changes, [['focus', 'target:leaf:middle']], 'base setter notifies once'),
          ht_testResult(model.getData<{ focus: string }>(), { focus: 'target:leaf:middle' }, 'base setter receives both transformations'),
        ]);
      }
    `);
    const source = getBrs(result, 'Models');
    for (const [name, index] of [['Middle', 1], ['Leaf', 2]] as const) {
      const builder = getBuilder(source, name);
      expect.soft(builder).toContain(`instance.super${index}_get_focus = instance.get_focus`);
      expect.soft(builder).toContain(`instance.super${index}_set_focus = instance.set_focus`);
      expect.soft(builder).toContain(`m.super${index}_get_focus()`);
      expect.soft(builder).toContain(`m.super${index}_set_focus(target +`);
      expect.soft(builder).not.toContain(`instance.super${index}_focus = instance.focus`);
    }
    verifyRuntime(result);
  });

  it('14 getter-only and setter-only overrides select matching parent accessors', async () => {
    const result = await runModelTest(`
      export class GetterOnly extends HsViewModel {
        override get focus(): string { return super.focus; }
      }
      export class SetterOnly extends HsViewModel {
        override set focus(target: string) { super.focus = target; }
      }
      export class ReadBase {
        protected stored = 'read';
        get focus(): string { return this.stored; }
      }
      export class ReadChild extends ReadBase {
        override get focus(): string { return super.focus; }
        override set focus(target: string) { this.stored = target; }
      }
      export class WriteBase {
        protected stored = '';
        set focus(target: string) { this.stored = target; }
      }
      export class WriteChild extends WriteBase {
        override get focus(): string { return this.stored; }
        override set focus(target: string) { super.focus = target; }
      }
    `, `
      import { GetterOnly, SetterOnly, ReadChild, WriteChild } from './Models';
      function _main() {
        const getter = new GetterOnly();
        const setter = new SetterOnly();
        const read = new ReadChild();
        const write = new WriteChild();
        const changes: unknown[][] = [];
        setter.addObserver('focus', { _hid: 'observer' }, (key, value) => { changes.push([key, value]); });
        setter.focus = 'setter';
        const readInitial = read.focus;
        read.focus = 'read-child';
        write.focus = 'write-child';
        ht_return([
          ht_testResult(getter.focus, '', 'getter-only override calls parent getter'),
          ht_testResult(setter.getData<{ focus: string }>(), { focus: 'setter' }, 'setter-only override calls parent setter'),
          ht_testResult(changes, [['focus', 'setter']], 'setter-only override preserves notification'),
          ht_testResult([readInitial, read.focus], ['read', 'read-child'], 'parent with only getter'),
          ht_testResult(write.focus, 'write-child', 'parent with only setter'),
        ]);
      }
    `);
    const source = getBrs(result, 'Models');
    const getter = getBuilder(source, 'GetterOnly');
    expect.soft(getter).toContain('instance.super1_get_focus = instance.get_focus');
    expect.soft(getter).toContain('m.super1_get_focus()');
    expect.soft(getter).not.toContain('instance.super1_set_focus');
    const setter = getBuilder(source, 'SetterOnly');
    expect.soft(setter).toContain('instance.super1_set_focus = instance.set_focus');
    expect.soft(setter).toContain('m.super1_set_focus(target)');
    expect.soft(setter).not.toContain('instance.super1_get_focus');
    const read = getBuilder(source, 'ReadChild');
    expect.soft(read).toContain('instance.super0_get_focus = instance.get_focus');
    expect.soft(read).toContain('m.super0_get_focus()');
    expect.soft(read).not.toContain('instance.super0_set_focus');
    const write = getBuilder(source, 'WriteChild');
    expect.soft(write).toContain('instance.super0_set_focus = instance.set_focus');
    expect.soft(write).toContain('m.super0_set_focus(target)');
    expect.soft(write).not.toContain('instance.super0_get_focus');
    verifyRuntime(result);
  });

  it('15 regular super method alias and call retain their previous emission', async () => {
    const result = await runModelTest(`
      export class RegularBase {
        method(): string { return 'base'; }
      }
      export class Regular extends RegularBase {
        override method(): string { return super.method(); }
      }
    `, `
      import { Regular } from './Models';
      function _main() {
        ht_return([ht_testResult(new Regular().method(), 'base', 'regular super call')]);
      }
    `);
    const builder = getBuilder(getBrs(result, 'Models'), 'Regular');
    expect.soft(builder).toContain('instance.super0_method = instance.method \n');
    expect.soft(builder).toMatch(/return\s+m\.super0_method\(\)/);
    expect.soft(builder).toContain('instance.super0_constructor = instance.constructor \n');
    expect.soft(builder).toContain('m.super0_constructor()');
    verifyRuntime(result);
  });

  it('16 compound super accessor assignment uses the existing getter and setter machinery', async () => {
    const result = await runModelTest(`
      export class Counter {
        private stored = 1;
        get amount(): number { return this.stored; }
        set amount(value: number) { this.stored = value; }
      }
      export class Accumulator extends Counter {
        override get amount(): number { return super.amount; }
        override set amount(value: number) { super.amount += value; }
      }
    `, `
      import { Accumulator } from './Models';
      function _main() {
        const model = new Accumulator();
        model.amount = 2;
        const first = model.amount;
        model.amount = 4;
        ht_return([
          ht_testResult(first, 3, 'compound assignment reads then writes parent value'),
          ht_testResult(model.amount, 7, 'repeated compound assignment'),
        ]);
      }
    `);
    const builder = getBuilder(getBrs(result, 'Models'), 'Accumulator');
    expect.soft(builder).toContain('instance.super0_get_amount = instance.get_amount');
    expect.soft(builder).toContain('instance.super0_set_amount = instance.set_amount');
    expect.soft(builder).toMatch(/m\.super0_set_amount\(\s*m\.super0_get_amount\(\) \+ value\)/);
    verifyRuntime(result);
  });

});
