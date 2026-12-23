import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('hs_getClassByName', () => {
  it('should retrieve a class constructor by name using reflection data', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/TestClass.ts',
        `export class TestClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
          getValue(): string {
            return this.value;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { TestClass } from './TestClass';

        function _main() {
          // First, ensure the module is loaded by accessing the class directly
          // This ensures the module is cached in m.__hs_m
          const _ = TestClass;

          // Now get the class constructor by name
          const ClassConstructor: (value: string) => TestClass = hs_getClassByName("TestClass");

          // Verify we got a function and create an instance
          const instance = ClassConstructor("test-value");

          // Verify the instance works correctly
          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.value, "test-value"),
            ht_testResult(instance.getValue(), "test-value"),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should return invalid for non-existent class name', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/TestClass.ts',
        `export class TestClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module

        function _main() {
          // Try to get a non-existent class
          const result = hs_getClassByName("NonExistentClass");

          ht_return([
            ht_testResult(result, null),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should work with multiple classes in different modules', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/ClassA.ts',
        `export class ClassA {
          public name: string;
          constructor(name: string) {
            this.name = name;
          }
        }
      `),
      new HsTestFile('source/ClassB.ts',
        `export class ClassB {
          public id: number;
          constructor(id: number) {
            this.id = id;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { ClassA } from './ClassA';
        import { ClassB } from './ClassB';

        function _main() {
          // Ensure modules are loaded by accessing the classes
          const _a = ClassA;
          const _b = ClassB;

          // Get both classes by name (modules are now cached)
          const ClassAConstructor: (name: string) => ClassA = hs_getClassByName("ClassA");
          const ClassBConstructor: (id: number) => ClassB = hs_getClassByName("ClassB");

          // Create instances
          const instanceA = ClassAConstructor("A");
          const instanceB = ClassBConstructor(42);

          ht_return([
            ht_testResult(ClassAConstructor !== null, true),
            ht_testResult(ClassBConstructor !== null, true),
            ht_testResult(instanceA.name, "A"),
            ht_testResult(instanceB.id, 42),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should throw error for non-string class name', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module

        function _main() {
          let errorThrown = false;
          try {
            hs_getClassByName(null as any);
          } catch (e) {
            errorThrown = true;
          }

          ht_return([
            ht_testResult(errorThrown, true),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should retrieve a class constructor by file path and class name using path,ClassName format', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/utils/TestClass.ts',
        `export class TestClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
          getValue(): string {
            return this.value;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { TestClass } from './utils/TestClass';

        function _main() {
          // Ensure the module is loaded
          const _ = TestClass;

          // Get the class constructor by file path and class name
          const ClassConstructor: (value: string) => TestClass = hs_getClassByName("source/utils/TestClass,TestClass");

          // Verify we got a function and create an instance
          const instance = ClassConstructor("test-value");

          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.value, "test-value"),
            ht_testResult(instance.getValue(), "test-value"),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should work with paths without file extension', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/components/Button.ts',
        `export class Button {
          public label: string;
          constructor(label: string) {
            this.label = label;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { Button } from './components/Button';

        function _main() {
          const _ = Button;

          // Get the class constructor without .ts extension
          const ClassConstructor: (label: string) => Button = hs_getClassByName("source/components/Button,Button");
          const instance = ClassConstructor("Click Me");

          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance.label, "Click Me"),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should handle duplicate class names and return first match with warning', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/module1/DuplicateClass.ts',
        `export class DuplicateClass {
          public module: string = "module1";
          constructor() {}
        }
      `),
      new HsTestFile('source/module2/DuplicateClass.ts',
        `export class DuplicateClass {
          public module: string = "module2";
          constructor() {}
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { DuplicateClass as DuplicateClass1 } from './module1/DuplicateClass';
        import { DuplicateClass as DuplicateClass2 } from './module2/DuplicateClass';

        function _main() {
          // Ensure modules are loaded
          const _1 = DuplicateClass1;
          const _2 = DuplicateClass2;

          // Get class by simple name - should return first match (with warning)
          const ClassConstructor = hs_getClassByName("DuplicateClass");
          const instance = ClassConstructor();

          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.module, "module1"), // Should be first match
          ]);
        }
      `),
    ], undefined, false, /duplicate.*class.*name/i, true); // Enable reflection data generation, allow duplicate class name diagnostic
  });

  it('should handle duplicate class names with path,ClassName format to get specific class', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/module1/DuplicateClass.ts',
        `export class DuplicateClass {
          public module: string = "module1";
          constructor() {}
        }
      `),
      new HsTestFile('source/module2/DuplicateClass.ts',
        `export class DuplicateClass {
          public module: string = "module2";
          constructor() {}
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { DuplicateClass as DuplicateClass1 } from './module1/DuplicateClass';
        import { DuplicateClass as DuplicateClass2 } from './module2/DuplicateClass';

        function _main() {
          // Ensure modules are loaded
          const _1 = DuplicateClass1;
          const _2 = DuplicateClass2;

          // Get specific class by path
          const ClassConstructor1 = hs_getClassByName("source/module1/DuplicateClass,DuplicateClass");
          const ClassConstructor2 = hs_getClassByName("source/module2/DuplicateClass,DuplicateClass");

          const instance1 = ClassConstructor1();
          const instance2 = ClassConstructor2();

          ht_return([
            ht_testResult(ClassConstructor1 !== null, true),
            ht_testResult(ClassConstructor2 !== null, true),
            ht_testResult(instance1.module, "module1"),
            ht_testResult(instance2.module, "module2"),
          ]);
        }
      `),
    ], undefined, false, /duplicate.*class.*name/i, true); // Enable reflection data generation, allow duplicate class name diagnostic
  });

  it('should return invalid for non-existent path with path,ClassName format', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module

        function _main() {
          // Try to get a class from a non-existent path
          const result = hs_getClassByName("non/existent/path,SomeClass");

          ht_return([
            ht_testResult(result, null),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should retrieve a class constructor without pre-loading the module (fallback path)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/LazyLoadedClass.ts',
        `export class LazyLoadedClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
          getValue(): string {
            return this.value;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        // Note: We intentionally do NOT import or access LazyLoadedClass here
        // This tests the fallback path in hs_getModuleByName that uses m.__hs_modules

        function _main() {
          // Get the class constructor by name WITHOUT pre-loading the module
          // This exercises the fallback path where hs_getModuleByName uses m.__hs_modules
          // and calls the function pointer to get the module object
          const ClassConstructor: (value: string) => { value: string; getValue(): string } = hs_getClassByName("LazyLoadedClass");

          // Verify we got a function and create an instance
          const instance = ClassConstructor("lazy-loaded-value");

          // Verify the instance works correctly
          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.value, "lazy-loaded-value"),
            ht_testResult(instance.getValue(), "lazy-loaded-value"),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should handle file names with underscores when retrieving class without pre-loading module', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/my_utility.ts',
        `export class MyUtility {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
          getValue(): string {
            return this.value;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        // Note: We intentionally do NOT import or access MyUtility here
        // This tests the fallback path in hs_getModuleByName that uses m.__hs_modules
        // The file name "my_utility.ts" becomes module name "my_utility_1", and we need
        // to correctly extract "my_utility" (not "my") as the base name

        function _main() {
          // Get the class constructor by name WITHOUT pre-loading the module
          // This exercises the fallback path where hs_getModuleByName uses m.__hs_modules
          // and correctly extracts the base name from "my_utility_1" -> "my_utility"
          const ClassConstructor: (value: string) => { value: string; getValue(): string } = hs_getClassByName("MyUtility");

          // Verify we got a function and create an instance
          const instance = ClassConstructor("test-value");

          // Verify the instance works correctly
          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.value, "test-value"),
            ht_testResult(instance.getValue(), "test-value"),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should correctly handle simple class names without comma (verifies instr() bug fix)', async () => {
    // This test specifically verifies that the bug fix for instr() >= 0 is correct.
    // In BrightScript, instr() returns 0 when substring is not found, and >= 1 when found.
    // The previous buggy condition "commaIndex >= 0" was always true, causing simple
    // class names to be incorrectly parsed as "path,ClassName" format.
    await transpileAndRunBrs([
      new HsTestFile('source/SimpleClass.ts',
        `export class SimpleClass {
          public id: number;
          constructor(id: number) {
            this.id = id;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { SimpleClass } from './SimpleClass';

        function _main() {
          // Ensure the module is loaded
          const _ = SimpleClass;

          // Get class by simple name (no comma) - this should work correctly
          // With the bug, this would incorrectly try to parse as "path,ClassName" format
          // because instr(",") returns 0 (not found), and 0 >= 0 is true
          const ClassConstructor: (id: number) => SimpleClass = hs_getClassByName("SimpleClass");

          // Verify we got a function and create an instance
          const instance = ClassConstructor(42);

          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.id, 42),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });

  it('should correctly parse file path from path,ClassName format without including comma (verifies left(commaIndex-1) fix)', async () => {
    // This test specifically verifies the bug fix where left(commaIndex) was including the comma.
    // With the bug: "path,ClassName" with comma at position 5 would use left(5) = "path," (wrong)
    // With the fix: "path,ClassName" with comma at position 5 uses left(4) = "path" (correct)
    // We use duplicate classes to ensure the path lookup actually matters and works correctly
    await transpileAndRunBrs([
      new HsTestFile('source/path1/TestClass.ts',
        `export class TestClass {
          public id: string = "path1";
          constructor() {}
        }
      `),
      new HsTestFile('source/path2/TestClass.ts',
        `export class TestClass {
          public id: string = "path2";
          constructor() {}
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { TestClass as TestClass1 } from './path1/TestClass';
        import { TestClass as TestClass2 } from './path2/TestClass';

        function _main() {
          // Ensure modules are loaded
          const _1 = TestClass1;
          const _2 = TestClass2;

          // Get specific classes by path - this verifies the comma parsing fix
          // If the bug existed, "source/path1/TestClass," would fail to match stored path "source/path1/TestClass"
          const ClassConstructor1 = hs_getClassByName("source/path1/TestClass,TestClass");
          const ClassConstructor2 = hs_getClassByName("source/path2/TestClass,TestClass");

          const instance1 = ClassConstructor1();
          const instance2 = ClassConstructor2();

          ht_return([
            ht_testResult(ClassConstructor1 !== null, true),
            ht_testResult(ClassConstructor2 !== null, true),
            ht_testResult(instance1.id, "path1"),
            ht_testResult(instance2.id, "path2"),
          ]);
        }
      `),
    ], undefined, false, /duplicate.*class.*name/i, true); // Enable reflection data generation, allow duplicate class name diagnostic
  });

  it('should correctly parse longer paths from path,ClassName format without including comma', async () => {
    // Test with a longer path to ensure the fix works for paths of various lengths
    await transpileAndRunBrs([
      new HsTestFile('source/utils/helpers/MyHelper.ts',
        `export class MyHelper {
          public id: number;
          constructor(id: number) {
            this.id = id;
          }
        }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { MyHelper } from './utils/helpers/MyHelper';

        function _main() {
          // Ensure the module is loaded
          const _ = MyHelper;

          // Get the class constructor using path,ClassName format
          // The path "source/utils/helpers/MyHelper" should be parsed correctly without the comma
          const ClassConstructor: (id: number) => MyHelper = hs_getClassByName("source/utils/helpers/MyHelper,MyHelper");

          // Verify we got a function and create an instance
          const instance = ClassConstructor(42);

          ht_return([
            ht_testResult(ClassConstructor !== null, true),
            ht_testResult(instance !== null, true),
            ht_testResult(instance.id, 42),
          ]);
        }
      `),
    ], undefined, false, undefined, true); // Enable reflection data generation
  });
});
