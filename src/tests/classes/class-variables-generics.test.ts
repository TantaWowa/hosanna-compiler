import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Class tests', async () => {
  describe('Class variables', async () => {

    it('supports class variables', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person } from './creatures';
      function _main(){
      const bob = new Person("bob");
      const cat = new Person("smoky");
      ht_return([
        ht_testResult(bob.name, "bob"),
        ht_testResult(cat.name, "smoky")
      ]);
      }
        `),
        new HsTestFile('source/creatures.ts',
          `export class Person{
        public name: string;
        constructor(name: string){
        this.name = name;
        }
      }
      `),
      ]);
    });

    it('supports class variable with empty template string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person } from './creatures';
      function _main(){
      const bob = new Person();
      ht_return([
        ht_testResult(bob.name, "")
      ]);
      }
        `),
        new HsTestFile('source/creatures.ts',
          `export class Person {
          public name = \`\`;
        constructor(){
        }
      }
      `),
      ]);
    });

    it('supports class variables with extended class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person } from './creatures';
      function _main(){
      const bob = new Person("bob");
      const cat = new Person("smoky");
      ht_return([
        ht_testResult(bob.name, "bob"),
        ht_testResult(cat.name, "smoky")
      ]);
      }
        `),
        new HsTestFile('source/creatures.ts',
          `export class Mammal{
        public name: string;
        constructor(name: string){
        this.name = name;
        }
      }
      export class Person extends Mammal{
        constructor(name: string){
        super(name);
        }
      }
      `),
      ]);
    });
    //END class variables
  });
  describe('generics', async () => {

    it('supports class with generic type', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person } from './creatures';
      function _main(){
      const bob = new Person<string>("bob");
      const cat = new Person<number>(10);
      ht_return([
        ht_testResult(bob.name, "bob"),
        ht_testResult(cat.name, 10)
      ]);
      }
        `),
        new HsTestFile('source/creatures.ts',
          `export class Person<T>{
        constructor(public name: T){
        }
      }
      `),
      ]);
    });

    it('supports class with generic type and extends', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      import { Person } from './creatures';
      function _main(){
      const bob = new Person<string>("bob");
      const cat = new Person<number>(10);
      ht_return([
        ht_testResult(bob.name, "bob"),
        ht_testResult(cat.name, 10)
      ]);
      }
        `),
        new HsTestFile('source/creatures.ts',
          `export class Mammal<T>{
        constructor(public name: T){
        }
      }
        export class Person<T> extends Mammal<T>{
        constructor(public name: T){
          super(name);
        }
      }
      `),
      ]);
    });

    //END generics
  });
});
