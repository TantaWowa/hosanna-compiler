import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('operator tests', async () => {

  describe('binary operators tests', async () => {


    it(`simple addition`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = 1;
            let b = 2;
            let c = a + b;
            ht_return([
              ht_testResult(c, 3)
            ]);
          }
          `)
      ])
    });

    it(`simple subtraction`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = 1;
            let b = 2;
            let c = a - b;
            ht_return([
              ht_testResult(c, -1)
            ]);
          }
          `)
      ])
    });

    it(`simple multiplication`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = 3;
            let b = 2;
            let c = a * b;
            ht_return([
              ht_testResult(c, 6)
            ]);
          }
          `)
      ])
    });

    it(`simple division`, async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = 6;
            let b = 2;
            let c = a / b;
            ht_return([
              ht_testResult(c, 3)
            ]);
          }
          `)
      ])
    );

    it(`simple modulo`, async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = 6;
            let b = 4;
            let c = a % b;
            ht_return([
              ht_testResult(c, 2)
            ]);
          }
          `)
      ])
    );

    it(`does not emit UINT32_RANGE as zero for modulo`, async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/colors.ts',
          `
          const UINT32_RANGE = 4294967296;

          export function remainderColor(color: number): number {
            return color % UINT32_RANGE;
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { remainderColor } from './colors';

          function _main(){
            ht_return([
              ht_testResult(remainderColor(-1), -1)
            ]);
          }
          `)
      ]);

      const colorsSource = result.files.find(f => f.path.endsWith('colors.brs')).contents;
      expect(colorsSource).toContain('4294967296&');
      expect(colorsSource).toContain('hs_remainder');
      expect(colorsSource).not.toContain('= 0');
    });

    it(`normalizes negative colors with UINT32_RANGE modulo`, async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/colors.ts',
          `
          const UINT32_RANGE = 4294967296;

          export function normalizeColor(color: number): number {
            const wrapped = color % UINT32_RANGE;
            return wrapped < 0 ? wrapped + UINT32_RANGE : wrapped;
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { normalizeColor } from './colors';

          function _main(){
            ht_return([
              ht_testResult(normalizeColor(-1), 4294967295),
              ht_testResult(normalizeColor(4294967297), 1)
            ]);
          }
          `)
      ])
    );
    it(`simple exponential`, async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = 6;
            let b = 4;
            let c = a ** b;
            ht_return([
              ht_testResult(c, 1296)
            ]);
          }
          `)
      ])
    );
    it('preserves exponent grouping and numeric unary signs', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            let base = 2;
            base **= 3 ** 2;
            ht_return([
              ht_testResult(+(3 ** 2), 9, 'unary plus'),
              ht_testResult(+ +3, 3, 'nested unary plus'),
              ht_testResult(2 ** +3, 8, 'positive exponent'),
              ht_testResult(2 ** 3 ** 2, 512, 'right associative'),
              ht_testResult((2 ** 3) ** 2, 64, 'explicit left'),
              ht_testResult(2 ** (3 ** 2), 512, 'explicit right'),
              ht_testResult(2 ** 2 ** 3 ** 1, 256, 'long chain'),
              ht_testResult(base, 512, 'compound power'),
              ht_testResult(-(3 ** 2), -9, 'negated power'),
              ht_testResult((-3) ** 2, 9, 'negative base'),
              ht_testResult(2 ** -2, 0.25, 'negative exponent'),
              ht_testResult(5 + 4 * 3 ** 2 - 6 / 2, 38, 'arithmetic precedence')
            ]);
          }
        `)
      ]);
    });

    it('preserves exact literal powers in arithmetic and comparisons', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const tiny = (+2) ** (-52);
            const large = 3 ** 22;
            ht_return([
              tiny, 2 ** -24, 2 ** (+52), 2 ** 53, (-3) ** 21, large,
              tiny === Number.EPSILON, 1 + tiny > 1, (1 + tiny) - 1 === tiny,
              large - 3 * 3 ** 21, large === 31381059609
            ]);
          }
        `)
      ], [2 ** -52, 2 ** -24, 2 ** 52, 2 ** 53, (-3) ** 21, 3 ** 22, true, true, true, 0, true]);
    });

    it('keeps fractional, radix and scientific power literals at JavaScript precision', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            ht_return([
              2 ** 0.5, 2 ** -0.5, 1.23456789 ** 2, 0b10 ** 0x34,
              2 ** 1e-7, 2 ** 1.23456789012345e-7, 1.23456789012345e+25 ** 0.5
            ]);
          }
        `)
      ], [2 ** 0.5, 2 ** -0.5, 1.23456789 ** 2, 2 ** 52, 2 ** 1e-7, 2 ** 1.23456789012345e-7, 1.23456789012345e+25 ** 0.5]);
    });

    it('preserves literal power precision across nested signs, grouping and later arithmetic', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const x = 2 ** -8;
            const sum = 1 + x;
            ht_return([
              2 ** -(-52), (-(-3)) ** 21, (sum - 1) * 256,
              (2 ** 12) ** 2 - 16777216, 2 ** 2 ** 6
            ]);
          }
        `)
      ], [2 ** 52, 3 ** 21, 1, 0, 2 ** 64]);
    });

    it('preserves literal precision on either side of a power calculation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            ht_return([
              1 + 2 ** -8 === 1.00390625, 1.00390625 - (2 ** -8 + 1),
              2 ** -52 === 2.220446049250313e-16, 1.4142135623730951 - 2 ** 0.5
            ]);
          }
        `)
      ], [true, 0, true, 0]);
    });

    it('compares stored power results to the same threshold through locals, arguments and arrays', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function check(value: number) {
            return 1 + value === 1.00390625 ? 7 : 5;
          }
          function _main() {
            const threshold = 1.00390625;
            let x = 2 ** -8;
            const sum = 1 + x;
            const values = [x];
            const result = check(x);
            x = 3;
            ht_return([sum === threshold, sum - 1.00390625, 1 + values[0] === threshold, result, x]);
          }
        `)
      ], [true, 0, true, 7, 3]);
    });

    it('retains high-precision decimal and scientific literals when emitted or inlined', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/values.ts', `
          export const tiny = 2.220446049250313e-16;
          export const threshold = 1.00390625;
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { tiny, threshold } from './values';
          function _main() {
            ht_return([
              tiny, tiny === Number.EPSILON, threshold, 1.23456, 1.234567, 1.23456789,
              1.7777777778, 0.125, 1.234567e-7, 1e-100
            ]);
          }
        `)
      ], [Number.EPSILON, true, 1.00390625, 1.23456, 1.234567, 1.23456789, 1.7777777778, 0.125, 1.234567e-7, 1e-100]);
      const main = result.files.find(file => file.path.endsWith('main.brs')).contents;
      expect(main).toContain('1.00390625#');
      expect(main).not.toMatch(/(?:1\.23456|1\.7777777778|0\.125)#/);
    });

    it('leaves nonliteral power operands unchanged', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const n = 1;
            ht_return([n ** 52, 2 ** n, (n + 1) ** 3, 2 ** (n + 1)]);
          }
        `)
      ], [1, 2, 8, 4]);
      const main = result.files.find(file => file.path.endsWith('main.brs')).contents;
      expect(main).not.toContain('#');
    });

    it('evaluates exponent operands once from left to right', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function record(state: { log: string }, label: string, value: number) {
            state.log += label;
            return value;
          }
          function _main() {
            const state = { log: '' };
            const result = +(record(state, 'a', 2) ** record(state, 'b', 3) ** record(state, 'c', 2));
            ht_return([
              ht_testResult(result, 512),
              ht_testResult(state.log, 'abc')
            ]);
          }
        `)
      ]);
    });
    //END binary operators tests
  });
  describe('truthiness tests', async () => {

    it(`simple truthy comparison`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = true;
          let b = a;
          let c = false;
          if (b) {
            c = true;
          } else {
            c = false;
          }
            ht_return([
              ht_testResult(a, true),
              ht_testResult(b, true),
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it(`simple negative truthy comparison`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = true;
          let b = a;
          let c = false;
          if (b) {
            c = true;
          } else {
            c = false;
          }
            ht_return([
              ht_testResult(a, true),
              ht_testResult(b, true),
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it(`more ambitious negative truthy comparison`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            // @ts-expect-error
            const services: Map<string, any> = new Map();

            let c = false;
          if (!services.get('a')) {
            c = true;
          } else {
            c = false;
          }
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it(`more ambitious truthy comparison`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            // @ts-expect-error
            const services: Map<string, any> = new Map();

            let c = false;
          if (services.get('a')) {
            c = true;
          } else {
            c = false;
          }
            ht_return([
              ht_testResult(c, false)
            ]);
          }
          `)
      ])
    });

    it(`truthy comparison in while loop`, async () => {
      await transpileAndRunBrs([

        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            // @ts-expect-error
            const services: Map<string, any> = new Map();
            let count = 0;

            while (services.get('a')) {
              count++;
              if (count > 5 && services.get('a')) break;
            }

            ht_return([
              ht_testResult(count, 0) // Expected to remain 0 as 'a' is not set in services
            ]);
          }
          `)
      ])
    });

    it(`truthy comparison in do while loop`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            // @ts-expect-error
            const services: Map<string, any> = new Map();
            let count = 0;

            do {
              count++;
              if (count > 5) {
                break;
              }
              if (count > 8) break;
            } while (services.get('a'));

            ht_return([
              ht_testResult(count, 1) // Expected to be 1 since the loop executes once
            ]);
          }
          `)
      ])
    });


    it(`does not regress regular boolean truthy comparison in do while loop`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            // @ts-expect-error
            const services: Map<string, any> = new Map();
            let count = 0;

            let hasItem = false;
            do {
            hasItem = services.get('a') !== undefined;
              count++;
              if (count > 5) {
              break;
              }
            } while (hasItem);

            ht_return([
              ht_testResult(count, 1) // Expected to be 1 since the loop executes once
            ]);
          }
          `)
      ])
    });


    it(`uses optimal code for boolean dictionary lookup`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            // @ts-expect-error
            const dirtyFields: Record<string, boolean> = {
              a: true
            };
            let a = false;
            let b = false;
            let c = false;
            let d = false;
            let e = false;
            let f = false;

            if (dirtyFields['a']){
              a = true;
            }
            if (!dirtyFields['a']){
              b = true;
            }
            if (dirtyFields['b']){
              c = true;
            }
            if (!dirtyFields['b']){
              d = true;
            }
             let key = 'a';
            if (dirtyFields[key]){
              e = true;
            }
            if (!dirtyFields[key]){
              f = true;
            }

            ht_return([
              ht_testResult(a, true, 'a'),
              ht_testResult(b, false, 'b'),
              ht_testResult(c, false, 'c'),
              ht_testResult(d, true, 'd'),
              ht_testResult(e, true, 'e'),
              ht_testResult(f, false, 'f')
            ]);
          }
          `)
      ])
    });

    //END truthiness tests

  });

  describe('ternary tests', async () => {
    it(`simple ternary`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = true;
          let b = a ? 1 : 2;
            ht_return([
              ht_testResult(b, 1)
            ]);
          }
          `)
      ])
    });

    it(`simple negative ternary`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = false;
          let b = a ? 1 : 2;
            ht_return([
              ht_testResult(b, 2)
            ]);
          }
          `)
      ])
    });

    it(`complex ternary`, async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = true;
          let b = true;
          let c = a ? b ? 1 : 2 : 3;
            ht_return([
              ht_testResult(c, 1)
            ]);
          }
          `)
      ])
    );

    it('ternary with function no - side effects when false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = false;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;
            let b = a ? printVar(sideEffect("true")) : sideEffect("false");
            ht_return([
              ht_testResult(b, 'false'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 1)
            ]);
          }


          function sideEffect(v: string){
            console.info('side effect');
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }

          function printVar(v: any) {
            return v;
          }
          `)
      ])
    });
    it('ternary with function no - side effects when true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = true;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;
            let b = a ? printVar(sideEffect("true")) : sideEffect("false");
            ht_return([
              ht_testResult(b, 'true'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 1)
            ]);
          }


          function sideEffect(v: string){
            console.info('side effect');
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }

          function printVar(v: any) {
            return v;
          }
          `)
      ])
    });

    it('ternary inside closure - function with side effects when true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = true;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;

            let func = (() => a ? printVar(sideEffect("true")) : sideEffect("false"));
            let b = func();

            ht_return([
              ht_testResult(b, 'true'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 1)
            ]);
          }

          function sideEffect(v: string){
            console.info('side effect');
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }

          function printVar(v: any) {
            return v;
          }
          `)
      ])
    });

    it('ternary inside closure - accesses argument & captured state', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = true;
            let prefix = "result:"; // Captured state
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;

            // hs:disable-next-line HS-1163
            let func = ((arg) => a ? printVar(sideEffect(prefix + arg)) : sideEffect("fallback"));
            let b = func('true');

            ht_return([
              ht_testResult(b, 'result:true'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 1)
            ]);
          }

          function sideEffect(v: string){
            console.info('side effect');
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }

          function printVar(v: any) {
            return v;
          }
          `)
      ])
    });

    it('handles nested ternary operators with function calls', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = true;
            let b = false;
            let c = true;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;
            let d = a
              ? (b ? sideEffect("a") : sideEffect("b"))
              : (c ? sideEffect("c") : sideEffect("d"));
            ht_return([
              ht_testResult(d, 'b'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 1)
            ]);
          }

          function sideEffect(v: string){
            console.info('side effect >>', v);
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }
          `)
      ])
    });

    it('compound assignment += with ternary - true branch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let count = 10;
            let direction = 1;
            let rowCount = 5;
            let virtualRowIndex = 2;
            count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;
            ht_return([
              ht_testResult(count, 13)
            ]);
          }
          `)
      ])
    });

    it('compound assignment += with ternary - false branch', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let count = 10;
            let direction = -1;
            let rowCount = 5;
            let virtualRowIndex = 2;
            count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;
            ht_return([
              ht_testResult(count, 13)
            ]);
          }
          `)
      ])
    });

    it('compound assignment -= with ternary', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let value = 20;
            let subtract = true;
            value -= subtract ? 5 : 3;
            ht_return([
              ht_testResult(value, 15)
            ]);
          }
          `)
      ])
    });

    it('compound assignment *= with ternary', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let value = 4;
            let double = true;
            value *= double ? 2 : 1;
            ht_return([
              ht_testResult(value, 8)
            ]);
          }
          `)
      ])
    });

    it('compound assignment /= with ternary', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let value = 20;
            let halve = true;
            value /= halve ? 2 : 1;
            ht_return([
              ht_testResult(value, 10)
            ]);
          }
          `)
      ])
    });

    it('compound assignment += with ternary and initial value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let count = 5;
            let direction = 1;
            let rowCount = 10;
            let virtualRowIndex = 3;
            count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;
            ht_return([
              ht_testResult(count, 12)
            ]);
          }
          `)
      ])
    });

    it('sanity: compound assignment operators with ternary expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            // Test += with ternary (original bug case)
            let count = 10;
            let direction = 1;
            let rowCount = 5;
            let virtualRowIndex = 2;
            count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;
            const addResult = count;

            // Test += with ternary false branch
            count = 10;
            direction = -1;
            count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;
            const addFalseResult = count;

            // Test -= with ternary
            let value = 20;
            let subtract = true;
            value -= subtract ? 5 : 3;
            const subResult = value;

            // Test *= with ternary
            value = 4;
            let double = true;
            value *= double ? 2 : 1;
            const mulResult = value;

            // Test /= with ternary
            value = 20;
            let halve = true;
            value /= halve ? 2 : 1;
            const divResult = value;

            // Test += with complex ternary and initial value
            count = 5;
            direction = 1;
            rowCount = 10;
            virtualRowIndex = 3;
            count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;
            const complexAddResult = count;

            ht_return([
              ht_testResult(addResult, 13),
              ht_testResult(addFalseResult, 13),
              ht_testResult(subResult, 15),
              ht_testResult(mulResult, 8),
              ht_testResult(divResult, 10),
              ht_testResult(complexAddResult, 12)
            ]);
          }
          `)
      ])
    });

    it('compound assignment += with ternary on getter/setter property', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Counter.ts',
          `export class Counter {
            private _value: number = 10;

            get value(): number {
              return this._value;
            }

            set value(newValue: number) {
              this._value = newValue;
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Counter } from './Counter';

          function _main(){
            const counter = new Counter();
            const direction = 1;
            const rowCount = 5;
            const virtualRowIndex = 2;

            // Compound assignment with ternary on getter/setter
            counter.value += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;

            ht_return([
              ht_testResult(counter.value, 13)
            ]);
          }
          `)
      ])
    });

    it('compound assignment += with ternary on @state field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/View.ts',
          `export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }

          export class View {
            state = {
              count: 10
            };

            @state count = 10;

            getField(field: string) {
              return this.state[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';

          function _main(){
            const view = new View();
            const direction = 1;
            const rowCount = 5;
            const virtualRowIndex = 2;

            // Compound assignment with ternary on @state field
            view.count += direction === 1 ? rowCount - virtualRowIndex : virtualRowIndex + 1;

            ht_return([
              ht_testResult(view.count, 13)
            ]);
          }
          `)
      ])
    });


    //END ternary tests
  });


  describe('?? null-coalescing operator tests', async () => {
    it('simple null-coalescing operator', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = null;
          let b = a ?? 2;
            ht_return([
              ht_testResult(b, 2)
            ]);
          }
          `)
      ])
    });

    it('simple negative null-coalescing operator', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = 1;
          let b = a ?? 2;
            ht_return([
              ht_testResult(b, 1)
            ]);
          }
          `)
      ])
    });

    it('complex null-coalescing operator', async () =>
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
          let a = null;
          let b = 1;
          let c = a ?? b ?? 3;
            ht_return([
              ht_testResult(c, 1)
            ]);
          }
          `)
      ])
    );

    it('null-coalescing operator with function no - only calls once when true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = null;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;
            let b = sideEffect('true') ?? sideEffect("false");
            ht_return([
              ht_testResult(b, 'true'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 1)
            ]);
          }

          function sideEffect(v: string){
            console.info('side effect');
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }
          `)
      ])
    });
    it('null-coalescing operator with function no - calls twice when false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main(){
            let a = null;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = 0;
            let b = sideEffect(undefined) ?? sideEffect("false");
            ht_return([
              ht_testResult(b, 'false'),
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              ht_testResult(this.sideEffectCount, 2)
            ]);
          }

          function sideEffect(v: string | undefined){
            console.info('side effect');
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            this.sideEffectCount = this.sideEffectCount +1;
            return v;
          }
          `)
      ])
    });

    it('compound assignment += with nullish coalescing', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let totalCount = 0;
            const typeCounts = { a: 3, b: 5 };
            const contentTypes = ['a', 'b', 'c'];
            for (const contentType of contentTypes) {
              totalCount += typeCounts[contentType] ?? 0;
            }
            ht_return([
              ht_testResult(totalCount, 8)
            ]);
          }
          `)
      ])
    });
  });
  describe('logical || and && tests', async () => {
    it(`supports logical ||`, async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = a || b;
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical &&', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = a && b;
            ht_return([
              ht_testResult(c, false)
            ]);
          }
          `)
      ])
    });


    it('supports logical || and && together', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = a || b && a;
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical || and && together with parentheses', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = (a || b) && a;
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical || and && together with parentheses and a negation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = !(a || b) && a;
            ht_return([
              ht_testResult(c, false)
            ]);
          }
          `)
      ])
    });

    it('supports logical || and && together with parentheses and a negation, with a negation on the whole expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = !(!(a || b) && a);
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical || and && together with parentheses and a negation, with a negation on the whole expression, with a negation on the whole expression, with a negation on the whole expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            let c = !(!(!(a || b) && a));
            ht_return([
              ht_testResult(c, false)
            ]);
          }
          `)
      ])
    });

    it('Ensures multiple OR conditions is efficiently transpiled', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main() {
          const nextState = { x: 100, y: 200, width: 50, height: 50 };
          let isLayoutDirty = false;
          const field = 'x';
          if (field === 'x' || field === 'y' || field === 'width' || field === 'height' ||
              field === 'visible' || field === 'includeInLayout' || field === 'translation' ||
              field === 'opacity' || field === 'clippingRect' || field === 'scale' ||
              field === 'rotation' || field === 'scaleRotateCenter') {
            isLayoutDirty = true;
          }

          ht_return([
            ht_testResult(isLayoutDirty, true)
          ]);
        }
        `
        ),
      ]);
    });

    it('Ensures multiple OR and AND conditions are efficiently transpiled with mixed types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const nextState = { x: 100, y: 200, width: 50, height: 50 };
            let isLayoutDirty = false;
            const field = 'x';
            const boolValue = true;
            const numValue = 10;
            const arrayValue = [1, 2, 3];

            if (
              (field === 'x' || field === 'y' || field === 'width' || field === 'height' || boolValue) ||
              (field === 'visible' && numValue === 10) ||
              (field === 'includeInLayout' && arrayValue.length > 0) ||
              (field === 'opacity' && !boolValue) ||
              (numValue === 10 && field !== 'scale') ||
              (arrayValue.length > 1 && boolValue)
            ) {
              isLayoutDirty = true;
            }

            ht_return([
              ht_testResult(isLayoutDirty, true, "isLayoutDirty")
            ]);
          }
          `
        )
      ])
    });
    //END logical || and && tests
  });

  describe('logical assignment with ||', async () => {
    it('supports logical assignment with ||', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = false;
            let b = false;
            a ||= b;
            ht_return([
              ht_testResult(a, false)
            ]);
          }
          `)
      ])
    });

    it('supports logical assignment with || and a truthy value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = false;
            let b = true;
            a ||= b;
            ht_return([
              ht_testResult(a, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical assignment with || and a falsey value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            a ||= b;
            ht_return([
              ht_testResult(a, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical assignment with || and a falsey value, with a negation on the whole expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            a ||= !b;
            ht_return([
              ht_testResult(a, true)
            ]);
          }
          `)
      ])
    });

    it('supports logical assignment with || and a falsey value, with a negation on the whole expression, with a negation on the whole expression, with a negation on the whole expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            a ||= !!!b;
            ht_return([
              ht_testResult(a, true)
            ]);
          }
          `)
      ])
    });

    it('does not invoke the right side of the expression if the left side is truthy', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            let a = true;
            let b = false;
            a ||= b;
            ht_return([
              ht_testResult(a, true)
            ]);
          }
          `)
      ]);
    });

    //END logical assingment with ||
  });

  describe('special binary expressions tests', async () => {
    describe('instanceof', async () => {
      it(`tests instanceof`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main(){
            let a = 1;
            let b = '1';
            // @ts-expect-error
            let c = a instanceof b;
            ht_return([
              ht_testResult(c, false)
            ]);
          }
          `)
        ])
      });

      it('transpiles instanceof correctly for base, derived, and unrelated classes', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/classes.ts',
            `export class BaseClass {}

             export class DerivedClass extends BaseClass {}

             export class UnrelatedClass {}
            `),
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { BaseClass, DerivedClass, UnrelatedClass } from './classes';

            function _main() {
              const base = new BaseClass();
              const derived = new DerivedClass();
              const unrelated = new UnrelatedClass();

              // @ts-expect-error
              hs_core_init();

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              console.info(this.__hs_class_registry);

              const a = base instanceof BaseClass;        // ✅ true
              const b = derived instanceof BaseClass;     // ✅ true (subclass)
              const c = derived instanceof DerivedClass;  // ✅ true (direct instance)
              const d = base instanceof DerivedClass;     // ❌ false (wrong hierarchy)
              const e = unrelated instanceof BaseClass;   // ❌ false (completely unrelated)
              const f = unrelated instanceof UnrelatedClass; // ✅ true (direct instance)
              const g = base instanceof Object;           // ✅ true (all objects in JS)

              ht_return([
                ht_testResult(a, true, 'BaseClass instance'),
                ht_testResult(b, true, 'DerivedClass instance of BaseClass'),
                ht_testResult(c, true, 'DerivedClass instance of itself'),
                ht_testResult(d, false, 'BaseClass instance of DerivedClass'),
                ht_testResult(e, false, 'UnrelatedClass instance of BaseClass'),
                ht_testResult(f, true, 'UnrelatedClass instance of itself'),
                ht_testResult(g, true, 'BaseClass instance of Object')
              ]);
            }
            `),
        ], undefined, false, undefined, true);
      });
    });
  });

  describe('more comparisons', async () => {
    it('safely wraps hs_to_bool around ?. operator usage, as that could be legit invalid on brs, which is a problem', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: true};
            const v3 = undefined;
            // hs:disable-next-line HS-1163
            const result1 = v3?.a || v1?.a || v2?.a;
            let result2 = false;
             // hs:disable-next-line HS-1163
             if (v3?.a || v1?.a || v2?.a) {
              result2 = true;
            }
            ht_return([
              ht_testResult(result1, true),
              ht_testResult(result2, true)
            ]);
          }
          `)
      ]);
    });
    it('safely wraps hs_to_bool around ?. operator usage,  when root type is potentially undefined as that could be legit invalid on brs, which is a problem', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1: Record<string, boolean> | undefined = { a: false};
            const v2: Record<string, boolean> | undefined = { a: true};
            const v3: Record<string, boolean> | undefined = undefined;
            const result1 = v3?.a || v1?.a || v2?.a;
            let result2 = false;
             if (v3?.a || v1?.a || v2?.a) {
              result2 = true;
            }
            ht_return([
              ht_testResult(result1, true),
              ht_testResult(result2, true)
            ]);
          }
          `)
      ]);
    });

    it('honors brackets', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: true};
            const v3 = undefined;
            const v4 = undefined
            // hs:disable-next-line HS-1163
            const result1 = (v3?.a || v1?.a) || v2?.a;
            let result2 = false;
             // hs:disable-next-line HS-1163
             if ((v3?.a || v1?.a) || v2?.a) {
              result2 = true;
            }
            ht_return([
              ht_testResult(result1, true),
              ht_testResult(result2, true)
            ]);
          }
          `)
      ]);
    });

    it('honors brackets - runtime bug I found', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

            function _main() {
              const activeStyle = true;
              const activeStyleViewStatus = 'None';
              const activeViewStatus = 'None';
              let result = false;
              if (activeStyle && (activeStyleViewStatus === 'None' || activeStyleViewStatus !== activeViewStatus)) {
                result = true;
              }
              ht_return([
                ht_testResult(result, true)
              ]);
            }
            `)
      ]);
    });
  });

  describe('logical expression parentheses', () => {
    it('honors brackets - runtime bug I found', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const activeStyle = true;
            const activeStyleViewStatus = 'None';
            const activeViewStatus = 'None';
            let result = false;
            if (activeStyle && (activeStyleViewStatus === 'None' || activeStyleViewStatus !== activeViewStatus)) {
              result = true;
            }
            ht_return([
              ht_testResult(result, true)
            ]);
          }
          `)
      ]);
    });

    it('honors nested brackets with mixed operators', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = true;
            const b = false;
            const c = true;
            let result = false;
            if ((a || b) && c) {
              result = true;
            }
            ht_return([
              ht_testResult(result, true)
            ]);
          }
          `)
      ]);
    });

    it('honors deep nesting with multiple levels', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const x = true;
            const y = false;
            const z = true;
            let result = false;
            if (x && (y || (z && x))) {
              result = true;
            }
            ht_return([
              ht_testResult(result, true)
            ]);
          }
          `)
      ]);
    });

    it('honors brackets with conflicting precedence', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const p = false;
            const q = true;
            const r = false;
            let result = false;
            if (p || (q && r)) {
              result = true;
            }
            ht_return([
              ht_testResult(result, false)
            ]);
          }
          `)
      ]);
    });
  });

  describe('value assignment short circuit ||', async () => {
    describe('simple value assignment short circuit ||', async () => {
      it('value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: true};
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: true};
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value false, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: false};
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value false, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, undefined),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: true};
            // hs:disable-next-line HS-1163
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: false};
            // hs:disable-next-line HS-1163
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = undefined;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = false;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = true;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = 'string2';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = 1;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value number, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = 'string';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value number, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = 2;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value number, second value falsey number', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = 0;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ])
      );

      it('value assignment short circuit - first value number, second value falsey string', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = '';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ])
      );
      //END simple value assignment short circuit ||
    });


    describe('simple value assignment short circuit &&', async () => {
      it('value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true};
              const v2 = { a: true};
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false};
              const v2 = { a: true};
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value true, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true};
              const v2 = { a: false};
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW - this is broken
      it('value assignment short circuit - first value undefined, second value true - any type', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: true};
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: true};
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value false - in boolean context', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: false};
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW - this is broken
      it('value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: false};
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = undefined;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = false;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = true;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = 'string2';
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 'string2'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = 1;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 1),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value number, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 1;
              const v2 = 'string';
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 'string'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value number, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 1;
              const v2 = 2;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 2),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value falsey number, second value number', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 0;
              const v2 = 1;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ])
      );

      it('value assignment short circuit - first value falsey string, second value number', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = 1;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, ''),
              ]);
            }
            `)
        ])
      );
      // END simple value assignment short circuit &&
    });

    describe('value assignment short circuit 3 values ||', async () => {

      it('value assignment short circuit - first value truthy, second and third not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'first'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first falsy, second truthy, third not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'second'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first and second falsy, third truthy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - all falsy values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 0;
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first undefined, second falsy, third truthy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = '';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first undefined, second falsy, third falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = '';
              const v3 = 0;
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object false field, undefined object, final string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = 'hello';
              // hs:disable-next-line HS-1163
              const result1 = v1?.a || v2?.a || v3;

              ht_return([
                ht_testResult(result1, 'hello'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object false field, undefined object, undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = undefined;
              // hs:disable-next-line HS-1163
              const result1 = v1?.a || v2?.a || v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object false field, undefined object, object false field', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = { a: false };
              // hs:disable-next-line HS-1163
              const result1 = v1?.a || v2?.a || v3?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

    });

    describe('value assignment short circuit 3 values &&', async () => {

      it('value assignment short circuit - first falsy, stops immediately', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first truthy, second falsy, stops at second', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 0;
              const v3 = 'third';
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first and second truthy, third falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = false;
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - all truthy values, returns last', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field true, object field true, string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: 'valid' };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      //FIXMENOW - Doing primitive short-circuiting on BOOLEAN WHEN ONE OPERAND IS STRING -
      it('value assignment short circuit - object field true, object field true, string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: 'valid' };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field false, second not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field true, undefined, not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = undefined;
              const v3 = 'third';
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field true, string, false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = 'second';
              const v3 = false;
              const result1 = v1?.a && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - undefined field, short-circuits immediately', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = 'second';
              const v3 = 'third';
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2 && v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - undefined field, then true, then string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: undefined };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

    });
    //END value assignment

    describe('value assignment short circuit multiple values || with parentheses', async () => {

      it('value assignment short circuit - first value truthy, others in group not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = (v1 || v2) || v3;

              ht_return([
                ht_testResult(result1, 'first'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - second value truthy, first falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = (v1 || v2) || v3;

              ht_return([
                ht_testResult(result1, 'second'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - third value truthy, first and second falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = false;
              const v3 = 'third';
              const result1 = (v1 || v2) || v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - grouped (first || second) is truthy, third ignored', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = (v1 || v2) || (v3 || 'fourth');

              ht_return([
                ht_testResult(result1, 'second'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - all falsy, return last in group', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = false;
              const v3 = undefined;
              const v4 = null;
              const result1 = (v1 || v2) || (v3 || v4);

              ht_return([
                ht_testResult(result1, null),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - deep grouping, second branch evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 'third';
              const v4 = 'fourth';
              const result1 = (v1 || (v2 || (v3 || v4)));

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - final fallback used after all falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = undefined;
              const v4 = null;
              const v5 = 'final';
              const result1 = (v1 || v2 || v3 || v4 || v5);

              ht_return([
                ht_testResult(result1, 'final'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - final fallback used after all falsy with mixed &&', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = undefined;
              const v4 = null;
              const v5 = 'final';
              const v6 = 'ignored';

              const result1 = (v1 || v2 && v6 || v3 && v4 || v5);

              ht_return([
                ht_testResult(result1, 'final'),
              ]);
            }
            `)
        ]);
      });

    });
  });

  describe('boolean coerce operator !!', async () => {
    // Basic Coercion Tests
    it('coerces truthy values to true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const str = "hello";
            const num = 42;
            const arr = [];
            const obj = {};
            const bool = true;
            ht_return([
              ht_testResult(!!str, true),
              ht_testResult(!!num, true),
              ht_testResult(!!arr, true),
              ht_testResult(!!obj, true),
              ht_testResult(!!bool, true)
            ]);
          }
          `)
      ]);
    });

    it('coerces falsy values to false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const emptyStr = "";
            const zero = 0;
            const nullVal = null;
            const undefinedVal = undefined;
            const bool = false;
            ht_return([
              ht_testResult(!!emptyStr, false),
              ht_testResult(!!zero, false),
              ht_testResult(!!nullVal, false),
              ht_testResult(!!undefinedVal, false),
              ht_testResult(!!bool, false)
            ]);
          }
          `)
      ]);
    });

    // Nested Contexts Tests
    it('works in logical expressions with &&', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = true;
            const b = "hello";
            const c = a && !!b;
            const d = false && !!b;
            ht_return([
              ht_testResult(c, true),
              ht_testResult(d, false)
            ]);
          }
          `)
      ]);
    });

    it('works in logical expressions with ||', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = false;
            const b = "hello";
            const c = a || !!b;
            const d = true || !!b;
            ht_return([
              ht_testResult(c, true),
              ht_testResult(d, true)
            ]);
          }
          `)
      ]);
    });

    it('works in conditional expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const b = "hello";
            const c = 0;
            const result1 = !!b ? 1 : 0;
            const result2 = !!c ? 1 : 0;
            ht_return([
              ht_testResult(result1, 1),
              ht_testResult(result2, 0)
            ]);
          }
          `)
      ]);
    });

    // Type Annotations Tests
    it('works with boolean type annotations', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = 1;
            const b = "";
            const c: boolean = !!a;
            const d: boolean = !!b;
            ht_return([
              ht_testResult(c, true),
              ht_testResult(d, false)
            ]);
          }
          `)
      ]);
    });

    // Complex Expressions Tests
    it('works with member expressions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const obj = { prop: "value", falsy: 0 };
            const a = !!obj.prop;
            const b = !!obj.falsy;
            ht_return([
              ht_testResult(a, true),
              ht_testResult(b, false)
            ]);
          }
          `)
      ]);
    });

    it('works in equality comparisons', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = "hello";
            const b = "";
            const c = !!a === true;
            const d = !!b === false;
            ht_return([
              ht_testResult(c, true),
              ht_testResult(d, true)
            ]);
          }
          `)
      ]);
    });

    // Single ! Preservation Tests
    it('preserves single ! for boolean values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = true;
            const b = false;
            const c = !a;
            const d = !b;
            ht_return([
              ht_testResult(c, false),
              ht_testResult(d, true)
            ]);
          }
          `)
      ]);
    });

    it('preserves single ! for non-boolean values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = "hello";
            const b = "";
            const c = !a;
            const d = !b;
            ht_return([
              ht_testResult(c, false),
              ht_testResult(d, true)
            ]);
          }
          `)
      ]);
    });

    // Edge Cases Tests
    it('handles nested !!! correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = "hello";
            const b = "";
            const c = !!!a; // !(!(!a)) -> !(hs_truthy(a)) -> !true -> false
            const d = !!!b; // !(!(!b)) -> !(hs_truthy(b)) -> !false -> true
            ht_return([
              ht_testResult(c, false),
              ht_testResult(d, true)
            ]);
          }
          `)
      ]);
    });

    it('handles computed properties and optional chaining', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const obj = { prop: "value", falsy: 0 };
            const key = "prop";
            const a = !!obj[key];
            const b = !!obj?.falsy;
            ht_return([
              ht_testResult(a, true),
              ht_testResult(b, false)
            ]);
          }
          `)
      ]);
    });

    it('throws diagnostic if more than 3 !!! are used', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = "hello";
            const b = !!!!a;
            ht_return([
              ht_testResult(b, false)
            ]);
          }
          `)
      ], /TooManyNotsUnsupported.*/);
    });
    it('does not throws diagnostic if more than 3 !!! are used with brackets', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = "hello";
            const b = undefined;
            const c = !(!!!a && !!!b);
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ]);
    });

    it('does not throws diagnostic if more than 3 !!! are used with brackets and is more performant', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a = "hello";
            const b = undefined;
            const c: boolean = !(!!!a && !!!b);
            ht_return([
              ht_testResult(c, true)
            ]);
          }
          `)
      ]);
    });

    //END boolean coerce operator !!
  });
});
