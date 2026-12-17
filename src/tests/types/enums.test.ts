import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('enums', async () => {
  describe('declaration', async () => {
    it('can define enum from strings', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      enum Status {
        Success = "success",
        Failure = "failure"
      }
      function _main(){
        const a = Status.Success;
        const b = Status.Failure;
        // @ts-expect-error
        const c = a === b;
        // @ts-expect-error
        const d = a !== b;
        ht_return([
          ht_testResult(a, "success"),
          ht_testResult(b, "failure"),
          ht_testResult(c, false),
          ht_testResult(d, true)
        ]);
      }
    `),
      ]);
    })

    it('can define enum from numbers', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      enum Status {
        Success = 1,
        Failure = 2
      }
      function _main(){
        const a = Status.Success;
        const b = Status.Failure;
        // @ts-expect-error
        const c = a === b;
        // @ts-expect-error
        const d = a !== b;
        ht_return([
          ht_testResult(a, 1),
          ht_testResult(b, 2),
          ht_testResult(c, false),
          ht_testResult(d, true)
        ]);
      }
    `),
      ]);
    });

    it('can define enum from mixed', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      enum Status {
        Success = "success",
        Failure = 2
      }
      function _main(){
        const a = Status.Success;
        const b = Status.Failure;
        // @ts-expect-error
        const c = a === b;
        // @ts-expect-error
        const d = a !== b;
        ht_return([
          ht_testResult(a, "success"),
          ht_testResult(b, 2),
          ht_testResult(c, false),
          ht_testResult(d, true)
        ]);
      }
    `),
      ]);
    });

    it('can define enum from another enum', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      enum Status {
        Success = "success",
        Failure = "failure"
      }
      enum Result {
        Success = Status.Success,
        Failure = Status.Failure
      }
      function _main(){
        const a = Result.Success;
        const b = Result.Failure;
        // @ts-expect-error
        const c = a === b;
        // @ts-expect-error
        const d = a !== b;
        ht_return([
          ht_testResult(a, "success"),
          ht_testResult(b, "failure"),
          ht_testResult(c, false),
          ht_testResult(d, true)
        ]);
      }
    `),
      ]);

    });
    it('can define enum from another enum with different values, which is not yet processed', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          enum Status {
            Success = "success",
            Failure = "failure"
          }
          enum Result {
            Success = Status.Success,
            Failure = Status.Failure
          }
      function _main(){
        const a = Result.Success;
        const b = Result.Failure;
        // @ts-expect-error
        const c = a === b;
        // @ts-expect-error
        const d = a !== b;
        ht_return([
          ht_testResult(a, "success"),
          ht_testResult(b, "failure"),
          ht_testResult(c, false),
          ht_testResult(d, true)
        ]);
      }
    `),
      ]);
    });
  });

  it('can access string enum with computed property', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/events.ts',
        `// hs:no-module
        export enum CollectionEventType {
          ItemSelected = 'ItemSelected',
          ItemFocused = 'ItemFocused',
          ItemBlurred = 'ItemBlurred',
        }
        `),
      new HsTestFile('source/enumStuff.ts',
        `// hs:no-module
        import { CollectionEventType } from './events';
        function _main(){
          console.info(CollectionEventType['ItemSelected']);
          ht_return([
            ht_testResult(CollectionEventType['ItemSelected'], 'ItemSelected'),
          ]);
        }
        `),
    ]);
  });

it('can iterate over enum keys with for-in', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/events.ts',
      `// hs:no-module
      export enum CollectionEventType {
        ItemSelected = 'ItemSelected',
        ItemFocused = 'ItemFocused',
        ItemBlurred = 'ItemBlurred',
      }
      `),
    new HsTestFile('source/enumStuff.ts',
      `// hs:no-module
      import { CollectionEventType } from './events';
      function _main(){
        const keys = [];
        for (const key in CollectionEventType) {
          keys.push(key);
        }
        ht_return([
          ht_testResult(keys.length, 3),
          ht_testResult(keys[0], 'ItemBlurred'),
          ht_testResult(keys[1], 'ItemFocused'),
          ht_testResult(keys[2], 'ItemSelected'),
        ]);
      }
      `),
  ], undefined, true, undefined, true);
});

it('can get enum values with Object.values', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/events.ts',
      `// hs:no-module
      export enum CollectionEventType {
        ItemSelected = 'ItemSelected',
        ItemFocused = 'ItemFocused',
        ItemBlurred = 'ItemBlurred',
      }
      `),
    new HsTestFile('source/enumStuff.ts',
      `// hs:no-module
      import { CollectionEventType } from './events';
      function _main(){
        const values = [];
        for (const value of Object.values(CollectionEventType)) {
          values.push(value);
        }
        ht_return([
          ht_testResult(values.length, 3),
          ht_testResult(values[0], 'ItemBlurred'),
          ht_testResult(values[1], 'ItemFocused'),
          ht_testResult(values[2], 'ItemSelected'),
        ]);
      }
      `),
  ], undefined, true, undefined, true);
});

it('can iterate over enum keys with Object.keys', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/events.ts',
      `// hs:no-module
      export enum CollectionEventType {
        ItemSelected = 'ItemSelected',
        ItemFocused = 'ItemFocused',
        ItemBlurred = 'ItemBlurred',
      }
      `),
    new HsTestFile('source/enumStuff.ts',
      `// hs:no-module
      import { CollectionEventType } from './events';
      function _main(){
        const keys = [];
        for (const key of Object.keys(CollectionEventType)) {
          keys.push(key);
        }
        ht_return([
          ht_testResult(keys.length, 3),
          ht_testResult(keys[0], 'ItemBlurred'),
          ht_testResult(keys[1], 'ItemFocused'),
          ht_testResult(keys[2], 'ItemSelected'),
        ]);
      }
      `),
  ], undefined, true, undefined, true);
});

it('can iterate over enum with for-in (keys)', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/events.ts',
      `// hs:no-module
      export enum CollectionEventType {
        ItemSelected = 'ItemSelected',
        ItemFocused = 'ItemFocused',
        ItemBlurred = 'ItemBlurred',
      }
      `),
    new HsTestFile('source/enumStuff.ts',
      `// hs:no-module
      import { CollectionEventType } from './events';
      function _main(){
        const things = [];
        for (const thing in CollectionEventType) {
          things.push(thing);
        }
        ht_return([
          ht_testResult(things.length, 3),
          ht_testResult(things[0], 'ItemBlurred'),
          ht_testResult(things[1], 'ItemFocused'),
          ht_testResult(things[2], 'ItemSelected'),
        ]);
      }
      `),
  ], undefined, true, undefined, true);
});

it('can get enum keys with Object.keys', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/events.ts',
      `// hs:no-module
      export enum CollectionEventType {
        ItemSelected = 'ItemSelected',
        ItemFocused = 'ItemFocused',
        ItemBlurred = 'ItemBlurred',
      }
      `),
    new HsTestFile('source/enumStuff.ts',
      `// hs:no-module
      import { CollectionEventType } from './events';
      function _main(){
        const keys = Object.keys(CollectionEventType);
        ht_return([
          ht_testResult(keys.length, 3),
          ht_testResult(keys[0], 'ItemBlurred'),
          ht_testResult(keys[1], 'ItemFocused'),
          ht_testResult(keys[2], 'ItemSelected'),
        ]);
      }
      `),
  ], undefined, true, undefined, true);
});
});