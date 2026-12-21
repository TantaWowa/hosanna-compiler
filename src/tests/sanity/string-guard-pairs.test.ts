import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('complementary string guards', () => {
  it('sanity: tests each stable local once, in either order, without losing narrowing', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      type Style = string | number | boolean | undefined;
      function score(value: Style, target: string) {
        let result = 0;
        if (typeof value === 'string') {
          if (value === target) result += 1;
          if (target !== value) result += 2;
        }
        if ('string' !== typeof value) result += 4;
        return result;
      }
      function reverse(input?: Style) {
        const item = input;
        let result = 0;
        if ('string' !== typeof item) result += 1;
        if (typeof item === 'string') {
          if (item === '') result += 2;
          result += 4;
        }
        return result;
      }
      function _main() {
        ht_return([
          ht_testResult([score('start', 'start'), score('Start', 'start'), score('', 'start')], [1, 2, 2]),
          ht_testResult([score(false, ''), score(0, ''), score(undefined, '')], [4, 4, 4]),
          ht_testResult([reverse(), reverse(false), reverse(''), reverse('ok')], [1, 1, 6, 4]),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    const code = file.hsFile.transpiledCode;
    expect(code.match(/getInterface\(\w+, "ifStringOps"\)/g)).toEqual([
      'getInterface(value, "ifStringOps")', 'getInterface(item, "ifStringOps")',
    ]);
    expect(code).toContain('if getInterface(item, "ifStringOps") = invalid');
    expect(code.match(/^\s*else\s*$/gm)).toHaveLength(2);
    expect(code).toContain('value = target');
    expect(code).toContain('item = ""');
    expect(code).not.toContain('hs_equal(');
  });

  it('sanity: retests after direct, captured and native writes and repeated dynamic reads', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function direct(value: string | number) {
        if (typeof value === 'string') value = 0;
        if (typeof value !== 'string') return true;
        return false;
      }
      function asserted(value: string | number) {
        if (typeof value === 'string') (value as any) = 0;
        if (typeof value !== 'string') return true;
        return false;
      }
      function captured(value: string | number) {
        const write = () => { value = 'new'; };
        if (typeof value !== 'string') write();
        if (typeof value === 'string') return true;
        return false;
      }
      function nativeWrite(value: string | number) {
        if (typeof value === 'string') {
          hs_native_roku("value = 1");
        }
        if (typeof value !== 'string') return true;
        return false;
      }
      function read(log: number[]) {
        log.push(1);
        return log.length === 1 ? 'ok' : 0;
      }
      function _main() {
        const log: number[] = [];
        const values: (string | number)[] = ['ok'];
        let count = 0;
        if (typeof read(log) === 'string') count += 1;
        if (typeof read(log) !== 'string') count += 2;
        if (typeof values[0] === 'string') values[0] = 0;
        if (typeof values[0] !== 'string') count += 4;
        ht_return([
          ht_testResult([direct('ok'), asserted('ok'), captured(1), nativeWrite('ok')], [true, true, true, true]),
          ht_testResult([log.length, count], [2, 7]),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode.match(/"ifStringOps"/g)).toHaveLength(12);
  });

  it('sanity: consumes each guard once in a run of tests inside a loop', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function inspect(values: (string | number)[]) {
        let score = 0;
        for (const item of values) {
          if (typeof item === 'string') score += 1;
          if (typeof item !== 'string') score += 2;
          if (typeof item === 'string') score += 4;
          if (typeof item !== 'string') continue;
          if (typeof item === 'string') score += 8;
        }
        return score;
      }
      function _main() {
        ht_return([ht_testResult(inspect(['ok', 0, '']), 28)]);
      }
    `);
    await transpileAndRunBrs([file], undefined, true, undefined, false, {
      transpileOptions: { enableAsyncAwait: true, includeComments: true, strictObjectEquality: true },
    });
    expect(file.hsFile.transpiledCode.match(/"ifStringOps"/g)).toHaveLength(3);
  });

  it('sanity: preserves separate tests across suspension, shadowing and closure boundaries', async () => {
    const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      import { HsPromise } from './promises';
      async function suspended(value: unknown) {
        let score = 0;
        if (typeof value === 'string') {
          const add = await 1;
          score += add;
        }
        if (typeof value !== 'string') score += 2;
        return score;
      }
      function shadow(value: unknown) {
        let score = 0;
        if (typeof value === 'string') {
          const value = 'inner';
          score += value.length;
        }
        if (typeof value !== 'string') score += 2;
        return score;
      }
      function outer(value: unknown) {
        const run = () => {
          let score = 0;
          if (typeof value === 'string') score += 1;
          if (typeof value !== 'string') score += 2;
          return score;
        };
        return run();
      }
      function _main() {
        const out = { a: 0, b: 0 };
        suspended('x').then(v => { out.a = v; });
        suspended(0).then(v => { out.b = v; });
        ht_asyncDrain();
        ht_return([
          ht_testResult([out.a, out.b], [1, 2]),
          ht_testResult([shadow('x'), shadow(0), outer('x'), outer(0)], [5, 2, 1, 2]),
        ]);
      }
    `);
    await transpileAndRunBrs([new HsTestFile('source/promises.ts', promises), file], undefined, true, undefined, false, {
      transpileOptions: { enableAsyncAwait: true },
    });
    expect(file.hsFile.transpiledCode.match(/"ifStringOps"/g)).toHaveLength(6);
  });

  it('sanity: requires adjacent, complete opposite tests of the same binding', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function inspect(a: unknown, b: unknown, enabled: boolean) {
        let score = 0;
        if (typeof a === 'string' && enabled) score += 1;
        if (typeof a !== 'string') score += 2;
        if (typeof b === 'string') score += 4;
        if (typeof b === 'string') score += 8;
        if (typeof b !== 'string') score += 16;
        else score += 32;
        if (typeof a === 'string') score += 64;
        score += 128;
        if (typeof a !== 'string') score += 256;
        // hs:exclude-from-platform roku
        if (typeof a === 'string') score += 512;
        return score;
      }
      function _main() {
        ht_return([
          ht_testResult(inspect('ok', 'ok', false), 236),
          ht_testResult(inspect(0, 0, true), 402),
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode.match(/"ifStringOps"/g)).toHaveLength(7);
  });
});
