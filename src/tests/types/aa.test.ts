import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('aa', async () => {
  describe('create', async () => {
    it('will create an aa, using string key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const a = {
        'a': 'b'
      };
      const b = a['a'];
      ht_return([
        ht_testResult(b, 'b'),
      ]);
    }
  `),
      ]);
    });

    it('will create an aa, using string enum key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 'a',
      B = 'b'
    }
    function _main(){
      const c = {
      [MyEnum.A]: '1',
      [MyEnum.B]: '2'
       };
      const d = c[MyEnum.A];
      const e = c[MyEnum.B];
      ht_return([
        ht_testResult(d, '1'),
        ht_testResult(e, '2')
      ]);
    }
  `),
      ]);
    });

    it('will create an aa, using string enum const (computed keys - emits performance warning)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 'a',
      B = 'b',
    }
    function _main(){
      const va = MyEnum.A;
      const vb = MyEnum.B;
      const c = {
        [va]: '1',
        [vb]: '2'
      };
      const d = c['a'];
      const e = c['b'];
      ht_return([
        ht_testResult(d, '1'),
        ht_testResult(e, '2')
      ]);
    }
  `),
      ], /ComputedPropertyInObjectLiteral.*/);
    });

    it('will create an aa with computed keys and verify runtime behavior', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const row = { id: 'continue-watching-row', items: [] };
      const value = { [row.id]: row };
      ht_return([
        ht_testResult(value['continue-watching-row'].id, 'continue-watching-row'),
      ]);
    }
  `),
      ]);
    });

    it('will create an aa with mixed literal and computed keys preserving order', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const dynamicKey = 'middle';
      const obj = { first: 1, [dynamicKey]: 2, last: 3 };
      ht_return([
        ht_testResult(obj['first'], 1),
        ht_testResult(obj['middle'], 2),
        ht_testResult(obj['last'], 3),
      ]);
    }
  `),
      ]);
    });


    it('will create an aa, using number int key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const c = {
        1: 'a',
        2: 'b'
      };
      const d = c[1];
      const e = c[2];
      ht_return([
        ht_testResult(d, 'a'),
        ht_testResult(e, 'b')
      ]);
    }
  `),
      ]);
    });

    it('will create an aa, using number enum key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 1,
      B = 2,
    }
    function _main(){
      const c = {
      [MyEnum.A]: 'a',
      [MyEnum.B]: 'b'
      };
      const d = c[MyEnum.A];
      const e = c[MyEnum.B];
      ht_return([
        ht_testResult(d, 'a'),
        ht_testResult(e, 'b'),
      ]);
    }
  `),
      ]);

    });
    it('will create an aa, using number enum const (computed keys - emits performance warning)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 1,
      B = 2,
    }
    function _main(){
      const a = MyEnum.A;
      const b = MyEnum.B;
      const c = {
        [a]: 'a',
        [b]: 'b'
      };
      const d = c[a];
      const e = c[b];
      ht_return([
        ht_testResult(d, 'a'),
        ht_testResult(e, 'b'),
      ]);
    }
  `),
      ], /ComputedPropertyInObjectLiteral.*/);
    });
    //END create
  });

  describe('dereference', async () => {
    it('will dereference an aa, using multiple key types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const a = {'a': 'b'};
      ht_return([
        ht_testResult(a['a'], 'b'),
        ht_testResult(a["a"], 'b'),
        ht_testResult(a[\`a\`], 'b'),
        ht_testResult(a['a' + ''], 'b'),
        ht_testResult(a['a'.toString()], 'b')
      ]);
    }
  `),
      ]);
    });
    it('will dereference an aa, using string key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const a = {'a': 'b'};
      const b = a['a'];
      ht_return([
        ht_testResult(b, 'b'),
      ]);
    }
  `),
      ]);
    });


    it('will convert a non-string const or let value  to a string, when dereferencing an aa', async () => {

      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const a = 1;
      const b = 2;
      hs_native_log(\`hs_toString(a)\`);
      const c = {'1': 'a', '2': "b"};
      hs_native_log(\`c[hs_toString(a)]\`);
      const d = c[a];
      const e = c[b];
      ht_return([
        ht_testResult(d, 'a'),
        ht_testResult(e, 'b'),
      ]);
    }
  `),
      ]);
    });

    it('will convert a non-string const or let function param value  to a string, when dereferencing an aa', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      doTest(1, 2);
    }
    function doTest(a: number, b: number){
      const c = {'0': "a", '1': "b", '2': 'c'};
      const d = c[a];
      const e = c[b];
      ht_return([
        ht_testResult(d, 'b'),
        ht_testResult(e, 'c'),
      ]);
    }
  `),
      ]);
    });

    it('will dereference an aa, using string enum key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 'a',
      B = 'b',
    }
    function _main(){
      const c = {'a': '1', 'b': '2'};
      const d = c[MyEnum.A];
      const e = c[MyEnum.B];
      ht_return([
        ht_testResult(d, '1'),
        ht_testResult(e, '2'),
      ]);
    }
  `),
      ]);
    });


    it('will dereference an aa, using string enum const', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 'a',
      B = 'b',
    }
    function _main(){
      const a = MyEnum.A;
      const b = MyEnum.B;
      const c = {'a': '1', 'b': '2'};
      const d = c[a];
      const e = c[b];
      ht_return([
        ht_testResult(d, '1'),
        ht_testResult(e, '2'),
      ]);
    }
  `),
      ]);
    });

    it('will dereference an aa, using number enum const', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 1,
      B = 2,
    }
    function _main(){
      const a = MyEnum.A;
      const b = MyEnum.B;
      const c = {'1': 'a', '2': 'b'};
      const d = c[a];
      const e = c[b];
      ht_return([
        ht_testResult(d, 'a'),
        ht_testResult(e, 'b'),
      ]);
    }
  `),
      ]);
    });

    it('will dereference an aa, using number enum key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 1,
      B = 2,
    }
    function _main(){
          const c = {'1': 'a', '2': 'b'};
          const d = c[MyEnum.A];
          const e = c[MyEnum.B];
          ht_return([
            ht_testResult(d, 'a'),
            ht_testResult(e, 'b'),
          ]);
        }
  `),
      ]);
    });
    //END dereference
  });

  describe('update', async () => {
    it('will update an aa, using string key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const a = {'a': 'b'};
      a['a'] = 'c';
      const b = a['a'];
      ht_return([
        ht_testResult(b, 'c'),
      ]);
    }
  `),
      ]);
    });

    it('will update an aa, using string enum key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 'a',
      B = 'b'
    }
    function _main(){
      const c = {'a': '1', 'b': '2'};
      c[MyEnum.A] = '3';
      c[MyEnum.B] = '4';
      const d = c[MyEnum.A];
      const e = c[MyEnum.B];
      ht_return([
        ht_testResult(d, '3'),
        ht_testResult(e, '4')
      ]);
    }
  `),
      ]);
    });

    it('will update an aa, using number int key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const a = {1: 'a', 2: 'b'};
      a[1] = 'c';
      a[2] = 'd';
      const b = a[1];
      const c = a[2];
      ht_return([
        ht_testResult(b, 'c'),
        ht_testResult(c, 'd')
      ]);
    }
  `),
      ]);
    });

    it('will update an aa, using number enum key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    enum MyEnum {
      A = 1,
      B = 2,
    }
    function _main(){
          const c = {'1': 'a', '2': 'b'};
          c[MyEnum.A] = '3';
          c[MyEnum.B] = '4';
          const d = c[MyEnum.A];
          const e = c[MyEnum.B];
          ht_return([
            ht_testResult(d, '3'),
            ht_testResult(e, '4')
          ]);
        }
  `),
      ]);
    });

    describe('problems', async () => {
      it('does not use double quotes on keys that already have strings', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
      function _main() {
        const o: any = {'0': 'hello'};

        const o2 = {};
        Object.assign(o2, [o, { extra: 123 }, { third: 'three' }]);
        ht_return([
          // this breaks with double quotes
          // hs:disable-next-line HS-1163
          ht_testResult(typeof o['0'], 'string'),

          // this breaks with double quotes
          // hs:disable-next-line HS-1163
          ht_testResult(o['0'], 'hello'),

          ht_testResult(typeof o2['0'], 'object'),
          ht_testResult(o2['0'] === undefined, false),
        ]);
      };
      `
          ),
        ])
      );

    });
    //END aa
  });
});