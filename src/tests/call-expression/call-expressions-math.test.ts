import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * This covers static Math call expressions
 */
describe('Math Call expressions', async () => {
  describe('standard', async () => {

    it('transpiles abs, atan, sin, cos, tan, exp, sqrt, log, random, sign', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult(Math.abs(-1), 1, 'abs -1'),
                ht_testResult(Math.abs(1), 1, 'abs 1'),
                ht_testResult(Math.atan(0), 0, 'atan 0'),
                ht_testResult(Math.sin(0), 0, 'sin 0'),
                ht_testResult(Math.cos(0), 1, 'cos 0'),
                ht_testResult(Math.tan(0), 0, 'tan 0'),
                ht_testResult(Math.exp(0), 1, 'exp 0'),
                ht_testResult(Math.sqrt(4), 2, 'sqrt 4'),
                ht_testResult(Math.log(1), 0, 'log 1'),
                ht_testResult(Math.sign(-1), -1, 'sign -1'),
                ht_testResult(Math.sign(0), 0, 'sign 0'),
                ht_testResult(Math.sign(1), 1, 'sign 1'),

                ht_testResult(Math.random() >= 0 && Math.random() < 1, true, 'random no arg'),
              ]);
            }
          `),
      ]);
    });

    describe('custom functions', async () => {
      it(`sanity check transpiles custom functions`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.min(1, 2), 1, 'min 1, 2'),
                  ht_testResult(Math.max(1, 2), 2, 'max 1, 2'),
                  ht_testResult(Math.pow(2, 3), 8, 'pow 2, 3'),
                  ht_testResult(Math.round(1.5), 2, 'round 1.5'),
                  ht_testResult(Math.floor(1.5), 1, 'floor 1.5'),
                  ht_testResult(Math.ceil(1.5), 2, 'ceil 1.5'),
                  ht_testResult(Math.asin(0), 0, 'asin 0'),
                  ht_testResult(Math.acos(1), 0, 'acos 1'),
                  ht_testResult(Math.cbrt(8), 2, 'cbrt 8'),
                  ht_testResult(Math.trunc(1.5), 1, 'trunc 1.5'),
                  ht_testResult(Math.imul(2, 3), 6, 'imul 2, 3'),
                  ht_testResult(Math.atan2(0, 1), 0, 'atan2 0, 1'),
                  ht_testResult(Math.hypot(3, 4), 5, 'hypot 3, 4'),
                  ht_testResult(Math.log10(100), 2, 'log10 100'),
                  ht_testResult(Math.log2(8), 3, 'log2 8'),
                  ht_testResult(Math.expm1(0), 0, 'expm1 0'),
                  ht_testResult(Math.log1p(0), 0, 'log1p 0'),
                  ht_testResult(Math.clz32(1), 31, 'clz32 1'),
                  ht_testResult(Math.sinh(0), 0, 'sinh 0'),
                  ht_testResult(Math.cosh(0), 1, 'cosh 0'),
                  ht_testResult(Math.tanh(0), 0, 'tanh 0'),

                  //Not fully supported
                  // ht_testResult(Math.fround(1.5), 1.5, 'fround 1.5'),
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.min`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.min(1, 2), 1, 'min 1, 2'),
                  ht_testResult(Math.min(2, 1), 1, 'min 2, 1'),
                  ht_testResult(Math.min(1, 1), 1, 'min 1, 1'),
                  ht_testResult(Math.min(-1, -2), -2, 'min -1, -2'),
                  ht_testResult(Math.min(-2, -1), -2, 'min -2, -1'),
                  ht_testResult(Math.min(-1, -1), -1, 'min -1, -1')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.max`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.max(1, 2), 2, 'max 1, 2'),
                  ht_testResult(Math.max(2, 1), 2, 'max 2, 1'),
                  ht_testResult(Math.max(1, 1), 1, 'max 1, 1'),
                  ht_testResult(Math.max(-1, -2), -1, 'max -1, -2'),
                  ht_testResult(Math.max(-2, -1), -1, 'max -2, -1'),
                  ht_testResult(Math.max(-1, -1), -1, 'max -1, -1')
                ]);
              }
            `),
        ]);
      });

      it('compares two numbers without a variadic array and evaluates operands once in order', async () => {
        const pairs = [[-2.5, -7], [0, 0], [4.25, 4.25], [0.5, 3], [2147483648, 2147483647]];
        const checks = pairs.flatMap(([a, b]) => [
          `ht_testResult(Math.min(${a}, ${b}), ${Math.min(a, b)}, 'min ${a}, ${b}')`,
          `ht_testResult(Math.max(${a}, ${b}), ${Math.max(a, b)}, 'max ${a}, ${b}')`,
        ]);
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `// hs:no-module
            function observe(log: number[], value: number): number {
              log.push(value);
              return value;
            }
            function _main() {
              const log: number[] = [];
              const value = Math.max(observe(log, 1), Math.min(observe(log, 3), observe(log, 2)));
              const missing: number | undefined = undefined;
              ht_return([
                ${checks.join(',\n')},
                ht_testResult(Math.min(Number.POSITIVE_INFINITY, -7), -7, 'positive infinity'),
                ht_testResult(Math.max(Number.NEGATIVE_INFINITY, 3), 3, 'negative infinity'),
                ht_testResult(value, 2, 'nested result'),
                ht_testResult(log.join(','), '1,3,2', 'operand order'),
                ht_testResult(Math.min(4, missing as number), undefined, 'missing right min'),
                ht_testResult(Math.max(4, missing as number), undefined, 'missing right max')
              ]);
            }
          `),
        ]);
        const code = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
        expect(code).toContain('hs_Math_max2(observe(log, 1), hs_Math_min2(observe(log, 3), observe(log, 2)))');
        expect(code).not.toContain('hs_spread_array(');
      });

      it('keeps other arities, spreads, dynamic operands and hypot on their variadic paths', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `// hs:no-module
            function _main() {
              const values = [-8, 5, 2];
              const dynamicValue: any = 7;
              ht_return([
                ht_testResult(Math.min(), 2147483647, 'empty min'),
                ht_testResult(Math.max(), -2147483647, 'empty max'),
                ht_testResult(Math.min(6), 6, 'one'),
                ht_testResult(Math.max(2, 8, 6), 8, 'many'),
                ht_testResult(Math.max(...values, 3), 5, 'spread first'),
                ht_testResult(Math.min(0, ...values), -8, 'spread last'),
                ht_testResult(Math.min(dynamicValue, 2), 2, 'dynamic'),
                ht_testResult(Math.hypot(3, 4), 5, 'hypot')
              ]);
            }
          `),
        ]);
        const code = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
        expect(code).not.toMatch(/hs_Math_(min|max)2\(/);
        expect(code).toContain('hs_Math_hypot(hs_spread_array([3, 4]))');
      });

      it('respects a local Math receiver', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `// hs:no-module
            class LocalMath {
              min(a: number, b: number) { return a + b; }
              max(a: number, b: number) { return a - b; }
            }
            function _main() {
              const Math = new LocalMath();
              ht_return([
                ht_testResult(Math.min(4, 3), 7, 'local min'),
                ht_testResult(Math.max(4, 3), 1, 'local max')
              ]);
            }
          `),
        ]);
      });

      it(`tests Math.pow`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.pow(2, 3), 8, 'pow 2, 3'),
                  ht_testResult(Math.pow(3, 2), 9, 'pow 3, 2'),
                  ht_testResult(Math.pow(2, 0), 1, 'pow 2, 0'),
                  ht_testResult(Math.pow(0, 2), 0, 'pow 0, 2'),
                  ht_testResult(Math.pow(0, 0), 1, 'pow 0, 0'),
                  ht_testResult(Math.pow(1, 1), 1, 'pow 1, 1'),
                  ht_testResult(Math.pow(1, 0), 1, 'pow 1, 0'),
                  ht_testResult(Math.pow(0, 1), 0, 'pow 0, 1')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.round`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.round(1.5), 2, 'round 1.5'),
                  ht_testResult(Math.round(1.4), 1, 'round 1.4'),
                  ht_testResult(Math.round(-1.5), -1, 'round -1.5'),
                  ht_testResult(Math.round(-1.4), -1, 'round -1.4'),
                  ht_testResult(Math.round(0), 0, 'round 0')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.floor`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.floor(1.5), 1, 'floor 1.5'),
                  ht_testResult(Math.floor(1.4), 1, 'floor 1.4'),
                  ht_testResult(Math.floor(-1.5), -2, 'floor -1.5'),
                  ht_testResult(Math.floor(-1.4), -2, 'floor -1.4'),
                  ht_testResult(Math.floor(0), 0, 'floor 0')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.ceil`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.ceil(1.5), 2, 'ceil 1.5'),
                  ht_testResult(Math.ceil(1.4), 2, 'ceil 1.4'),
                  ht_testResult(Math.ceil(-1.5), -1, 'ceil -1.5'),
                  ht_testResult(Math.ceil(-1.4), -1, 'ceil -1.4'),
                  ht_testResult(Math.ceil(0), 0, 'ceil 0')
                ]);
              }
            `),
        ]);
      });

      it('matches JavaScript at the inverse trig endpoints without rounding PI', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
          function angles(x: number) {
            return [Math.asin(x), Math.acos(x)];
          }
          function _main() {
            ht_return([
              Math.asin(-(1)), Math.asin(0), Math.asin(+(1)),
              Math.acos(-1), Math.acos(0), Math.acos(1),
              Math.acos(-1) === Math.PI, Math.asin(1) * 2 === Math.PI,
              angles(-1), angles(0), angles(1)
            ]);
          }
        `)], [
          -Math.PI / 2, 0, Math.PI / 2,
          Math.PI, Math.PI / 2, 0,
          true, true,
          ...[-1, 0, 1].map(x => [Math.asin(x), Math.acos(x)])
        ]);
      });

      it('keeps stored PI numeric and resolves literal keys on global Math', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const point = { radians: Math.PI };
            const matches = () => Math.asin(-1) === -Math.PI / 2;
            ht_return([Math.acos(-1) === point.radians, Math["PI"], matches(), Math["acos"](-1)]);
          }
        `)], [true, Math.PI, true, Math.PI]);
      });

      it('preserves the sign of zero in literal, stored and forwarded angles', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
          import { zero } from './zero';
          function negative(x: number) { return 1 / Math.asin(x) < 0; }
          function _main() {
            const value = -0;
            ht_return([
              1 / Math.asin(-0) < 0, 1 / Math.asin(value) < 0,
              negative(-0), negative(0), Math.acos(value) === Math.PI / 2, negative(zero)
            ]);
          }
        `), new HsTestFile('source/zero.ts', 'export const zero = -0;')], [true, true, true, false, true, true]);
      });

      it('returns the correct quadrant and shares inverse trig code across calls', async () => {
        const values = [
          -0.9999999999999999, -0.999999, -0.99, -0.75, -0.5, -0.25,
          1e-14, 0.125, 0.25, 0.5, 0.75, 0.99, 0.999999, 0.9999999999999999
        ];
        const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
          function angles(x: number) { return [Math.asin(x), Math.acos(x)]; }
          function _main() {
            const stored = 0.99;
            ht_return([
              ${values.map(x => `angles(${x})`).join(', ')},
              Math.asin(-0.5), Math.acos(-0.5),
              Math.asin(0.99) === Math.asin(stored), Math.acos(0.99) === Math.acos(stored)
            ]);
          }
        `)], [
          ...values.map(x => [Math.asin(x), Math.acos(x)]),
          Math.asin(-0.5), Math.acos(-0.5), true, true
        ]);
        const code = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
        expect(code.match(/function __hs_angle_/g)).toHaveLength(1);
      });

      it('maps inverse trig calls and arguments without shadowing a case-insensitive local', async () => {
        const file = new HsTestFile('source/main.ts', `export function angles(value: number) {
  const __HS_ANGLE_MAIN_1 = 7;
  const sine = Math.asin(value);
  const cosine = Math.acos(value);
  return [sine, cosine, __HS_ANGLE_MAIN_1, 317];
}`);
        const builder = new ProgramBuilder();
        try {
          await builder.runTestFiles([file]);
          expect(builder.program.getDiagnostics()).toEqual([]);
          const lines = file.hsFile.transpiledCode.split('\n');
          expect(lines.some(line => line.startsWith('function __hs_angle_main_1_('))).toBe(true);
          await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
            for (const [statement, token, sourceLine, sourceToken] of [
              ['sine = ', '__hs_angle_', 3, 'Math.asin'], ['sine = ', 'value', 3, 'value'],
              ['cosine = ', '__hs_angle_', 4, 'Math.acos'], ['cosine = ', 'value', 4, 'value'],
              ['317', '317', 5, '317']
            ] as const) {
              const row = lines.findIndex(line => line.trimStart().startsWith(statement));
              const column = lines[row].indexOf(token);
              expect(map.originalPositionFor({ line: row + 1, column })).toMatchObject({
                line: sourceLine, column: file.contents.split('\n')[sourceLine - 1].indexOf(sourceToken)
              });
            }
          });
        } finally {
          builder.program?.cleanup();
        }
      });

      it('evaluates inverse trig arguments once in order and accepts discarded calls', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
          function _main() {
            const values = [-1, 0, 1];
            let i = 0;
            Math.asin(1);
            Math.acos(1);
            ht_return([Math.acos(values[i++]), Math.asin(values[i++]), Math.asin(values[i++]), i]);
          }
        `)], [Math.PI, 0, Math.PI / 2, 3]);
      });

      it('leaves local Math and captured Math parameters in control of their methods and PI', async () => {
        const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
          function local(Math: { PI: number; asin: (x: number) => number; acos: (x: number) => number }) {
            const make = () => () => [Math.PI, Math.asin(1), Math.acos(-1)];
            const read = make();
            return read();
          }
          function _main() {
            const Math = { PI: 11, asin: (x: number) => x + 10, acos: (x: number) => x - 10 };
            ht_return([Math.PI, Math.asin(1), Math.acos(-1), local(Math)]);
          }
        `)], [11, 11, -11, [11, 11, -11]]);
        const code = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
        expect(code).not.toContain('__hs_angle_');
      });

      it(`tests Math.cbrt`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.cbrt(8), 2, 'cbrt 8'),
                  ht_testResult(Math.cbrt(27), 3, 'cbrt 27'),
                  ht_testResult(Math.cbrt(0), 0, 'cbrt 0'),
                  ht_testResult(Math.cbrt(-8), -2, 'cbrt -8'),
                  ht_testResult(Math.cbrt(-27), -3, 'cbrt -27')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.trunc`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.trunc(1.5), 1, 'trunc 1.5'),
                  ht_testResult(Math.trunc(1.4), 1, 'trunc 1.4'),
                  ht_testResult(Math.trunc(-1.5), -1, 'trunc -1.5'),
                  ht_testResult(Math.trunc(-1.4), -1, 'trunc -1.4'),
                  ht_testResult(Math.trunc(0), 0, 'trunc 0')
                ]);
              }
            `),
        ]);
      });

      it.skip(`tests Math.fround`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.fround(1.5), 1.5, 'fround 1.5'),
                  ht_testResult(Math.fround(1.4), 1.399999976158142, 'fround 1.4'),
                  ht_testResult(Math.fround(-1.5), -1.5, 'fround -1.5'),
                  ht_testResult(Math.fround(-1.4), -1.399999976158142, 'fround -1.4'),
                  ht_testResult(Math.fround(0), 0, 'fround 0')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.imul`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.imul(2, 3), 6, 'imul 2, 3'),
                  ht_testResult(Math.imul(3, 2), 6, 'imul 3, 2'),
                  ht_testResult(Math.imul(2, 0), 0, 'imul 2, 0'),
                  ht_testResult(Math.imul(0, 2), 0, 'imul 0, 2'),
                  ht_testResult(Math.imul(0, 0), 0, 'imul 0, 0'),
                  ht_testResult(Math.imul(1, 1), 1, 'imul 1, 1'),
                  ht_testResult(Math.imul(1, 0), 0, 'imul 1, 0'),
                  ht_testResult(Math.imul(0, 1), 0, 'imul 0, 1'),
                  ht_testResult(Math.imul(-1, 1), -1, 'imul -1, 1'),
                  ht_testResult(Math.imul(1, -1), -1, 'imul 1, -1'),
                  ht_testResult(Math.imul(-1, -1), 1, 'imul -1, -1')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.atan2`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.atan2(0, 1), 0, 'atan2 0, 1'),
                  ht_testResult(Math.atan2(1, 0), 1.5708, 'atan2 1, 0'),
                  ht_testResult(Math.atan2(0, -1), 3.14159, 'atan2 0, -1'),
                  ht_testResult(Math.atan2(-1, 0), -1.5708, 'atan2 -1, 0')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.hypot`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.hypot(3, 4), 5, 'hypot 3, 4'),
                  ht_testResult(Math.hypot(3, 4, 0), 5, 'hypot 3, 4, 0'),
                  ht_testResult(Math.hypot(0), 0, 'hypot 0'),
                  ht_testResult(Math.hypot(6, 8), 10, 'hypot 6, 8')
                ]);
              }
            `),
        ]);
      });

      it(`tests Math.asinh, acosh, atanh`, async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(Math.asinh(0), 0, 'asinh 0'),
                  ht_testResult(Math.acosh(1), 0, 'acosh 1'),
                  ht_testResult(Math.atanh(0), 0, 'atanh 0')
                ]);
              }
            `),
        ]);
      });
    });

    /**
     * Coverage: all 24 polyfilled Math functions with undefined.
     * All are now null-safe (return invalid/0/1/32 instead of crashing).
     */
    describe('polyfilled Math functions with undefined/invalid (null-safe)', () => {
      it('Math.min returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.min(x as number, 4), undefined, 'min undefined')]);
              }
            `),
        ]);
      });

      it('Math.max returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.max(x as number, 4), undefined, 'max undefined')]);
              }
            `),
        ]);
      });

      it('Math.pow returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.pow(x as number, 2), undefined, 'pow undefined')]);
              }
            `),
        ]);
      });

      it('Math.round returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.round(x as number), undefined, 'round undefined')]);
              }
            `),
        ]);
      });

      it('Math.ceil returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.ceil(x as number), undefined, 'ceil undefined')]);
              }
            `),
        ]);
      });

      it('Math.floor returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.floor(x as number), undefined, 'floor undefined')]);
              }
            `),
        ]);
      });

      it('Math.asin returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.asin(x as number), 0, 'asin undefined')]);
              }
            `),
        ]);
      });

      it('Math.acos returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.acos(x as number), 0, 'acos undefined')]);
              }
            `),
        ]);
      });

      it('Math.atan2 returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.atan2(x as number, 1), 0, 'atan2 undefined')]);
              }
            `),
        ]);
      });

      it('Math.cbrt returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.cbrt(x as number), 0, 'cbrt undefined')]);
              }
            `),
        ]);
      });

      it('Math.trunc returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.trunc(x as number), undefined, 'trunc undefined')]);
              }
            `),
        ]);
      });

      it('Math.fround returns undefined when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.fround(x as number), undefined, 'fround undefined')]);
              }
            `),
        ]);
      });

      it('Math.imul returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.imul(x as number, 2), 0, 'imul undefined')]);
              }
            `),
        ]);
      });

      it('Math.hypot returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.hypot(x as number, 4), 0, 'hypot undefined')]);
              }
            `),
        ]);
      });

      it('Math.log10 returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.log10(x as number), 0, 'log10 undefined')]);
              }
            `),
        ]);
      });

      it('Math.log2 returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.log2(x as number), 0, 'log2 undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.expm1 returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.expm1(x as number), 0, 'expm1 undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.log1p returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.log1p(x as number), 0, 'log1p undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.clz32 returns 32 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.clz32(x as number), 32, 'clz32 undefined')]);
              }
            `),
        ]);
      });

      it('Math.sinh returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.sinh(x as number), 0, 'sinh undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.cosh returns 1 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.cosh(x as number), 1, 'cosh undefined returns 1')]);
              }
            `),
        ]);
      });

      it('Math.tanh returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.tanh(x as number), 0, 'tanh undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.asinh returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.asinh(x as number), 0, 'asinh undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.acosh returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.acosh(x as number), 0, 'acosh undefined returns 0')]);
              }
            `),
        ]);
      });

      it('Math.atanh returns 0 when given undefined (null-safe)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const x: number | undefined = undefined;
                ht_return([ht_testResult(Math.atanh(x as number), 0, 'atanh undefined returns 0')]);
              }
            `),
        ]);
      });
    });
  });

  describe('operator precedence', async () => {
    it('does not lose brackets', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const a = (1 + 2) - (3 + 4);
              const b = (1 + 2) - 3 + 4;
              const c = (1 + 2);
              const d = (1);
              if ((1 + 2) - (3 + 4) === 4) {
              console.info('ok', (1 + 2) - (3 + 4));
              }
              const v = Math.abs((1 + 2) - (3 + 4));
              ht_return([
                ht_testResult(v, 4, 'abs (1 + 2) - (3 + 4)'),
              ]);
            }
          `),
      ]);
    });

    it('does not lose brackets with multiple operators', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const a = (1 + 2) - (3 + 4) * 5;
              const b = (1 + 2) - 3 + 4 * 5;
              const c = (1 + 2) * (3 + 4);
              const d = (1) * (2);
              const v = Math.abs((1 + 2) - (3 + 4) * 5);

              ht_return([
                ht_testResult(a, -32, '(1 + 2) - (3 + 4) * 5'),
                ht_testResult(b, 20, '(1 + 2) - 3 + 4 * 5'),
                ht_testResult(c, 21, '(1 + 2) * (3 + 4)'),
                ht_testResult(d, 2, '(1) * (2)'),
                ht_testResult(v, 32, 'abs((1 + 2) - (3 + 4) * 5)'),
              ]);
            }
          `),
      ]);
    });
  });

});
