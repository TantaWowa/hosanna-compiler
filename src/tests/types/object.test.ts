import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('object', async () => {
  describe('declaration', async () => {
    it('can declare simple object', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
              ]);
            }
          `),
      ]);
    });

    it('can declare object with nested object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: {
                  e: 'nested',
                  f: 2,
                },
              };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
                ht_testResult(obj.d.e, 'nested'),
                ht_testResult(obj.d.f, 2),
              ]);
            }
          `),
      ])
    );

    it('can declare object with nested array', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: [1, 2, 3],
                moreNesting: {
                  a: 1,
                  moreArray : ['a', 'b', 'c'],
                  objectArray: [{a: 1}, {b: 2}, {c: 3}],
                }
              };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
                ht_testResult(obj.d[0], 1),
                ht_testResult(obj.d[1], 2),
                ht_testResult(obj.d[2], 3),
              ]);
            }
          `),
      ])
    );

    it('can declare object with nested array and object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: [1, 2, 3],
                e: {
                  f: 'nested',
                  g: 2,
                },
              };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
                ht_testResult(obj.d[0], 1),
                ht_testResult(obj.d[1], 2),
                ht_testResult(obj.d[2], 3),
                ht_testResult(obj.e.f, 'nested'),
                ht_testResult(obj.e.g, 2),
              ]);
            }
          `),
      ])
    );

    it('can declare object, using enum as key', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            enum MyEnum {
              A,
              B,
              C,
            }
            function _main() {
              const obj = {
                [MyEnum.A]: 1,
                [MyEnum.B]: 'Hello World',
                [MyEnum.C]: true,
              };
              ht_return([
                ht_testResult(obj[MyEnum.A], 1),
                ht_testResult(obj[MyEnum.B], 'Hello World'),
                ht_testResult(obj[MyEnum.C], true),
              ]);
            }
          `),
      ])
    );

    it('can declare object, using enum as key and value', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            enum MyEnum {
              A = 'a',
              B = 'b',
              C = 'c',
            }
            function _main() {
              const obj = {
                [MyEnum.A]: MyEnum.A,
                [MyEnum.B]: MyEnum.B,
                [MyEnum.C]: MyEnum.C,
              };
              ht_return([
                ht_testResult(obj[MyEnum.A], MyEnum.A),
                ht_testResult(obj[MyEnum.B], MyEnum.B),
                ht_testResult(obj[MyEnum.C], MyEnum.C),
              ]);
            }
              `),
      ])
    );

    it('can declare object, with keys with special characters in them', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                'a-b': 1,
                $test: true,
                'c-d': 'Hello World',
                'e-f': true,
              };
              ht_return([
                ht_testResult(obj['a-b'], 1),
                ht_testResult(obj['c-d'], 'Hello World'),
                ht_testResult(obj['$test'], true),
                ht_testResult(obj['e-f'], true),
              ]);
            }
          `),
      ])
    );

    it('can declare object, with keys with $ characters in it', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                $test: true,
              };
              ht_return([
                ht_testResult(obj['$test'], true),
              ]);
            }
          `),
      ])
    );

    //end declaration
  });

  describe('access', async () => {
    it('can access simple object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
              };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
              ]);
            }
          `),
      ])
    );

    it('can access object with nested object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: {
                  e: 'nested',
                  f: 2,
                },
              };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
                ht_testResult(obj.d.e, 'nested'),
                ht_testResult(obj.d.f, 2),
              ]);
            }
          `),
      ])
    );

    it('can access object with nested array', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: [1, 2, 3],
              };
              ht_return([
                ht_testResult(obj.a, 1),
                ht_testResult(obj.b, 'Hello World'),
                ht_testResult(obj.c, true),
                ht_testResult(obj.d[0], 1),
                ht_testResult(obj.d[1], 2),
                ht_testResult(obj.d[2], 3),
              ]);
            }
          `),
      ])
    );

    it('can access object using a variable as key', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const key = 'a';
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
              };
              ht_return([
                ht_testResult(obj[key], 1),
              ]);
            }
          `),
      ])
    );

    it('can access object using a string dereferenced from other object as key', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const obj = {
                a: 1,
                b: 'Hello World',
                c: true,
              };
              ht_return([
                ht_testResult(obj['a'], 1),
              ]);
            }
          `),
      ])
    );

    it('can access object using string enum as key', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          enum MyEnum {
            A = 'a',
            B = 'b',
            C = 'c',
          }
          function _main() {
            const obj = {
              [MyEnum.A]: 1,
              [MyEnum.B]: 'Hello World',
              [MyEnum.C]: true,
            };
            ht_return([
              ht_testResult(obj[MyEnum.A], 1),
              ht_testResult(obj[MyEnum.B], 'Hello World'),
              ht_testResult(obj[MyEnum.C], true),
            ]);
          }
        `),
      ])
    );

    it('can access object using string enum imported from other file', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { MyEnum } from './MyEnum';
          function _main() {
            const obj = {
              [MyEnum.A]: 1,
              [MyEnum.B]: 'Hello World',
              [MyEnum.C]: true,
            };
            ht_return([
              ht_testResult(obj[MyEnum.A], 1),
              ht_testResult(obj[MyEnum.B], 'Hello World'),
              ht_testResult(obj[MyEnum.C], true),
            ]);
          }
        `),
        new HsTestFile('source/MyEnum.ts',
          `// hs:no-module
          export enum MyEnum {
            A = 'a',
            B = 'b',
            C = 'c',
          }
        `),
      ])
    );
    //END access
  });

  describe('assignment', async () => {
    it('can assign simple object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let obj = {
                a: 1,
                b: 'Hello World',
                c: true,
              };
              obj.a = 2;
              obj.b = 'New World';
              obj.c = false;
              ht_return([
                ht_testResult(obj.a, 2),
                ht_testResult(obj.b, 'New World'),
                ht_testResult(obj.c, false),
              ]);
            }
          `),
      ])
    );

    it('can assign object using a string literal, derefed from other object as key', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let obj = {
                a: 1,
                b: 'Hello World',
                c: true,
              };
              let key = 'a';
              obj[key] = 2;
              ht_return([
                ht_testResult(obj.a, 2),
              ]);
            }
          `),
      ])

    );

    it('can assign object with nested object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: {
                  e: 'nested',
                  f: 2,
                },
              };
              obj.d.e = 'new nested';
              obj.d.f = 3;
              ht_return([
                ht_testResult(obj.d.e, 'new nested'),
                ht_testResult(obj.d.f, 3),
              ]);
            }
          `),
      ])
    );

    it('can assign object with nested array', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let obj = {
                a: 1,
                b: 'Hello World',
                c: true,
                d: [1, 2, 3],
              };
              obj.d[0] = 4;
              obj.d[1] = 5;
              obj.d[2] = 6;
              ht_return([
                ht_testResult(obj.d[0], 4),
                ht_testResult(obj.d[1], 5),
                ht_testResult(obj.d[2], 6),
              ]);
            }
          `),
      ])
    );

    describe('computed keys', async () => {
      it('supports computed property with runtime key (emits performance warning)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
      function _main() {
        const continueWatchingRow = { id: 'continue-watching-row', items: [{ contentId: 'item1' }] };
        const value = { [continueWatchingRow.id]: continueWatchingRow };
        ht_return([
          ht_testResult(value['continue-watching-row'].id, 'continue-watching-row'),
        ]);
      }
      `
          ),
        ]);
      });
    });
    //END assignment
  });
  //END object
});


// const errorField = {
//   [IDebugErrorFieldOwner.Hosanna]: 'styleKey',
//   [IDebugErrorFieldOwner.SG]: '',
// };