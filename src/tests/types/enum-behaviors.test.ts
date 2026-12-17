import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('enum behaviors', () => {
  describe('Object.keys on enums', () => {
    it('returns keys for string enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Status {
      Success = "success",
      Failure = "failure",
      Pending = "pending"
    }
    function _main(){
      const keys = Object.keys(Status);
      ht_return([
        ht_testResult(keys.length, 3),
        ht_testResult(keys[0], 'Success'),
        ht_testResult(keys[1], 'Failure'),
        ht_testResult(keys[2], 'Pending'),
      ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('returns keys for number enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Priority {
      Low = 1,
      Medium = 2,
      High = 3
    }
    function _main(){
      const keys = Object.keys(Priority);
      ht_return([
        ht_testResult(keys.length, 3),
        ht_testResult(keys[0], 'Low'),
        ht_testResult(keys[1], 'Medium'),
        ht_testResult(keys[2], 'High'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('returns keys for mixed enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Mixed {
      First = "first",
      Second = 2,
      Third = "third"
    }
    function _main(){
      const keys = Object.keys(Mixed);
      ht_return([
        ht_testResult(keys.length, 3),
        ht_testResult(keys[0], 'First'),
        ht_testResult(keys[1], 'Second'),
        ht_testResult(keys[2], 'Third'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });
  });

  describe('Object.values on enums', () => {
    it('returns values for string enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Status {
      Success = "success",
      Failure = "failure",
      Pending = "pending"
    }
    function _main(){
      const values = Object.values(Status);
      ht_return([
        ht_testResult(values.length, 3),
        ht_testResult(values[0], 'success'),
        ht_testResult(values[1], 'failure'),
        ht_testResult(values[2], 'pending'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('returns values for number enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Priority {
      Low = 1,
      Medium = 2,
      High = 3
    }
    function _main(){
      const values = Object.values(Priority);
      ht_return([
        ht_testResult(values.length, 3),
        ht_testResult(values[0], 1),
        ht_testResult(values[1], 2),
        ht_testResult(values[2], 3),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('returns values for mixed enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Mixed {
      First = "first",
      Second = 2,
      Third = "third"
    }
    function _main(){
      const values = Object.values(Mixed);
      ht_return([
        ht_testResult(values.length, 3),
        ht_testResult(values[0], 'first'),
        ht_testResult(values[1], 2),
        ht_testResult(values[2], 'third'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });
  });

  describe('Object.entries on enums', () => {
    it('returns entries for string enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Status {
      Success = "success",
      Failure = "failure",
      Pending = "pending"
    }
    function _main(){
      const entries = Object.entries(Status);
      ht_return([
        ht_testResult(entries.length, 3),
        ht_testResult(entries[0][0], 'Success'),
        ht_testResult(entries[0][1], 'success'),
        ht_testResult(entries[1][0], 'Failure'),
        ht_testResult(entries[1][1], 'failure'),
        ht_testResult(entries[2][0], 'Pending'),
        ht_testResult(entries[2][1], 'pending'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('returns entries for number enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Priority {
      Low = 1,
      Medium = 2,
      High = 3
    }
    function _main(){
      const entries = Object.entries(Priority);
      ht_return([
        ht_testResult(entries.length, 3),
        ht_testResult(entries[0][0], 'Low'),
        ht_testResult(entries[0][1], 1),
        ht_testResult(entries[1][0], 'Medium'),
        ht_testResult(entries[1][1], 2),
        ht_testResult(entries[2][0], 'High'),
        ht_testResult(entries[2][1], 3),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });
  });

  describe('for...in iteration on enums', () => {
    it('iterates over string enum keys', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Status {
      Success = "success",
      Failure = "failure",
      Pending = "pending"
    }
    function _main(){
      const keys: string[] = [];
      for (const key in Status) {
        keys.push(key);
      }
      ht_return([
        ht_testResult(keys.length, 3),
        ht_testResult(keys[0], 'Success'),
        ht_testResult(keys[1], 'Failure'),
        ht_testResult(keys[2], 'Pending'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('iterates over number enum keys', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Priority {
      Low = 1,
      Medium = 2,
      High = 3
    }
    function _main(){
      const keys: string[] = [];
      for (const key in Priority) {
        keys.push(key);
      }
      ht_return([
        ht_testResult(keys.length, 3),
        ht_testResult(keys[0], 'Low'),
        ht_testResult(keys[1], 'Medium'),
        ht_testResult(keys[2], 'High'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });
  });

  describe('enum reverse lookups', () => {
    it('can access enum values by key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum Status {
      Success = "success",
      Failure = "failure"
    }
    function _main(){
      ht_return([
        ht_testResult(Status.Success, "success"),
        ht_testResult(Status.Failure, "failure"),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });
  });

  describe('Object methods still work on regular objects', () => {
    it('Object.keys works on regular objects', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const obj = { a: 1, b: 2, c: 3 };
      const keys = Object.keys(obj);
      ht_return([
        ht_testResult(keys.length, 3),
        ht_testResult(keys[0], 'a'),
        ht_testResult(keys[1], 'b'),
        ht_testResult(keys[2], 'c'),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('Object.values works on regular objects', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const obj = { a: 1, b: 2, c: 3 };
      const values = Object.values(obj);
      ht_return([
        ht_testResult(values.length, 3),
        ht_testResult(values[0], 1),
        ht_testResult(values[1], 2),
        ht_testResult(values[2], 3),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });

    it('Object.entries works on regular objects', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const obj = { a: 1, b: 2 };
      const entries = Object.entries(obj);
      ht_return([
        ht_testResult(entries.length, 2),
        ht_testResult(entries[0][0], 'a'),
        ht_testResult(entries[0][1], 1),
        ht_testResult(entries[1][0], 'b'),
        ht_testResult(entries[1][1], 2),
        ]);
    }
    `),
      ], undefined, false, undefined, true); // Enable reflection data generation
    });
  });
});
