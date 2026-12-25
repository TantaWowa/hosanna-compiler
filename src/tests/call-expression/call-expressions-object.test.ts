import { SourceMapConsumer } from 'source-map';
import { ProgramBuilder } from '../../ProgramBuilder';
import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs, transpileAndRunBrsWithoutVerifying } from '../../test-utils/test-utils';

describe('Object Method Call expressions', async () => {
  describe('keys', async () => {

    it('returns keys', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const a = [];
            console.info(a.length);
            const b = a.length;
            const keys = Object.keys(o);
              ht_return([
                ht_testResult(keys.length, 2),
                ht_testResult(keys[0], 'key'),
                ht_testResult(keys[1], 'key2'),
              ]);
            };
          `),
      ]);
    });

    it('returns keys of empty object', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const keys = Object.keys(o);
              ht_return([
                ht_testResult(keys.length, 0),
              ]);
            };
          `),
      ]);
    });

    it('transpiles Object.keys().includes() to doesExist for case-insensitive plain objects and case-sensitive records', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const part: { Name: string; count: number } = {
                Name: 'slot',
                count: 1
              };
              const partRecord: { [key: string]: unknown } = {
                Name: 'slot',
                count: 1
              };
              const key: string = 'name';
              const exactKey: string = 'Name';
              const missingKey: string = 'missing';
              const hasMixedCasePlainKey = Object.keys(part).includes(key);
              const hasExactPlainKey = Object.keys(part).includes(exactKey);
              const hasMissingPlainKey = Object.keys(part).includes(missingKey);
              const hasMixedCaseRecordKey = Object.keys(partRecord).includes(key);
              const hasExactRecordKey = Object.keys(partRecord).includes(exactKey);
              const hasMissingRecordKey = Object.keys(partRecord).includes(missingKey);
              ht_return([
                ht_testResult(hasMixedCasePlainKey, true),
                ht_testResult(hasExactPlainKey, true),
                ht_testResult(hasMissingPlainKey, false),
                ht_testResult(hasMixedCaseRecordKey, false),
                ht_testResult(hasExactRecordKey, true),
                ht_testResult(hasMissingRecordKey, false),
              ]);
            };
          `),
      ]);

      const mainBrs = suite?.files.find((file) => file.path === 'source/main.brs')?.getDebugContents() ?? '';
      expect(mainBrs).toContain('part.doesExist(key)');
      expect(mainBrs).toContain('part.doesExist(exactKey)');
      expect(mainBrs).toContain('part.doesExist(missingKey)');
      expect(mainBrs).toContain('partRecord.doesExist(key)');
      expect(mainBrs).toContain('partRecord.doesExist(exactKey)');
      expect(mainBrs).toContain('partRecord.doesExist(missingKey)');
      expect(mainBrs).not.toContain('hs_array_includes(hs_object_keys(part)');
      expect(mainBrs).not.toContain('hs_array_includes(hs_object_keys(partRecord)');
    });

    it('preserves Object.keys().includes() array semantics when the receiver is any', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const value:any = ['name'];
              const hasName = Object.keys(value).includes('name');
              ht_return([
                ht_testResult(hasName, false),
              ]);
            };
          `),
      ]);

      const mainBrs = suite?.files.find((file) => file.path === 'source/main.brs')?.getDebugContents() ?? '';
      expect(mainBrs).toContain('hs_primitive_includes(hs_object_keys(value), "name")');
      expect(mainBrs).not.toContain('value.doesExist("name")');
    });

    it('preserves Object.keys().includes() array semantics for non-string search values', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const record: { [key: string]: boolean } = {
                "1": true
              };
              const key:any = 1;
              const hasKey = Object.keys(record).includes(key);
              ht_return([
                ht_testResult(hasKey, false),
              ]);
            };
          `),
      ]);

      const mainBrs = suite?.files.find((file) => file.path === 'source/main.brs')?.getDebugContents() ?? '';
      expect(mainBrs).toContain('hs_array_includes(hs_object_keys(record), key)');
      expect(mainBrs).not.toContain('record.doesExist(key)');
    });

    it('preserves Object.keys().includes() array semantics when fromIndex is supplied', async () => {
      const suite = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const o:any = {
                key: 'value'
              };
              const hasKeyAfterFirstIndex = Object.keys(o).includes('key', 1);
              ht_return([
                ht_testResult(hasKeyAfterFirstIndex, false),
              ]);
            };
          `),
      ]);

      const mainBrs = suite?.files.find((file) => file.path === 'source/main.brs')?.getDebugContents() ?? '';
      expect(mainBrs).toContain('hs_array_includes(hs_object_keys(o), "key", 1)');
      expect(mainBrs).not.toContain('o.doesExist("key")');
    });

    //not supported yet
    it.skip('returns keys of empty object with prototype', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o = Object.create({ key: 'value' });
            const keys = Object.keys(o);
              ht_return([
                ht_testResult(keys.length, 0),
              ]);
            };
          `),
      ]);
    });
  });

  describe('values', async () => {

    it('returns values', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const values = Object.values(o);
              ht_return([
                ht_testResult(values.length, 2),
                ht_testResult(values[0], 'value'),
                ht_testResult(values[1], 'value2'),
              ]);
            };
          `),
      ])
    );

    it('returns values of empty object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const values = Object.values(o);
              ht_return([
                ht_testResult(values.length, 0),
              ]);
            };
          `),
      ])
    );
  });

  describe('entries', async () => {

    it('returns entries', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const entries = Object.entries(o);
              ht_return([
                ht_testResult(entries.length, 2),
                ht_testResult(entries[0][0], 'key'),
                ht_testResult(entries[0][1], 'value'),
                ht_testResult(entries[1][0], 'key2'),
                ht_testResult(entries[1][1], 'value2'),
              ]);
            };
          `),
      ])
    );

    it('returns entries of empty object', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const entries = Object.entries(o);
              ht_return([
                ht_testResult(entries.length, 0),
              ]);
            };
          `),
      ])
    );
  });

  describe('assign', async () => {
    describe('assign to aa', async () => {

      it('assigns properties', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            console.info('11', o);
            const o2:any = {};
            console.info('2', o2);
            Object.assign(o2, o);
            console.info('3', o2);
            console.info('4', o);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key, 'value'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key2, 'value2'),
              ]);
            };
          `),
        ])
      );


      it('assigns properties with multiple objects', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const o2: any = {
            key3: 'value3'
            };
            Object.assign(o2, o);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key, 'value'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key2, 'value2'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key3, 'value3'),
              ]);
            };
          `),
        ])
      );

      it('assigns properties with multiple objects and overwrites', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const o2:any = {
            key: 'value3'
            };
            Object.assign(o2, o);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key, 'value'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key2, 'value2'),
              ]);
            };
          `),
        ])
      );

      it('assigns properties with multiple objects and overwrites with null', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const o2:any = {
            key: null
            };
            Object.assign(o2, o);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key, 'value'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key2, 'value2'),
              ]);
            };
          `),
        ])
      );

      it('assigns properties with multiple objects and overwrites with undefined', async () =>

        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const o2:any = {
            key: undefined
            };
            Object.assign(o2, o);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key, 'value'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key2, 'value2'),
              ]);
            };
          `),
        ])
      );

      it('assigns properties with multiple objects and overwrites with false', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const o2:any = {
            key: false
            };
            Object.assign(o2, o);
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key, 'value'),
                // hs:disable-next-line HS-1163
                ht_testResult(o2.key2, 'value2'),
              ]);
            };
          `),
        ])
      );

      it('assigns array of sources to indexed keys', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
      function _main() {
        const o:any = {
          key: 'value',
          key2: 'value2'
        };
        const o2 = {};
        Object.assign(o2, [o, { extra: 123 }, { third: 'three' }]);
        console.info('>>>>>>>.');
        console.info('o2 keys', Object.keys(o2));
        console.info('o2', JSON.stringify(o2));
        console.info('>>>>>>>.');
        ht_return([
          ht_testResult(typeof o2['0'], 'object'),
          ht_testResult(o2['0'].key, 'value'),
          ht_testResult(o2['0'].key2, 'value2'),

          ht_testResult(typeof o2['1'], 'object'),
          ht_testResult(o2['1'].extra, 123),

          ht_testResult(typeof o2['2'], 'object'),
          ht_testResult(o2['2'].third, 'three'),
        ]);
      };
      `
          ),
        ])
      );


      //End assign to aa
    });

    //Cannot run off device
    describe.skip('assign to SGNode', async () => {

      it('assigns properties', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };
          console.info('hello I am a string literal');
          // @ts-expect-error - native call', o);
          const o2:any = createObject("roSGnode", "Node")
          const a = 'hello';
          const b = 'world';
          const c = '"' + a + '--' + b + '"';
          console.info(c);
          console.info('2', ' ',  o2);
          Object.assign(o2, o);
          console.info('3', ' ', o2);
          console.info('4', ' ', o);
          ht_return([
            ht_testResult(true, true),
            ht_testResult(o2.key, 'value'),
            ht_testResult(o2.key2, 'value2'),
          ]);
        };
        `
          ),
        ])
      );

      it('assigns properties with multiple objects', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };
          // @ts-expect-error - native call
          const o2:any = CreateObject('roSGNode', 'Node');
          o2.key3 = 'value3';
          Object.assign(o2, o);
          ht_return([
            ht_testResult(o2.key, 'value'),
            ht_testResult(o2.key2, 'value2'),
            ht_testResult(o2.key3, 'value3'),
          ]);
        };
        `
          ),
        ])
      );

      it('assigns properties with multiple objects and overwrites', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };
          // @ts-expect-error - native call
          const o2:any = CreateObject('roSGNode', 'Node');
          o2.key = 'value3';
          Object.assign(o2, o);
          ht_return([
            ht_testResult(o2.key, 'value'),
            ht_testResult(o2.key2, 'value2'),
          ]);
        };
        `
          ),
        ])
      );

      it('assigns properties with multiple objects and overwrites with null', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };
          // @ts-expect-error - native call
          const o2:any = CreateObject('roSGNode', 'Node');
          o2.key = invalid;  ' BrightScript does not have null, but invalid is closest
          Object.assign(o2, o);
          ht_return([
            ht_testResult(o2.key, 'value'),
            ht_testResult(o2.key2, 'value2'),
          ]);
        };
        `
          ),
        ])
      );

      it('assigns properties with multiple objects and overwrites with undefined', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };
          // @ts-expect-error - native call
          const o2:any = CreateObject('roSGNode', 'Node');
          o2.key = invalid;  ' Again, use invalid for undefined
          Object.assign(o2, o);
          ht_return([
            ht_testResult(o2.key, 'value'),
            ht_testResult(o2.key2, 'value2'),
          ]);
        };
        `
          ),
        ])
      );

      it('assigns properties with multiple objects and overwrites with false', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };
          // @ts-expect-error - native call
          const o2:any = CreateObject('roSGNode', 'Node');
          o2.key = false;
          Object.assign(o2, o);
          ht_return([
            ht_testResult(o2.key, 'value'),
            ht_testResult(o2.key2, 'value2'),
          ]);
        };
        `
          ),
        ])
      );

      it('assigns array of sources to indexed keys', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o:any = {
            key: 'value',
            key2: 'value2'
          };

          // @ts-expect-error - native call
          const o2:any = CreateObject('roSGNode', 'Node');
          Object.assign(o2, [o, { extra: 123 }, { third: 'three' }]);
          console.info('>>>>>>>.');
          console.info('o2 keys', Object.keys(o2));
          console.info('o2', JSON.stringify(o2));
          console.info('>>>>>>>.');
          ht_return([
            ht_testResult(typeof o2['0'], 'object'),
            ht_testResult(o2['0'].key, 'value'),
            ht_testResult(o2['0'].key2, 'value2'),

            ht_testResult(typeof o2['1'], 'object'),
            ht_testResult(o2['1'].extra, 123),

            ht_testResult(typeof o2['2'], 'object'),
            ht_testResult(o2['2'].third, 'three'),
          ]);
        };
        `
          ),
        ])
      );

    });
    //End assign to SGNode
  });

  describe('Object.is', () => {
    it('compares primitive values and references even when object equality is structural', async () => {
      const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const a: any = { key: "value" };
  const alias: any = a;
  const b = { key: "value" };
  const x: number[] = [];
  const y: number[] = [];
  const p = {};
  const q = {};
  ht_return([
    ht_testResult(Object.is(a, alias), true),
    ht_testResult(Object.is(a, b), false),
    ht_testResult(Object.is(x, x), true),
    ht_testResult(Object.is(x, y), false),
    ht_testResult(Object.is(p, p), true),
    ht_testResult(Object.is(p, q), false),
    ht_testResult([x.length, y.length, Object.keys(p).length, Object.keys(q).length], [0, 0, 0, 0]),
    ht_testResult(Object.is("1", 1), false),
    ht_testResult(Object.is("A", "a"), false),
    ht_testResult(Object.is(0, false), false),
    ht_testResult(Object.is(true, true), true),
    ht_testResult(Object.is(undefined, undefined), true)
  ]);
}`)]);
      const code = suite.files.find(file => file.path === 'source/main.brs').contents;
      expect(code).toContain('hs_strict_equal(a, alias)');
      expect(code).not.toContain('Object.is(');
    });

    it('maps an unused call and both arguments alongside an independent warning', async () => {
      const file = new HsTestFile('source/main.ts', `export function first() {
  const value = Infinity;
}
export function second(n: number) {
  Object.is(1, 2);
  return Object.is(n, 3);
}`);
      const builder = new ProgramBuilder();
      try {
        await builder.runTestFiles([file]);
        expect(builder.program.getDiagnostics().map(d => d.code)).toEqual(['HS-1038']);
        const lines = file.hsFile.transpiledCode.split('\n');
        await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
          for (const [fragment, token, line, column] of [
            ['hs_strict_equal(1, 2)', 'hs_strict_equal', 5, 2],
            ['hs_strict_equal(1, 2)', '1', 5, 12],
            ['hs_strict_equal(1, 2)', '2', 5, 15],
            ['return hs_strict_equal(n, 3)', 'return', 6, 2],
            ['return hs_strict_equal(n, 3)', 'hs_strict_equal', 6, 9],
          ] as const) {
            const row = lines.findIndex(text => text.includes(fragment));
            expect(row).toBeGreaterThan(-1);
            expect(map.originalPositionFor({ line: row + 1, column: lines[row].indexOf(token) }))
              .toMatchObject({ line, column });
          }
        });
      } finally {
        builder.program?.cleanup();
      }
    });

    it('evaluates both arguments once in order, including an unused result', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const order: number[] = [];
  const tap = (n: number) => { order.push(n); return n; };
  const constant = (n: number) => { order.push(n); return 7; };
  const result = Object.is(tap(1), tap(2));
  Object.is(constant(3), constant(4));
  const equal = Object.is(constant(5), constant(6));
  ht_return([
    ht_testResult(result, false),
    ht_testResult(equal, true),
    ht_testResult(order, [1, 2, 3, 4, 5, 6])
  ]);
}`)]);
    });

    it('distinguishes known signed zeros, null and undefined before erasure', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const neg = -0;
  const pos = +0;
  const absent = null;
  ht_return([
    ht_testResult(Object.is(0, -0), false),
    ht_testResult(Object.is(neg, pos), false),
    ht_testResult(Object.is(neg, -0), true),
    ht_testResult(Object.is(neg, neg), true),
    ht_testResult(Object.is(neg, 1), false),
    ht_testResult(Object.is(absent, undefined), false),
    ht_testResult(Object.is(undefined, null), false),
    ht_testResult(Object.is(absent, null), true)
  ]);
}`)]);
    });

    it('uses the JavaScript numeric values before rounding and keeps void effects', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const taken: number[] = [];
  const tap = (n: number) => { taken.push(n); return -0; };
  const high = Infinity;
  const one = +true;
  ht_return([
    Object.is(one, 1),
    Object.is(+false, 0),
    Object.is(+false, -0),
    Object.is(...[0, -0] as const),
    (Object.is as typeof Object.is)(3, 3),
    globalThis.Object.is(3, 3),
    Object.is(Number.POSITIVE_INFINITY, 2147483647),
    Object.is(1.00000001, 1),
    Object.is(high, 2147483647),
    Object.is(tap(1), 0),
    Object.is(void tap(2), undefined),
    Object.is(null, void tap(3)),
    taken
  ]);
}`)], [true, true, false, false, true, true, false, false, false, false, true, false, [1, 2, 3]]);
    });

    it('leaves a local or parameter named Object in control of its own method', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function apply(Object: {is: (a: number, b: number) => number}) {
  return Object.is(3, 4);
}
function _main() {
  const Object = { is: (a: number, b: number) => a + b };
  const local = Object.is;
  ht_return([
    ht_testResult(local(3, 4), 7),
    ht_testResult(Object.is(1, 2), 3),
    ht_testResult(apply({is: (a: number, b: number) => a * b}), 12)
  ]);
}`)]);
    });

    it('forwards a local Object through nested closures', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const Object = { is: (a: number, b: number) => a + b };
  const makeAdder = () => () => Object.is(3, 4);
  const add = makeAdder();
  ht_return([add()]);
}`)], [7]);
    });

    it('captures a parameter named Object for a method call', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function apply(Object: { is: (a: number, b: number) => number }) {
  const multiply = () => Object.is(3, 4);
  return multiply();
}
function _main() {
  ht_return([apply({ is: (a: number, b: number) => a * b })]);
}`)], [12]);
    });

    it('keeps global Object.is as an identity comparison inside a closure', async () => {
      const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const value = {};
  const same = (other: object) => Object.is(value, other);
  ht_return([same(value), same({})]);
}`)], [true, false]);
      const code = suite.files.find(file => file.path === 'source/main.brs').contents;
      expect(code).toContain('hs_strict_equal(');
      expect(code).not.toContain('vars["Object"]');
    });
  });

  describe('unsupported', async () => {
    it('throws diagnostic for setPrototypeOf', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const o2:any = {};
            Object.setPrototypeOf(o2, o);
              ht_return([
                ht_testResult(o2.key, 'value'),
                ht_testResult(o2.key2, 'value2'),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "setPrototypeOf"*/);
    });

    it('throws diagnostic for getOwnPropertyDescriptors', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const result = Object.getOwnPropertyDescriptors(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "getOwnPropertyDescriptors"*/);
    });

    it('throws diagnostic for getOwnPropertyDescriptor', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const result = Object.getOwnPropertyDescriptor(o, 'key');
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "getOwnPropertyDescriptor"*/);
    });

    it('throws diagnostic for getOwnPropertySymbols', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {
            key: 'value',
            key2: 'value2'
            };
            const result = Object.getOwnPropertySymbols(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "getOwnPropertySymbols"*/);
    });

    it('throws diagnostic for preventExtensions', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const result = Object.preventExtensions(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "preventExtensions"*/);
    });

    it('throws diagnostic for isExtensible', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const result = Object.isExtensible(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "isExtensible"*/);
    });

    it('throws diagnostic for seal', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const result = Object.seal(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "seal"*/);
    });

    it('throws diagnostic for isSealed', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const result = Object.isSealed(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "isSealed"*/);
    });

    it('throws diagnostic for freeze', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const result = Object.freeze(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "freeze"*/);
    });

    it('throws diagnostic for isFrozen', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
            const o:any = {};
            const result = Object.isFrozen(o);
              ht_return([
                ht_testResult(result, true),
              ]);
            };
          `),
      ], /ObjectStaticFunctionNotSupported.*function "isFrozen"*/);
    });

    //END unsupported
  });

  describe('instance methods', async () => {

    it('transpiles hasOwnProperty to doesExist', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const o:any = {
                key: 'value',
                key2: 'value2'
              };
              // hs:disable-next-line HS-1163
              const result = o.hasOwnProperty('key');
              // hs:disable-next-line HS-1163
              console.info('hasOwnProperty', o.hasOwnProperty('key'));
              // hs:disable-next-line HS-1163
              const b = o.hasOwnProperty('key2');
              ht_return([
                ht_testResult(result, true),
                ht_testResult(b, true),
              ]);
            };
          `)
      ]);
    });

    describe('toString', async () => {

      it('toString on number without radix', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const num = 255;
          const result = num.toString();
          console.info('toString number:', result);
          ht_return([
            ht_testResult(result, '255'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on number with radix 16 (hex)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const num = 255;
          const result = num.toString(16);
          console.info('toString hex:', result);
          ht_return([
            ht_testResult(result.toLowerCase(), 'ff'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on number with radix 2 (binary)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const num = 10;
          const result = num.toString(2);
          console.info('toString binary:', result);
          ht_return([
            ht_testResult(result, '1010'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on number with radix 8 (octal)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const num = 10;
          const result = num.toString(8);
          console.info('toString octal:', result);
          ht_return([
            ht_testResult(result, '12'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on boolean', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const boolVal = true;
          const result = boolVal.toString();
          console.info('toString boolean:', result);
          ht_return([
            ht_testResult(result.toLowerCase(), 'true'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on string (no change)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const strVal = 'hello';
          const result = strVal.toString();
          console.info('toString string:', result);
          ht_return([
            ht_testResult(result, 'hello'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on array', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const arr = [1, 2, 3];
          const result: string = arr.toString();
          console.info('toString array:', result);
          ht_return([
            ht_testResult(result, '1,2,3'),  // JavaScript returns comma-separated, no brackets
          ]);
        };
        `
          )
        ]);
      });

      it('toString on object', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj = { a: 1, b: 2 };
          const result: string = obj.toString();
          console.info('toString object:', result);
          ht_return([
            ht_testResult(result, '[object Object]'),  // JavaScript returns "[object Object]"
          ]);
        };
        `
          )
        ]);
      });

      it('toString on null (invalid)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const n:any = null;
          // hs:disable-next-line HS-1163
          const result = n.toString();
          console.info('toString null:', result);
          ht_return([
            ht_testResult(result, 'null'),
          ]);
        };
        `
          )
        ]);
      });

      it('toString on undefined (invalid)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          let u:any = undefined;
          // hs:disable-next-line HS-1163
          const result = u.toString();
          console.info('toString undefined:', result);
          ht_return([
            ht_testResult(result, 'null'),
          ]);
        };
        `
          )
        ]);
      });

      // Original object test from your code
      it('toString on object (original test)', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const o = {
            key: 'value',
            key2: 'value2'
          };
          const result = o.toString();
          console.info(result);
          ht_return([
            ht_testResult(result.includes('{'), true),
          ]);
        };
        `
          )
        ]);
      });

      // Circular reference tests
      it('toString handles simple circular reference', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj: any = { a: 1, b: 2 };
          // hs:disable-next-line HS-1163
          obj.self = obj;
          // hs:disable-next-line HS-1163
          const result: string = obj.toString();
          console.info('toString circular:', result);
          ht_return([
            ht_testResult(result.includes('[Circular'), true),
            ht_testResult(result.includes('self'), true),
          ]);
        };
        `
          )
        ]);
      });

      it('toString handles nested circular reference', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj: any = { a: 1 };
          // hs:disable-next-line HS-1163
          obj.nested = { b: 2 };
          // hs:disable-next-line HS-1163
          obj.nested.parent = obj;
          // hs:disable-next-line HS-1163
          const result: string = obj.toString();
          console.info('toString nested circular:', result);
          ht_return([
            ht_testResult(result.includes('[Circular'), true),
            ht_testResult(result.includes('nested'), true),
            ht_testResult(result.includes('parent'), true),
          ]);
        };
        `
          )
        ]);
      });

      it('toString handles array circular reference', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const arr: any[] = [1, 2, 3];
          arr[0] = arr;
          const result: string = arr.toString();
          console.info('toString array circular:', result);
          ht_return([
            ht_testResult(result.includes('[Circular'), true),
            ht_testResult(result.includes('[0]'), true),
          ]);
        };
        `
          )
        ]);
      });

      it('toString handles deep nesting without overflow', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          let obj: any = { value: 'deep' };
          for (let i = 0; i < 30; i++) {
            obj = { nested: obj };
          }
          // hs:disable-next-line HS-1163
          const result: string = obj.toString();
          console.info('toString deep nesting:', result.substring(0, 100));
          ht_return([
            ht_testResult(result.includes('deep'), true),
            ht_testResult(result.includes('[MaxDepth]'), false),
          ]);
        };
        `
          )
        ]);
      });

      it('toString handles very deep nesting with depth limit', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          let obj: any = { value: 'deep' };
          for (let i = 0; i < 60; i++) {
            obj = { nested: obj };
          }
          // hs:disable-next-line HS-1163
          const result: string = obj.toString();
          console.info('toString very deep:', result.substring(0, 200));
          ht_return([
            ht_testResult(result.includes('[MaxDepth]'), true),
          ]);
        };
        `
          )
        ]);
      });

      it('toString matches JavaScript behavior for simple objects', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj = { a: 1, b: 'test', c: true };
          const result: string = obj.toString();
          console.info('toString simple object:', result);
          ht_return([
            ht_testResult(result, '[object Object]'),  // JavaScript returns "[object Object]"
          ]);
        };
        `
          )
        ]);
      });

      it('toString matches JavaScript behavior for arrays', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const arr = [1, 'two', true, null];
          const result: string = arr.toString();
          console.info('toString array:', result);
          ht_return([
            ht_testResult(result, '1,two,true,null'),  // JavaScript returns comma-separated
          ]);
        };
        `
          )
        ]);
      });

      it('toString handles mixed circular references', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj: any = { name: 'test' };
          const arr: any[] = [obj];
          // hs:disable-next-line HS-1163
          obj.items = arr;
          // hs:disable-next-line HS-1163
          const result: string = obj.toString();
          console.info('toString mixed circular:', result);
          ht_return([
            ht_testResult(result.includes('[Circular'), true),
            ht_testResult(result.includes('items'), true),
          ]);
        };
        `
          )
        ]);
      });

      it('toString handles multiple circular references in same object', async () => {
        await transpileAndRunBrsWithoutVerifying([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          const obj: any = { a: 1 };
          // hs:disable-next-line HS-1163
          obj.self1 = obj;
          // hs:disable-next-line HS-1163
          obj.self2 = obj;
          // hs:disable-next-line HS-1163
          const result: string = obj.toString();
          console.info('toString multiple circular:', result);
          ht_return([
            ht_testResult(result.includes('[Circular'), true),
            ht_testResult(result.includes('self1'), true),
            ht_testResult(result.includes('self2'), true),
          ]);
        };
        `
          )
        ]);
      });

      //END toString
    });


    it('valueOf', async () => {
      await transpileAndRunBrsWithoutVerifying([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const o:any = {
                key: 'value',
                key2: 'value2'
              };
              // hs:disable-next-line HS-1163
              const result = o.valueOf();
              console.info(result);
            };
          `)
      ]);
    });

    it('isPrototypeOf', async () => {
      await transpileAndRunBrs([
        // File with class definitions (no hs:no-module)
        new HsTestFile('source/classes.ts',
          `
            export class Base {
              key: string = 'value';
              key2: string = 'value2';
            }

            export class Derived extends Base {
              key3: string = 'value3';
            }
          `
        ),
        // Main file with hs:no-module
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { Base, Derived } from './classes';

            function _main() {
              // @ts-expect-error
              hs_core_init();

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              console.info(this.__hs_class_registry);

              const baseInstance = new Base();
              const derivedInstance = new Derived();
              const result = baseInstance.isPrototypeOf(derivedInstance);
              ht_return([
                ht_testResult(result, true),
              ]);
            }
          `
        )
      ], undefined, false, undefined, true);
    });
  });


});
