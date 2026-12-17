import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('wrapping passed class methods in closures', async () => {
  //As func argument
  it('handles passing a class method and no binding, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            //this should wrap in a closure
            this.setOnAdd(this._add);
          }

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }

          private _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([
            //instance.add should become instance.add.call
          ht_testResult(instance.add(10), 23)
          ]);
        }
          `),
    ]);
  });
  it('handles passing a class method and no binding, when assigned from outside', async () => {
    //note - this case will automatically assign to the target class
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            //this should NOT
            this.setOnAdd(this._add);
          }

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();

          //needs to wrap instance._add as a closure here
          instance.setOnAdd(instance._add);

          ht_return([
            //should be instance.add.call
            ht_testResult(instance.add(10), 23)
          ]);
        }
          `),
    ]);

  });

  //AS assignment
  it('handles assigning a class method and no binding, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            this.add = this._add;
          }

          private _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);
  });
  it('handles assigning a class method and no binding, when assigned from outside', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.add = instance._add;

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);

  });
  //AS array value
  it('handles array deref a class method and no binding, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            this.add = [this._add][0];
          }

          private _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);
  });
  it('handles array deref a class method and no binding, when assigned from outside', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.add = [instance._add][0];

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);

  });


  it('does not wrap an optional call as a closure - this was an on device bug', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { BaseView } from './views';

        function _main() {
          const view = new BaseView();

          const a = view.getSubViewCount("id") || 20;
          view.subView = new BaseView();
          const b = view.getSubViewCount("id");

          ht_return([
            ht_testResult(a, 20, 'before subview'), // Ensures method is called
            ht_testResult(b, 10, 'after subview'), // Ensures method is called
          ]);
        }
        `
      ),
      new HsTestFile('source/views.ts',
        `
        export class BaseView {

          subView!: BaseView;

          getSubViewCount(id: string): number | undefined {
            return this.getSubView(id)?.ItemCount?.();
          }

          getSubViewCountFunction(id: string): () => number {
            return this.getSubView(id)?.ItemCount;
          }

          ItemCount() {
            const test = () => this.sayHello();
            return 10;
          }

          sayHello() {
            return 'hello';
          }

          getSubView(id: string): BaseView | undefined {
            return this.subView;
          }
        }

        `
      ),
    ]);
  });

  //END Wrapping function pointers in closures
});

describe('wrapping passed class methods in closures [BOUND]', async () => {
  //As func argument
  it('handles passing a class method, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            this.setOnAdd(this._add.bind(this));
          }

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }

          private _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);
  });
  it('handles passing a class method, when assigned from outside', async () => {
    //note - this case will automatically assign to the target class
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          setOnAdd(func: (v: number) => number) {
            this.add = func;
          }

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.setOnAdd(instance._add.bind(instance));

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);

  });

  //AS assignment
  it('handles assigning a class method, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            this.add = this._add.bind(this);
          }

          private _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);
  });
  it('handles assigning a class method, when assigned from outside', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.add = instance._add.bind(instance);

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);

  });
  //AS array value
  it('handles array deref a class method, when assigned from self', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          configure() {
            const a = this._add.bind(this);
            const b = [this._add][0];
            this.add = [this._add][0].bind(this);
          }

          private _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          const instance = new MyClass();
          instance.configure();

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);
  });
  it('handles array deref a class method, when assigned from outside', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.add = [instance._add][0].bind(instance);

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);

  });

  it('handles nested array deref a class method, when assigned from outside', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/MyClass.ts',
        `

        export class MyClass {
          value: number = 3;
          add: (v: number) => number;

          _add(v: number, second?: number): number {
            return v + 10 + this.value;
          }
        }`),

      new HsTestFile('source/main.ts',
        `// hs:no-module
          import { MyClass } from './MyClass';
        function _main() {
          hs_native_roku(\`m.value = 1\`);
          const instance = new MyClass();
          //in this case, this will be main!!
          instance.add = [[null, instance._add]][0][1].bind(instance);

          ht_return([ht_testResult(instance.add(10), 23)]);
        }
          `),
    ]);

  });

  //END Wrapping function pointers in closures [BOUND]
});


