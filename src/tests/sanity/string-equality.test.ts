import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('direct string comparisons', () => {
  it('sanity: compares typeof results and guarded strings directly in either order', async () => {
    const values = ['start', 'Start', '', 0, false, undefined];
    const expected = values.map(value => [
      typeof value === 'string', 'string' === typeof value,
      typeof value !== 'string', 'string' !== typeof value,
      ...(typeof value === 'string' ? [value === 'start', 'start' !== value] : []),
    ]);
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      type Style = string | number | boolean | undefined;
      function inspectStyle(value: Style, resolved: string) {
        const result = [
          typeof value === 'string', 'string' === typeof value,
          typeof value !== 'string', 'string' !== typeof value,
        ];
        if (typeof value === 'string') {
          result.push(value === resolved);
          result.push(resolved !== value);
        }
        return result;
      }
      function _main() {
        const values: Style[] = ['start', 'Start', '', 0, false, undefined];
        const rows: boolean[][] = [];
        for (const value of values) rows.push(inspectStyle(value, 'start'));
        ht_return([ht_testResult(rows, ${JSON.stringify(expected)})]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code.match(/getInterface\(value, "ifStringOps"\) <> invalid/g)).toHaveLength(3);
    expect(code.match(/getInterface\(value, "ifStringOps"\) = invalid/g)).toHaveLength(2);
    expect(code).not.toContain('hs_typeof(value)');
    expect(code).toContain('value = resolved');
    expect(code).toContain('resolved <> value');
    expect(code).not.toContain('hs_equal(');
  });

  it('sanity: evaluates effectful string guards exactly once and leaves other typeof uses intact', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function read(log: number[], n: number): unknown {
        log.push(n);
        return n === 1 ? 'ok' : false;
      }
      function label(value: unknown) {
        return typeof value;
      }
      function _main() {
        const log: number[] = [];
        const isText = typeof read(log, 1) === 'string';
        const notText = 'string' !== typeof read(log, 2);
        ht_return([
          ht_testResult([isText, notText], [true, true]),
          ht_testResult(log, [1, 2]),
          ht_testResult(label(false), 'boolean'),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('getInterface(read(log, 1), "ifStringOps") <> invalid');
    expect(code).toContain('getInterface(read(log, 2), "ifStringOps") = invalid');
    expect(code).toContain('return hs_typeof(value)');
  });

  it('sanity: evaluates operands once in order and keeps unproven comparisons safe', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function readValue(log: number[], n: number): string | undefined {
        log.push(n);
        return undefined;
      }
      function readTag(log: number[], n: number): string {
        log.push(n);
        return 'undefined';
      }
      function compare(value: any, mixed: string | number, tag?: string) {
        return [typeof value === 'number', 'string' !== typeof tag,
          typeof value === tag, value === '0', mixed !== '0'];
      }
      function _main() {
        const log: number[] = [];
        const a = typeof readValue(log, 1) === readTag(log, 2);
        const b = readTag(log, 3) !== typeof readValue(log, 4);
        ht_return([
          ht_testResult([a, b], [true, false]),
          ht_testResult(log, [1, 2, 3, 4]),
          ht_testResult(compare(0, 0), [true, true, false, false, true]),
          ht_testResult(compare('0', '0', 'string'), [false, false, true, true, false]),
        ]);
      }
    `);
    await transpileAndRunBrs([file], undefined, true, undefined, false, {
      transpileOptions: { strictObjectEquality: true },
    });
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('hs_typeof(value) = "number"');
    expect(code).toContain('getInterface(tag, "ifStringOps") = invalid');
    expect(code).toContain('hs_strict_equal(hs_typeof(value), tag)');
    expect(code).toContain('hs_strict_equal(value, "0")');
    expect(code).toContain('not hs_strict_equal(mixed, "0")');
    expect(code).toContain('hs_typeof(readValue(log, 1)) = readTag(log, 2)');
    expect(code).toContain('readTag(log, 3) <> hs_typeof(readValue(log, 4))');
  });

  it('sanity: narrows only the guarded binding on the branch that proves it is a string', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function branch(value: string | number | string[] | undefined, tag: string) {
        const positive = typeof value === 'string' && value === 'start';
        const inverted = 'string' !== typeof value || 'start' !== value;
        const conditional = typeof value !== 'string' ? false : value === 'end';
        return [positive, inverted, conditional, typeof value === tag, tag !== typeof value];
      }
      function unproven(value: string | undefined, second?: string) {
        if (typeof value === 'string') {
          const other = second === 'start';
          value = second;
          return [other, value !== 'start'];
        }
        return [false, value === 'start'];
      }
      function sameName(value?: string) {
        if (typeof value === 'string') {
          const value: string | undefined = undefined;
          return value === 'start';
        }
        return false;
      }
      function comparePair(a?: string, b?: string) {
        const match = typeof a === 'string' && typeof b === 'string' && a === b;
        const different = typeof a !== 'string' || typeof b !== 'string' ? false : b !== a;
        const either = typeof a === 'string' || typeof b === 'string' ? a === b : false;
        return [match, different, either];
      }
      function _main() {
        ht_return([
          ht_testResult(branch('start', 'string'), [true, false, false, true, false]),
          ht_testResult(branch('end', 'string'), [false, true, true, true, false]),
          ht_testResult(branch(0, 'number'), [false, true, false, true, false]),
          ht_testResult(branch(['start'], 'object'), [false, true, false, true, false]),
          ht_testResult(branch(undefined, 'string'), [false, true, false, false, true]),
          ht_testResult(unproven('start'), [false, true]),
          ht_testResult(unproven(undefined), [false, false]),
          ht_testResult(sameName('start'), false),
          ht_testResult(comparePair('start', 'start'), [true, false, true]),
          ht_testResult(comparePair('Start', 'start'), [false, true, false]),
          ht_testResult(comparePair('start'), [false, false, false]),
          ht_testResult(comparePair(), [false, false, false]),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('getInterface(value, "ifStringOps") <> invalid and value = "start"');
    expect(code).toContain('getInterface(value, "ifStringOps") = invalid or "start" <> value');
    expect(code).toContain('value = "end"');
    expect(code).toContain('hs_typeof(value) = tag');
    expect(code).toContain('tag <> hs_typeof(value)');
    expect(code).toContain('hs_equal(second, "start")');
    expect(code).toContain('not hs_equal(value, "start")');
    expect(code).toContain('return hs_equal(value, "start")');
    expect(code).toContain('and a = b');
    expect(code).toContain('b <> a');
    expect(code).toContain('hs_equal(a, b)');
  });

  it('sanity: protects native type checks from local names and accepts optional reads', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function inspect(GetInterface: number, item?: { text?: string }) {
        return [GetInterface, typeof item?.text === 'string'];
      }
      function _main() {
        ht_return([
          ht_testResult(inspect(1, { text: '' }), [1, true]),
          ht_testResult(inspect(2), [2, false]),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode).toContain('getInterface(item?.text, "ifStringOps") <> invalid');
  });
});
