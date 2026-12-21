import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: string replacement callbacks', () => {
  it('does not call a regex replacement when the input has no match', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function _main() {
          const calls: string[] = [];
          const result = 'clear'.replace(/\{(\d)\}/g, (match, digit) => {
            calls.push(digit);
            return match;
          });
          ht_return([ht_testResult(result, 'clear'), ht_testResult(calls, [])]);
        }
      `),
    ]);
  });

  it('passes captures, the original offset and input to a single replacement', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function _main() {
          const calls: unknown[][] = [];
          const result = 'client1 client2'.replace(/client(\d)/, (match, digit, offset, input) => {
            calls.push([match, digit, offset, input]);
            return '$&$1';
          });
          ht_return([
            ht_testResult(result, '$&$1 client2', 'callback output is literal'),
            ht_testResult(calls, [['client1', '1', 0, 'client1 client2']], 'only the first match invokes the callback'),
          ]);
        }
      `),
    ]);
  });

  it('captures rest arguments when a global replacement resolves template fields', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function _main() {
          const resolve = (...args: string[]) => {
            const consumed = new Set<number>();
            const target = 'client/{1}/{0}/{1}'.replace(/\{(\d)\}/g, (_match, digit: string) => {
              const position = '0123456789'.indexOf(digit);
              consumed.add(position);
              return args[position];
            });
            return { target, remaining: args.filter((_value, index) => !consumed.has(index)) };
          };
          const result = resolve('one', 'two', 'three');
          ht_return([
            ht_testResult(result.target, 'client/two/one/two'),
            ht_testResult(result.remaining, ['three']),
          ]);
        }
      `),
    ]);
  });

  it('keeps global replacement offsets and captures tied to the original input', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function _main() {
          const calls: unknown[][] = [];
          const result = 'a1 b22 c3'.replace(/([a-z])(\d+)/g, (match, letter, digits, offset, input) => {
            calls.push([match, letter, digits, offset, input]);
            // hs:disable-next-line HS-1163
            return letter.toUpperCase();
          });
          ht_return([
            ht_testResult(result, 'A B C'),
            ht_testResult(calls, [['a1', 'a', '1', 0, 'a1 b22 c3'], ['b22', 'b', '22', 3, 'a1 b22 c3'], ['c3', 'c', '3', 7, 'a1 b22 c3']]),
          ]);
        }
      `),
    ]);
  });

  it('supports string searches, empty searches and named callbacks', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function replacement(match: string, offset: number, input: string): string {
          return '[' + match + ':' + offset + ':' + input + ']';
        }
        function _main() {
          ht_return([
            ht_testResult('a-b-b'.replace('b', replacement), 'a-[b:2:a-b-b]-b'),
            ht_testResult('ab'.replace('', replacement), '[:0:ab]ab'),
            ht_testResult('a-a'.replaceAll('a', () => 'aa'), 'aa-aa'),
            ht_testResult('ab'.replaceAll('', (_match, offset) => String(offset)), '0a1b2'),
          ]);
        }
      `),
    ]);
  });

  it('preserves anchors and advances after zero-length global matches', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function _main() {
          const offsets: number[] = [];
          const result = 'aba'.replace(/(?=a)|$/g, (_match, offset) => {
            offsets.push(offset);
            return '-';
          });
          ht_return([
            ht_testResult(result, '-ab-a-'),
            ht_testResult(offsets, [0, 2, 3]),
            ht_testResult('xx'.replace(/x$/, (_match, offset) => String(offset)), 'x1'),
          ]);
        }
      `),
    ]);
  });

  it('keeps marker-like input and long original strings intact', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', String.raw`// hs:no-module
        function _main() {
          const marker = String.fromCharCode(1) + String.fromCharCode(2);
          const text = marker + 'x' + String.fromCharCode(1) + 'x' + String.fromCharCode(2);
          const long = 'a'.repeat(65536) + 'b';
          ht_return([
            ht_testResult(text.replace(/x/g, () => '\\$&$1') === marker + '\\$&$1' + String.fromCharCode(1) + '\\$&$1' + String.fromCharCode(2), true),
            ht_testResult(long.replace(/^a/, () => 'c') === 'c' + long.slice(1), true),
          ]);
        }
      `),
    ]);
  });
});
