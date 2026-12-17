import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Iteration tests: FOR-OF scenarios', async () => {
  describe('FOR-OF.. MAP', async () => {

    it(`for-of on map items with key, value array pattern declarator RETURNED FROM FUNCTION`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let map = getMap();

          let res = [];
          for (const [key, value] of map) {
            console.info(\` got \${ key } \${value}\` );
            res.push(key);
            res.push(value);
          }
          ht_return([
            ht_testResult(true, true),
            ht_testResult(res, ["a", "1", "b", "2", "c", "3"])
          ]);
        }

        function getMap(){
          const map = new Map();
          map.set("a", "1");
          map.set("b", "2");
          map.set("c", "3");
          return map;
        }
        `)
      ])
    });
    it(`iteration over map - scenario from hosanna source`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const map: Map<string, { source: string, value: any }> = new Map();
            let res = [];
            map.set("a", { source: "sa", value: "va" });
            map.set("b", { source: "sb", value: "vb" });
            map.set("c", { source: "sc", value: "vc" });

            for (const [key, data] of map) {
              console.info(key, data);
              res.push(key);
              res.push(data);
            }
            ht_return([
              ht_testResult(true, true),
              ht_testResult(res, ["a", { source: "sa", value: "va" }, "b", { source: "sb", value: "vb" }, "c", { source: "sc", value: "vc" }]),
            ]);
          }
          `)
      ])
    });

    it(`for-of on map items with key array pattern declarator RETURNED FROM FUNCTION`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let map = getMap();

          let res = [];
          for (const [key] of map) {
            console.info(key);
            res.push(key);
          }
          ht_return([
            ht_testResult(true, true),
            ht_testResult(res, ["a", "b", "c"])
          ]);
        }

        function getMap(){
          const map = new Map();
          map.set("a", "1");
          map.set("b", "2");
          map.set("c", "3");
          return map;
        }
        `)
      ])
    });
    it(`sanity: for-of on map items with indexing field RETURNED FROM FUNCTION`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let map = getMap();

          let res = [];
          for (const item of map) {
            console.info(item);
            res.push(item);
          }
          ht_return([
            ht_testResult(true, true)
            // ht_testResult(res, [1, 2, 3])
          ]);
        }

        function getMap(){
          const map = new Map();
          map.set("a", "1");
          map.set("b", "2");
          map.set("c", "3");
          return map;
        }
        `)
      ])
    });

    it(`for-of on map items with key, value array pattern declarator `, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let map = new Map();
          map.set("a", "1");
          map.set("b", "2");
          map.set("c", "3");

          let res = [];
          for (const [key, value] of map) {
            console.info(\` got \${ key } \${value}\` );
            res.push(key);
            res.push(value);
          }
          ht_return([
            ht_testResult(true, true),
            ht_testResult(res, ["a", "1", "b", "2", "c", "3"])
          ]);
        }

        `)
      ])
    });

    it(`for-of on map items with key array pattern declarator`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let map = new Map();
          map.set("a", "1");
          map.set("b", "2");
          map.set("c", "3");

          let res = [];
          for (const [key] of map) {
            console.info(key);
            res.push(key);
          }
          ht_return([
            ht_testResult(true, true),
            ht_testResult(res, ["a", "b", "c"])
          ]);
        }

        `)
      ])
    });

    it(`for-of on map items with indexing field`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let map = new Map();
          map.set("a", "1");
          map.set("b", "2");
          map.set("c", "3");

          let res = [];
          for (const item of map) {
            console.info(item);
            res.push(item);
          }
          ht_return([
            ht_testResult(true, true)
            // ht_testResult(res, [1, 2, 3])
          ]);
        }

        `)
      ])
    });

  });

  describe('FOR OF SET', async () => {
    it(`for-of on set with values call`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let set = getSet();
          let res = [];
          for (const item of set.values()) {
            console.info(item);
            res.push(item);
            }
            let set2 = new Set([1, 2, 3]);
          for (const item of set2.values()) {
            console.info(item);
            res.push(item);
          }
            console.info('res', res);
          ht_return([
            ht_testResult(res, [1, 2, 3, 1, 2, 3])
          ]);
        }

        function getSet() {
          return new Set([1, 2, 3]);
        }

        `)
      ])
    });

    it(`for-of on set returned from function`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let set = getSet();
          let res = [];
          for (const item of set) {
            console.info(item);
            res.push(item);
          }
            console.info('res', res);
          ht_return([
            ht_testResult(res, [1, 2, 3])
          ]);
        }

        function getSet() {
          return new Set([1, 2, 3]);
        }

        `)
      ])
    });

    it(`for-of on set`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
        console.info("ALIVE");
          let set = new Set([1, 2, 3])
          let res = [];
          for (const item of set) {
            console.info(item);
            res.push(item);
          }
            console.info('res', res);
          ht_return([
            ht_testResult(res, [1, 2, 3])
          ]);
        }

        `)
      ])
    });
  });

  describe('FOR OF ARRAY', async () => {

    it(`for-of on array returning function as right`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let res = [];
          for (const item of getArray()) {
            console.info(item);
            res.push(item);
          }
          ht_return([
            ht_testResult(res, [1, 2, 3])
          ]);
        }

        function getArray() {
          return [1, 2, 3];
        }
        `)
      ])
    });

    it(`for-of on array returning function`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let res = [];
          let arr = getArray();
          for (const item of arr) {
            console.info(item);
            res.push(item);
          }
          ht_return([
            ht_testResult(res, [1, 2, 3])
          ]);
        }

        function getArray() {
          return [1, 2, 3];
        }
        `)
      ])
    });

    it(`for-of on regular array literal`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          let res = [];
          for (const item of [1, 2, 3]) {
            console.info(item);
            res.push(item);
          }
          ht_return([
            ht_testResult(res, [1, 2, 3])
          ]);
        }
        `)
      ])
    });

    it(`for-of on regular array var`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const arr = [1, 2, 3];
          let res = [];
          for (const item of arr) {
            console.info(item);
            res.push(item);
          }
          ht_return([
            ht_testResult(res, [1, 2, 3])
          ]);
        }
        `)
      ])
    });

    it('one-line for-of loop without braces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const arr = [10, 20, 30];
            const result: number[] = [];
            for (const item of arr) result.push(item);
            ht_return([
              ht_testResult(result, [10, 20, 30])
            ]);
          }
        `)
      ]);
    });
    it(`for-of on array with index and value array.entries() call`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const [index, value] of [1, 2, 3].entries()) {
              console.info(index, value);
              res.push(index);
              res.push(value);
            }
            ht_return([
              ht_testResult(res, [0, 1, 1, 2, 2, 3])
            ]);
          }
        `)
      ])
    });

    it(`sanity: for-of on array with index and value array.entries() call with no value arg`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const [index] of [1, 2, 3].entries()) {
              console.info(index);
              res.push(index);
            }
            ht_return([
              ht_testResult(res, [0, 1, 2])
            ]);
          }
        `)
      ])
    });

    it(`for-of on array with index and value array.entries() call with no index arg`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const [, value] of [1, 2, 3].entries()) {
              console.info(value);
              res.push(value);
            }
            ht_return([
              ht_testResult(res, [1, 2, 3])
            ]);
          }
        `)
      ])
    });
    it(`for-of on array with index and value array.entries() call with no args`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const [] of [1, 2, 3].entries()) {
              console.info("empty");
            }
            ht_return([
              ht_testResult(true, true)
            ]);
          }
        `)
      ])
    });

    it(`for-of on array with index and value array.entries() call with  additional args`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            // @ts-expect-error
            for (const [index, value, extra] of [1, 2, 3].entries()) {
              console.info(index, value, extra);
              res.push(index);
              res.push(value);
              res.push(extra);
            }
            ht_return([
              ht_testResult(res, [0, 1, undefined, 1, 2, undefined, 2, 3, undefined])
            ]);
          }
        `)
      ])
    });
  });

  describe('FOR OF Object entries', async () => {

    it(`for-of on object entries with key, value array pattern declarator`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const [key, value] of Object.entries({a: 1, b: 2, c: 3})) {
              console.info(key, value);
              res.push(key);
              res.push(value);
            }
            ht_return([
              ht_testResult(res, ["a", 1, "b", 2, "c", 3])
            ]);
          }
        `)
      ])
    });
    //END FOR OF Object entries
  });

  describe('FOR OF destructuring of Objects', async () => {

    it(`for-of on object with key, value aa pattern declarator`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const {key, value} of [{key: "a", value: 1}, {key: "b", value: 2}, {key: "c", value: 3}]) {
              console.info(key, value);
              res.push(key);
              res.push(value);
            }
            ht_return([
              ht_testResult(res, ["a", 1, "b", 2, "c", 3])
            ]);
          }
        `)
      ])
    });
    it(`for-of on object with key, value aa pattern declarator - aliased`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let res = [];
            for (const {key: key2, value: value2} of [{key: "a", value: 1}, {key: "b", value: 2}, {key: "c", value: 3}]) {
              console.info(key2, value2);
              res.push(key2);
              res.push(value2);
            }
            ht_return([
              ht_testResult(res, ["a", 1, "b", 2, "c", 3])
            ]);
          }
        `)
      ])
    });
  });

  describe('FOR-OF with closures', async () => {

    it('captures current item and pushes to result array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const arr = ['a', 'b', 'c'];
          let res = [];
          for (const item of arr) {
            const capture = () => {
              res.push(item);
            };
            capture();
          }
          ht_return([
            ht_testResult(res, ['a', 'b', 'c'])
          ]);
        }
      `)
      ]);
    });

    it('modifies array during iteration using closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const arr = [1, 2, 3];
          let res = [];
          const addItem = () => {
            arr.push(99);
          };
          for (const num of arr) {
            res.push(num);
            if (num === 2) {
              addItem();
            }
          }
          ht_return([
            ht_testResult(res, [1, 2, 3, 99])
          ]);
        }
      `)
      ]);
    });

    it('closure doubles each number during iteration', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const arr = [5, 10, 15];
          let res = [];
          for (const num of arr) {
            const doubleIt = () => {
              res.push(num * 2);
            };
            doubleIt();
          }
          ht_return([
            ht_testResult(res, [10, 20, 30])
          ]);
        }
      `)
      ]);
    });

    it('closure counts how many times it is called inside the loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          let scope = {count:0};
          const arr = ['x', 'y', 'z'];
          const counter = () => {
            scope.count++;
          };
          for (const item of arr) {
            counter();
          }
          ht_return([
            ht_testResult(scope.count, 3)
          ]);
        }
      `)
      ]);
    });

  });


  describe('FOR-OF with closures: nested loop captures', async () => {

    it('barebones capture of button view in simple for-of loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
      // hs:no-module
      function _main() {
        const buttons = [
          { label: "Button 1", view: () => "View 1" }
        ];

        const captured: (() => string)[] = [];
        const res: string[]= [];

        for (const button of buttons) {
        const fn = button.view;
        button.view();
        const a = button.view();
        const capture = button.view;
        console.info('capture(..)', capture());
          captured.push(capture);
        }

        for (const fn of captured) {
          res.push(fn());
        }

        ht_return([
          ht_testResult(res, ["View 1"])
        ]);
      }
    `)
      ]);
    });
    it('another simple capture of button view in simple for-of loop', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const buttons = [
            { label: "Button 1", view: () => "View 1" }
        ];

        const captured: (() => string)[] = [];
        const res: string[]= [];


        for (const button of buttons) {
            console.info('button.view ', button.view);
            console.info('?????');
            console.info('?????');
            console.info('?????');
            const capture = () => button.view();
            captured.push(capture);
        }

        for (const fn of captured) {
            res.push(fn());
        }


        ht_return([
          ht_testResult(res, ["View 1"])
        ]);
      }
    `)
      ]);
    });


  });


});
