import { describe, it, expect } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Array Method Call expressions', async () => {
  describe('static', async () => {

    it('transpiles isArray', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult(Array.isArray([]), true, '[]'),
                ht_testResult(Array.isArray({}), false, '{}'),
                ht_testResult(Array.isArray(1), false, '1'),
                ht_testResult(Array.isArray(''), false, "''"),
                ht_testResult(Array.isArray(null), false, 'null'),
                ht_testResult(Array.isArray(undefined), false, 'undefined'),
                ht_testResult(Array.isArray(true), false, 'true'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - simple cases', async () => {
      await transpileAndRunBrs([
        //no mapper function usage
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult(Array.from([1, 2, 3]), [1, 2, 3], '[1, 2, 3]'),
                ht_testResult(Array.from('abc'), ['a', 'b', 'c'], "'abc'"),
                ht_testResult(Array.from(20 as any), [], '20'),
              ]);
            }
          `),
      ]);
    });
    it('transpiles from - mapper cases', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const y = 4;
              ht_return([
                ht_testResult(Array.from([1, 2, 3], x => x * y), [4, 8, 12], '[1, 2, 3]'),
                ht_testResult(Array.from([1, 2, 3], x => x * 2), [2, 4, 6], '[1, 2, 3]'),
                ht_testResult(Array.from('abc', x => x + x), ['aa', 'bb', 'cc'], "'abc'"),
                ht_testResult(Array.from(20 as any, x => (x as number) * 2), [], '20'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - array-like with length property', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const itemCount = 5;
              // Test Array.from({ length: N }, (_, i) => ...) pattern
              const items = Array.from({ length: itemCount }, (_, i) => ({
                id: \`item-\${i}\`,
                title: \`Item \${i + 1} - \${'N'.repeat(i % 2 === 0 ? 10 : 5)}\`,
                color: '#ffff00',
              }));
              ht_return([
                ht_testResult(items.length, 5, 'items.length'),
                ht_testResult(items[0].id, 'item-0', 'items[0].id'),
                ht_testResult(items[0].title, 'Item 1 - NNNNNNNNNN', 'items[0].title'),
                ht_testResult(items[1].id, 'item-1', 'items[1].id'),
                ht_testResult(items[1].title, 'Item 2 - NNNNN', 'items[1].title'),
                ht_testResult(items[4].id, 'item-4', 'items[4].id'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - array-like with length property (no mapper)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              // Test Array.from({ length: N }) without mapper
              const arr = Array.from({ length: 3 });
              ht_return([
                ht_testResult(arr.length, 3, 'arr.length'),
                ht_testResult(arr[0], undefined, 'arr[0]'),
                ht_testResult(arr[1], undefined, 'arr[1]'),
                ht_testResult(arr[2], undefined, 'arr[2]'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - Set', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const set = new Set([1, 2, 3]);
              const arr = Array.from(set);
              ht_return([
                ht_testResult(arr.length, 3, 'arr.length'),
                ht_testResult(arr.includes(1), true, 'arr.includes(1)'),
                ht_testResult(arr.includes(2), true, 'arr.includes(2)'),
                ht_testResult(arr.includes(3), true, 'arr.includes(3)'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - Set with mapper', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const set = new Set([1, 2, 3]);
              const arr = Array.from(set, (value, index) => value * 2 + index);
              ht_return([
                ht_testResult(arr.length, 3, 'arr.length'),
                ht_testResult(arr[0], 2, 'arr[0] = 1*2+0'),
                ht_testResult(arr[1], 5, 'arr[1] = 2*2+1'),
                ht_testResult(arr[2], 8, 'arr[2] = 3*2+2'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - Map', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const map = new Map();
              map.set('a', 1);
              map.set('b', 2);
              map.set('c', 3);
              const arr = Array.from(map.values());
              ht_return([
                ht_testResult(arr.length, 3, 'arr.length'),
                ht_testResult(arr.includes(1), true, 'arr.includes(1)'),
                ht_testResult(arr.includes(2), true, 'arr.includes(2)'),
                ht_testResult(arr.includes(3), true, 'arr.includes(3)'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles from - Map with mapper', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const map = new Map();
              map.set('a', 10);
              map.set('b', 20);
              // hs:disable-next-line HS-1163
              const arr = Array.from(map.values(), (value, index) => value + index);
              ht_return([
                ht_testResult(arr.length, 2, 'arr.length'),
                ht_testResult(arr[0], 10, 'arr[0] = 10+0'),
                ht_testResult(arr[1], 21, 'arr[1] = 20+1'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles of', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(Array.of(), [], 'Array.of()'),
              ht_testResult(Array.of(1), [1], 'Array.of(1)'),
              ht_testResult(Array.of(1, 2), [1, 2], 'Array.of(1, 2)'),
              ht_testResult(Array.of(1, 2, 3), [1, 2, 3], 'Array.of(1, 2, 3)'),
              ht_testResult(Array.of(1, 2, 3, 4), [1, 2, 3, 4], 'Array.of(1, 2, 3, 4)'),
              ht_testResult(Array.of(1, 2, 3, 4, 5), [1, 2, 3, 4, 5], 'Array.of(1, 2, 3, 4, 5)'),
              ht_testResult(Array.of('a', 'b'), ['a', 'b'], 'Array.of("a", "b")'),
              ht_testResult(Array.of('a', 'b', 'c', 'd', 'e', 'f'), ['a', 'b', 'c', 'd', 'e', 'f'], 'Array.of("a", "b", "c", "d", "e", "f")'),
              ht_testResult(Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 'Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)'),
            ]);
          }
        `),
      ]);
    });


  });

  describe('instance', async () => {

    describe('sort', async () => {
      it('preserves typed Array.SortBy calls for native Roku execution', async () => {
        const builder = new ProgramBuilder();
        const snippet = `
          // hs:no-module
          interface Array<T> {
            SortBy(fieldName: keyof T & string, flags?: string): void;
          }
          function _main() {
            const items: Array<{ rank: number }> = [{ rank: 2 }, { rank: 1 }];
            items.SortBy('rank', 'r');
            ht_return([]);
          }
        `;

        await builder.runTestFiles([...getBridgeFiles(), new HsTestFile('source/main.ts', snippet)], false);

        expect(builder.program.getDiagnostics().filter((diagnostic) => diagnostic.severity === 1)).toEqual([]);
        const mainHsFile = Object.values(builder.program.files).find(
          (file) => file.srcPath?.endsWith('main.ts') || file.srcPath?.includes('main.ts')
        );
        const brs = mainHsFile?.transpiledCode || '';
        expect(brs).toMatch(/\.SortBy\s*\(\s*"rank"\s*,\s*"r"\s*\)/);
        expect(brs).not.toMatch(/hs_array_SortBy\s*\(/);
      });

      it('simple sorts', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.sort(), [1, 2, 3], 'sort arr'),
                ht_testResult([1,2,3].sort(), [1, 2, 3], 'sort [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('sorts with compare function', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              console.info(" ALIVE " );
              const upDirection = 1;
              const downDirection = -1;
              ht_return([
                ht_testResult(arr.sort((a, b) => a - b), [1, 2, 3], 'sort arr'),
                ht_testResult([1,2,3].sort((a, b) => a - b), [1, 2, 3], 'sort [1,2,3]'),
                ht_testResult([1,2,3].sort((a, b) => a - b * upDirection), [1, 2, 3], 'sort [1,2,3]'),
                ht_testResult([1,2,3].sort((a, b) => a - b * downDirection), [3, 2, 1], 'sort [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('reverse', async () => {
      it('simple reverses', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.reverse(), [2, 1, 3], 'reverse arr'),
                ht_testResult([1,2,3].reverse(), [3, 2, 1], 'reverse [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('splice', async () => {
      it('simple splices', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.splice(1, 2), [1, 2], 'splice arr'),
                ht_testResult([1,2,3].splice(1, 2), [2, 3], 'splice [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('splices with insert', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.splice(1, 2, 4, 5), [1, 2], 'splice arr'),
                ht_testResult([1,2,3].splice(1, 2, 4, 5), [2, 3], 'splice [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('splices with insert and delete', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.splice(1, 2, 4, 5), [1, 2], 'splice arr'),
                ht_testResult([1,2,3].splice(1, 2, 4, 5), [2, 3], 'splice [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });


    describe('push', async () => {

      it('returns the new length and keeps discarded single pushes native', async () => {
        const result = await transpileAndRunBrs([

          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              arr.push(4);
              ht_return([
                ht_testResult(arr, [3, 1, 2, 4], 'push arr'),
                ht_testResult([1,2,3].push(4), 4, 'push array literal'),
              ]);
            }
          `),
        ]);
        expect(result.files.find(file => file.path.endsWith('main.brs')).contents).toContain('arr.push(4)');
      });

      it('returns each length for single, multiple, spread and empty calls', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const xs = [1];
  const a = xs.push(2);
  const b = xs.push(3, 4);
  const c = xs.push(...[5, 6]);
  const d = xs.push();
  xs.push();
  ht_return([a, b, c, d, xs]);
}`)], [2, 4, 6, 6, [1, 2, 3, 4, 5, 6]]);
      });

      it('evaluates receivers and arguments once in order, including nested and discarded calls', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const xs = [0];
  const calls: number[] = [];
  const pick = () => { calls.push(1); return xs; };
  const tap = (n: number) => { calls.push(n); return n; };
  const append = (n: number) => pick().push(tap(n));
  const a = append(2);
  const b = pick().push(xs.push(tap(3)));
  pick().push(tap(4));
  pick().push();
  const c = pick().push(tap(5), ...[tap(6)], tap(7));
  ht_return([a, b, c, xs, calls]);
}`)], [2, 4, 8, [0, 2, 3, 3, 4, 5, 6, 7], [1, 2, 1, 3, 1, 4, 1, 1, 5, 6, 7]]);
      });

      it('keeps custom push methods on the receiver, including optional calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/Stack.ts', `export class Stack { push(n: number) { return n + 40; } }`),
          new HsTestFile('source/main.ts', `// hs:no-module
import { Stack } from './Stack';
function _main() {
  const stack = new Stack();
  const add = (s?: Stack) => s?.push(2);
  ht_return([stack.push(1), add(stack), add() === undefined]);
}`),
        ], [41, 42, true]);
      });

      it('skips push arguments when the optional receiver is absent', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const calls: number[] = [];
  const xs: number[] = [];
  const add = (values?: number[]) => values?.push(calls.push(3));
  const discard = (values?: number[]) => { values?.push(calls.push(4)); };
  const size = (values?: number[]) => values?.push();
  const a = add();
  const b = add(xs);
  discard();
  discard(xs);
  ht_return([a === undefined, b, size() === undefined, size(xs), xs, calls]);
}`)], [true, 1, true, 2, [1, 2], [3, 4]]);
      });

      it('takes the spread snapshot before a later argument mutates the same array', async () => {
        await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const xs = [1, 2];
  const ys = [1, 2];
  const a = xs.push(...xs, xs.push(3));
  const b = ys.push(3, ...ys, 4);
  ht_return([a, xs, b, ys]);
}`)], [6, [1, 2, 3, 1, 2, 3], 6, [1, 2, 3, 1, 2, 4]]);
      });

      it('variadic pushes', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.push(4, 5), 5, 'push arr'),
                ht_testResult([1,2,3].push(4, 5), 5, 'push [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });


    describe('pop', async () => {
      it('simple pops', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.pop(), 2, 'pop arr'),
                ht_testResult([1,2,3].pop(), 3, 'pop [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('shift', async () => {
      it('simple shifts', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.shift(), 3, 'shift arr'),
                ht_testResult([1,2,3].shift(), 1, 'shift [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('unshift', async () => {
      it('simple unshift (single arg)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              arr.unshift(4);
              ht_return([
                ht_testResult(arr, [4, 3, 1, 2], 'unshift arr'),
              ]);
            }
          `),
        ]);
      });

      it('unshift with variadic args', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [7, 8, 9];
              arr.unshift(4, 5, 6);
              ht_return([
                ht_testResult(arr, [4, 5, 6, 7, 8, 9], 'unshift 4,5,6'),
              ]);
            }
          `),
        ]);
      });

      it('unshift returns new length', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [1, 2, 3];
              const len = arr.unshift(4, 5);
              ht_return([
                ht_testResult(arr, [4, 5, 1, 2, 3], 'unshift mutates'),
                ht_testResult(len, 5, 'unshift returns new length'),
              ]);
            }
          `),
        ]);
      });

      it('unshift with spread', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [4, 5, 6];
              arr.unshift(...[1, 2, 3]);
              ht_return([
                ht_testResult(arr, [1, 2, 3, 4, 5, 6], 'unshift spread'),
              ]);
            }
          `),
        ]);
      });
    });


    describe('concat', async () => {
      it('simple concats', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.concat([4, 5]), [3, 1, 2, 4, 5], 'concat arr'),
                ht_testResult([1,2,3].concat([4, 5]), [1, 2, 3, 4, 5], 'concat [1,2,3]'),
                //not supported
                // ht_testResult([1,2,3].concat([4, 5], [6, 7]), [1, 2, 3, 4, 5, 6, 7], 'concat [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('concat with variadic args', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.concat(4, 5), [3, 1, 2, 4, 5], 'concat arr'),
                ht_testResult([1,2,3].concat(4, 5, 6, 7), [1, 2, 3, 4, 5, 6, 7], 'concat [1,2,3]'),
                ht_testResult([1,2,3].concat(4, 5), [1, 2, 3, 4, 5], 'concat [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('slice', async () => {
      it('simple slices', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [3, 1, 2];
              ht_return([
                ht_testResult(arr.slice(1, 2), [1], 'slice arr'),
                ht_testResult([1,2,3].slice(1, 2), [2], 'slice [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('slice with no arguments copies entire array', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [1, 2, 3];
              const copy = arr.slice();
              ht_return([
                ht_testResult(copy, [1, 2, 3], 'slice no args'),
              ]);
            }
          `),
        ]);
      });

      it('slice with only start argument', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const arr = [1, 2, 3, 4, 5];
              ht_return([
                ht_testResult(arr.slice(2), [3, 4, 5], 'slice start only'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('join', async () => {
      it('keeps separator placement and Hosanna coercion for string and mixed arrays', async () => {
        const nativeValues = new HsTestFile('source/nativeValues.brs', `
function hs_boxed_join_values()
    return [box("one"), box("two")]
end function
function hs_join_bytes()
    bytes = CreateObject("roByteArray")
    bytes.fromAsciiString("AB")
    return hs_array_join(bytes, "-")
end function`);
        nativeValues.isPreTranspiled = true;
        await transpileAndRunBrs([
          nativeValues,
          new HsTestFile('source/main.ts', `// hs:no-module
function joins(values: unknown[]) {
  return [values.join(), values.join('::'), values.join('')];
}
declare function hs_boxed_join_values(): string[];
declare function hs_join_bytes(): string;
function _main() {
  const sparse: string[] = [];
  sparse[0] = 'x';
  sparse[3] = 'y';
  const mixed = ['a', '', 'b', -15, false, undefined];
  ht_return([
    ht_testResult(joins([]), ['', '', ''], 'empty'),
    ht_testResult(joins(['one']), ['one', 'one', 'one'], 'singleton'),
    ht_testResult(joins(['', '']), [',', '::', ''], 'empty strings'),
    ht_testResult(joins(['', 'é', '', 'b', '']), [',é,,b,', '::é::::b::', 'éb'], 'strings'),
    ht_testResult(joins(hs_boxed_join_values()), ['one,two', 'one::two', 'onetwo'], 'boxed strings'),
    ht_testResult(hs_join_bytes(), '65-66', 'non-array receiver'),
    ht_testResult(joins(sparse), ['x,null,null,y', 'x::null::null::y', 'xnullnully'], 'sparse'),
    ht_testResult(joins([['a', 1], ['b']]), ['a,1,b', 'a,1::b', 'a,1b'], 'nested'),
    ht_testResult(joins([[], [], '']), [',,', '::::', ''], 'empty after coercion'),
    ht_testResult(joins(mixed), ['a,,b,-15,false,null', 'a::::b::-15::false::null', 'ab-15falsenull'], 'mixed'),
    ht_testResult(joins(['a', 'b', 'c', 4]), ['a,b,c,4', 'a::b::c::4', 'abc4'], 'late number'),
    ht_testResult(mixed, ['a', '', 'b', -15, false, undefined], 'unchanged input')
  ]);
}`),
        ]);
      });

      it('evaluates the receiver and separator once in order before reading the joined values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `// hs:no-module
function receiver(values: string[]) {
  values.push('a');
  return values;
}
function separator(values: string[]) {
  values.push('b');
  return '/';
}
function _main() {
  const values: string[] = [];
  const result = receiver(values).join(separator(values));
  ht_return([ht_testResult(result, 'a/b', 'evaluation order')]);
}`),
        ]);
      });

      it('simple joins', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([3, 1, 2].join(), '3,1,2', 'join arr'),
                ht_testResult([1,2,3].join(' '), '1 2 3', 'join [1,2,3]'),
              ]);
            }
          `),
        ]);
      });
    });

    describe('indexOf', async () => {
      it('simple indexOfs', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = false;
              const b = false;
              ht_return([
                ht_testResult([3, 1, 2].indexOf(1), 1, 'indexOf arr'),
                ht_testResult([1,2,3].indexOf(2), 1, 'indexOf [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('indexOf with fromIndex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([3, 1, 2].indexOf(1, 2), -1, 'indexOf arr'),
                ht_testResult([1,2,3].indexOf(2, 2), -1, 'indexOf [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('indexOf with negative fromIndex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([3, 1, 2].indexOf(1, -1), -1, 'indexOf arr, 1 -1'),
                ht_testResult([1,2,3].indexOf(2, -1), -1, 'indexOf [1,2,3],2  -1'),
                ht_testResult([1,2,3].indexOf(3, -1), 2, 'indexOf [1,2,3], 3 -1'),
              ]);
            }
          `),
        ]);
      });

      it('indexOf with fromIndex greater than length', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([3, 1, 2].indexOf(1, 5), -1, 'indexOf arr'),
                ht_testResult([1,2,3].indexOf(2, 5), -1, 'indexOf [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('with string values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult(['a', 'b', 'c'].indexOf('b'), 1, 'indexOf arr'),
                ht_testResult(['a', 'b', 'c'].indexOf('d'), -1, 'indexOf arr'),
              ]);
            }
          `),
        ]);
      });

      it('with boolean values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([true, false, true].indexOf(true), 0, 'indexOf arr'),
                ht_testResult([true, false, true].indexOf(false), 1, 'indexOf arr'),
              ]);
            }
          `),
        ]);
      });
    });


    describe('lastIndexOf', async () => {
      it('simple lastIndexOfs', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([3, 1, 2, 1].lastIndexOf(1), 3, 'lastIndexOf arr'),
                ht_testResult([1,2,3,2].lastIndexOf(2), 3, 'lastIndexOf [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('lastIndexOf with fromIndex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult([3, 1, 2, 1].lastIndexOf(1, 2), 1, 'lastIndexOf arr'),
                ht_testResult([1,2,3,2].lastIndexOf(2, 2), 1, 'lastIndexOf [1,2,3]'),
              ]);
            }
          `),
        ]);
      });

      it('lastIndexOf with negative fromIndex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2, 1].lastIndexOf(1, -1), 3, 'lastIndexOf arr, 1 -1'),
                  ht_testResult([1,2,3,2].lastIndexOf(2, -1), 3, 'lastIndexOf [1,2,3],2  -1'),
                  ht_testResult([1,2,3,2].lastIndexOf(2, -2), 1, 'lastIndexOf [1,2,3],2  -2'),
                ]);
              }
            `),
        ]);
      });

      it('with string values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(['a', 'b', 'c', 'b'].lastIndexOf('b'), 3, 'lastIndexOf arr'),
                  ht_testResult(['a', 'b', 'c', 'b'].lastIndexOf('d'), -1, 'lastIndexOf arr'),
                ]);
              }
            `),
        ]);
      });

      it('with boolean values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([true, false, true, false].lastIndexOf(true), 2, 'lastIndexOf arr'),
                  ht_testResult([true, false, true, false].lastIndexOf(false), 3, 'lastIndexOf arr'),
                ]);
              }
            `),
        ]);
      });
    });


    describe('includes', async () => {
      it('keeps primitive kinds distinct across offsets, holes and nested iteration', async () => {
        const result = await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const values: (number | string | boolean | undefined)[] = [1, '2', false, '', undefined, 7];
  const sparse: (number | undefined)[] = [];
  sparse[0] = 1;
  sparse[3] = 4;
  const selected: number[] = [];
  const rows = [1, 2, 3];
  for (const row of rows) {
    if (rows.includes(row)) selected.push(row);
  }
  const nan = Number('missing') ?? 0;
  ht_return([
    ht_testResult(([] as number[]).includes(0), false, 'empty array'),
    ht_testResult(values.includes(1), true, 'first'),
    ht_testResult(values.includes(7), true, 'last'),
    ht_testResult(values.includes(1, -99), true, 'clamp before first'),
    ht_testResult(values.includes(1, 1), false, 'skip first'),
    ht_testResult(values.includes(7, -1), true, 'negative start'),
    ht_testResult(values.includes(7, 6), false, 'start at length'),
    ht_testResult(values.includes('1'), false, 'number is not a string'),
    ht_testResult(values.includes(2), false, 'string is not a number'),
    ht_testResult(values.includes(true), false, 'one is not true'),
    ht_testResult(values.includes(0), false, 'false is not zero'),
    ht_testResult(values.includes(''), true, 'empty string'),
    ht_testResult(values.includes(undefined, -2), true, 'explicit undefined'),
    ht_testResult(sparse.includes(undefined), true, 'hole'),
    ht_testResult(sparse.includes(undefined, 3), false, 'past hole'),
    ht_testResult(sparse.includes(4), true, 'after holes'),
    ht_testResult([0].includes(-0), true, 'signed zero'),
    ht_testResult([Number.isNaN(nan), [nan].includes(nan)], [true, true], 'Hosanna NaN representation'),
    ht_testResult(selected, rows, 'nested iteration')
  ]);
}`),
        ]);
        const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
        expect(code).toContain('hs_primitive_includes(rows, row)');
        expect(code).toContain('hs_primitive_includes(values, "1")');
        expect(code).toContain('hs_array_includes(values, 1, 1)');
      });

      it('matches boxed primitives and keeps object and non-array behavior', async () => {
        const nativeValues = new HsTestFile('source/nativeValues.brs', `
function hs_boxed_items()
    return [box(1), box("two"), box(true)]
end function
function hs_include_bytes()
    bytes = CreateObject("roByteArray")
    bytes.fromAsciiString("AB")
    return bytes
end function`);
        nativeValues.isPreTranspiled = true;
        const result = await transpileAndRunBrs([
          nativeValues,
          new HsTestFile('source/main.ts', `// hs:no-module
declare function hs_boxed_items(): (number | string | boolean)[];
declare function hs_include_bytes(): number[];
class RowSelection {
  includes(value: number) { return value === 7; }
}
function _main() {
  const values = hs_boxed_items();
  const row = { _hid: 'a', name: 'row' };
  const mixed = [row, 1, 'two'];
  const selection = new RowSelection();
  const asserted = mixed as unknown as number[];
  const untyped: any[] = [1, 2];
  const unknowns: unknown[] = [1, 2];
  const key: any = 1;
  ht_return([
    ht_testResult(values.includes(1), true, 'boxed number'),
    ht_testResult(values.includes('two'), true, 'boxed string'),
    ht_testResult(values.includes(true), true, 'boxed boolean'),
    ht_testResult(values.includes('Two'), false, 'case-sensitive strings'),
    ht_testResult(mixed.includes(1), true, 'primitive after object'),
    ht_testResult(mixed.includes(row), true, 'same object'),
    ht_testResult(mixed.includes({ _hid: 'b', name: 'row' }), false, 'distinct identity'),
    ht_testResult(asserted.includes(row as unknown as number), true, 'object despite primitive type'),
    ht_testResult(asserted.includes(1), true, 'unexpected object before match'),
    ht_testResult(untyped.includes(1), true, 'any elements'),
    ht_testResult(unknowns.includes(1), true, 'unknown elements'),
    ht_testResult(values.includes(key), true, 'any search value'),
    ht_testResult(hs_include_bytes().includes(66), true, 'byte array fallback'),
    ht_testResult('name'.includes('am'), true, 'substring'),
    ht_testResult(selection.includes(7), true, 'custom method')
  ]);
}`),
        ]);
        const code = result.files.find(f => f.path === 'source/main.brs')?.contents ?? '';
        expect(code).toContain('hs_primitive_includes(asserted, row)');
        expect(code).toContain('hs_primitive_includes(hs_include_bytes(), 66)');
        expect(code).toContain('hs_array_includes(mixed, row)');
        expect(code).toContain('hs_array_includes(untyped, 1)');
        expect(code).toContain('hs_array_includes(unknowns, 1)');
        expect(code).toContain('hs_array_includes(values, key)');
      });

      it('simple includes', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].includes(1), true, 'includes arr'),
                  ht_testResult([1,2,3].includes(2), true, 'includes [1,2,3]'),
                  ht_testResult([1,2,3].includes(4), false, 'includes [1,2,3]'),
                ]);
              }
            `),
        ]);
      });

      it('includes with fromIndex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].includes(1, 2), false, 'includes arr'),
                  ht_testResult([1,2,3].includes(2, 2), false, 'includes [1,2,3]'),
                ]);
              }
            `),
        ]);
      });

      it('includes with negative fromIndex', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].includes(1, -1), false, 'includes arr, 1 -1'),
                  ht_testResult([1,2,3].includes(2, -1), false, 'includes [1,2,3],2  -1'),
                  ht_testResult([1,2,3].includes(3, -1), true, 'includes [1,2,3], 3 -1'),
                ]);
              }
            `),
        ]);
      });

      it('includes with fromIndex greater than length', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].includes(1, 5), false, 'includes arr'),
                  ht_testResult([1,2,3].includes(2, 5), false, 'includes [1,2,3]'),
                ]);
              }
            `),
        ]);
      });

      it('with string values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(['a', 'b', 'c'].includes('b'), true, 'includes arr'),
                  ht_testResult(['a', 'b', 'c'].includes('d'), false, 'includes arr'),
                ]);
              }
            `),
        ]);
      });

      it('with boolean values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([true, false, true].includes(true), true, 'includes arr'),
                  ht_testResult([true, false, true].includes(false), true, 'includes arr'),
                ]);
              }
            `),
        ]);
      });
    });


    describe('find', async () => {
      it('simple finds', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].find(x => x === 1), 1, 'find arr'),
                  ht_testResult([1,2,3].find(x => x === 2), 2, 'find [1,2,3]'),
                  ht_testResult([1,2,3].find(x => x === 4), undefined, 'find [1,2,3]'),
                ]);
              }
            `),
        ]);
      });
    });


    describe('findIndex', async () => {
      it('simple findIndexs', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].findIndex(x => x === 1), 1, 'findIndex arr'),
                  ht_testResult([1,2,3].findIndex(x => x === 2), 1, 'findIndex [1,2,3]'),
                  ht_testResult([1,2,3].findIndex(x => x === 4), -1, 'findIndex [1,2,3]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('findLast', async () => {
      it('simple findLasts', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(([3, 1, 2, 1] as number[]).findLast(x => x === 1), 1, 'findLast arr'),
                  ht_testResult(([1,2,3] as number[]).findLast(x => x === 2), 2, 'findLast [1,2,3]'),
                  ht_testResult(([1,2,3] as number[]).findLast(x => x === 4), undefined, 'findLast [1,2,3]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('findLastIndex', async () => {
      it('simple findLastIndexs', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(([3, 1, 2, 1] as number[]).findLastIndex(x => x === 1), 3, 'findLastIndex arr'),
                  ht_testResult(([1,2,3] as number[]).findLastIndex(x => x === 2), 1, 'findLastIndex [1,2,3]'),
                  ht_testResult(([1,2,3] as number[]).findLastIndex(x => x === 4), -1, 'findLastIndex [1,2,3]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('keys', async () => {
      it('simple keys', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(([1, 2, 3] as number[]).keys(), [0, 1, 2], 'keys [1,2,3]'),
                  ht_testResult(([] as number[]).keys(), [], 'keys []'),
                  ht_testResult((['a', 'b'] as string[]).keys(), [0, 1], 'keys ["a","b"]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('values', async () => {
      it('simple values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(([1, 2, 3] as number[]).values(), [1, 2, 3], 'values [1,2,3]'),
                  ht_testResult(([] as number[]).values(), [], 'values []'),
                  ht_testResult((['a', 'b'] as string[]).values(), ['a', 'b'], 'values ["a","b"]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('reverse', async () => {
      it('simple reverses', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = [3, 1, 2];
                ht_return([
                  ht_testResult(arr.reverse(), [2, 1, 3], 'reverse arr'),
                  ht_testResult([1,2,3].reverse(), [3, 2, 1], 'reverse [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].reverse(), ['c', 'b', 'a'], 'reverse [a,b,c]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('fill', async () => {
      it('fills arrays and mutates the receiver', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = [1, 2, 3];
                const filled = arr.fill(9);
                const partial = [1, 2, 3, 4].fill(7, 1, 3);
                const row = new Array<number | undefined>(3).fill(undefined);
                ht_return([
                  ht_testResult(filled, [9, 9, 9], 'fill return'),
                  ht_testResult(arr, [9, 9, 9], 'fill mutates receiver'),
                  ht_testResult(partial, [1, 7, 7, 4], 'fill range'),
                  ht_testResult(row.length, 3, 'undefined-filled length'),
                  ht_testResult(row[0], undefined, 'undefined-filled value'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('copyWithin', async () => {
      it('copies within arrays and mutates the receiver', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = [1, 2, 3, 4];
                const copied = arr.copyWithin(0, 2);
                const ranged = [1, 2, 3, 4, 5].copyWithin(1, 3, 5);
                ht_return([
                  ht_testResult(copied, [3, 4, 3, 4], 'copyWithin return'),
                  ht_testResult(arr, [3, 4, 3, 4], 'copyWithin mutates receiver'),
                  ht_testResult(ranged, [1, 4, 5, 4, 5], 'copyWithin range'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('reduceRight', async () => {
      it('reduces arrays from right to left', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const numbers = [1, 2, 3];
                const words = ['a', 'b', 'c'];
                ht_return([
                  ht_testResult(numbers.reduceRight((sum, value) => sum + value, 0), 6, 'reduceRight numbers'),
                  ht_testResult(words.reduceRight((result, value) => result + value, ''), 'cba', 'reduceRight order'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('toString', async () => {
      it('stringifies arrays', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([1, 2, 3].toString(), '1,2,3', 'toString numbers'),
                  ht_testResult(['a', 'b', 'c'].toString(), 'a,b,c', 'toString strings'),
                ]);
              }
            `),
        ]);
      });
    });


    describe('map', async () => {
      it('simple maps', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].map(x => x * 2), [6, 2, 4], 'map arr'),
                  ht_testResult([1,2,3].map(x => x * 2), [2, 4, 6], 'map [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].map(x => x + x), ['aa', 'bb', 'cc'], 'map [a,b,c]'),
                ]);
              }
            `),
        ]);
      });

      it('lowers inline map without closure and emits hs_array_map for callback refs when receiver is T[] from indexed access', async () => {
        const builder = new ProgramBuilder();
        const snippet = `
      // hs:no-module
      type FragmentCallbackEntry = string;
      interface IViewFragmentCallbackNameMap {
        onMount?: FragmentCallbackEntry[];
        onUnmount?: FragmentCallbackEntry[];
      }
      function _main() {
        const callbacks: IViewFragmentCallbackNameMap = { onMount: ['a', 'b'] };
        const exclaim = (e: string) => e + '!';
        for (const typeKey in callbacks) {
          const key = typeKey as keyof IViewFragmentCallbackNameMap;
          const entries = callbacks[key];
          if (entries) {
            const inlineMapped = entries.map((e) => e + '!');
            const refMapped = entries.map(exclaim);
            ht_return([
              ht_testResult(inlineMapped[0], 'a!'),
              ht_testResult(refMapped[1], 'b!'),
            ]);
          }
        }
      }
      `;
        await builder.runTestFiles([...getBridgeFiles(), new HsTestFile('source/main.ts', snippet)], false);
        expect(builder.program.getDiagnostics().filter((d) => d.severity === 1).length).toBe(0);
        const mainHsFile = Object.values(builder.program.files).find(
          (f) => f.srcPath?.endsWith('main.ts') || f.srcPath?.includes('main.ts')
        );
        expect(mainHsFile, 'main.ts HsFile should exist').toBeDefined();
        const brs = mainHsFile!.transpiledCode || '';
        expect(brs).toMatch(/hs_array_map\s*\(/);
        expect(brs).not.toMatch(/\.map\s*\(/);
        // Only the explicit `exclaim` arrow allocates a closure; the inline `.map` lowers to a loop.
        expect((brs.match(/hs_function_create\s*\(/g) ?? []).length).toBe(1);
        await transpileAndRunBrs([new HsTestFile('source/main.ts', snippet)], undefined, true);
      });

      it('warns but does not assume array methods for entries from any bag (styleJson.callbacks[key])', async () => {
        const builder = new ProgramBuilder();
        const snippet = `
      // hs:no-module
      function _main() {
        const styleJson: any = { callbacks: { onMount: ['a', 'b'] } };
        const callbacks = styleJson.callbacks;
        if (callbacks) {
          for (const typeKey in callbacks) {
            const key = typeKey as string;
            const entries = callbacks[key];
            if (entries) {
              const mapped = entries.map((e: string) => e + '!');
              ht_return([ht_testResult(mapped[0], 'a!')]);
            }
          }
        }
        ht_return([]);
      }
      `;
        await builder.runTestFiles([...getBridgeFiles(), new HsTestFile('source/main.ts', snippet)], false);
        const diags = builder.program.getDiagnostics().map((d) => d.message);
        expect(diags.some((m) => /PossibleArrayMethodInvocationOnAmiguousType.*map/i.test(m))).toBe(true);
        const mainHsFile = Object.values(builder.program.files).find(
          (f) => f.srcPath?.endsWith('main.ts') || f.srcPath?.includes('main.ts')
        );
        expect(mainHsFile, 'main.ts HsFile should exist').toBeDefined();
        const brs = mainHsFile!.transpiledCode || '';
        expect(brs).not.toMatch(/hs_array_map\s*\(/);
        expect(brs).toMatch(/hs_dynamic_invoke\(\s*entries\s*,\s*"map"/);
        expect(brs).toMatch(/__hs_r\.map\s*\(/);
      });

      it('warns but does not assume array methods for (receiver as any).map', async () => {
        const builder = new ProgramBuilder();
        const snippet = `
      // hs:no-module
      function _main() {
        const foo: number[] = [1, 2, 3];
        const y = (foo as any).map((x: number) => x * 2);
        ht_return([ht_testResult(y[0], 2)]);
      }
      `;
        await builder.runTestFiles([...getBridgeFiles(), new HsTestFile('source/main.ts', snippet)], false);
        const diags = builder.program.getDiagnostics().map((d) => d.message);
        expect(diags.some((m) => /PossibleArrayMethodInvocationOnAmiguousType.*map/i.test(m))).toBe(true);
        const mainHsFile = Object.values(builder.program.files).find(
          (f) => f.srcPath?.endsWith('main.ts') || f.srcPath?.includes('main.ts')
        );
        expect(mainHsFile, 'main.ts HsFile should exist').toBeDefined();
        const brs = mainHsFile!.transpiledCode || '';
        expect(brs).not.toMatch(/hs_array_map\s*\(/);
        expect(brs).toMatch(/hs_dynamic_invoke\(\s*foo\s*,\s*"map"/);
        expect(brs).toMatch(/__hs_r\.map\s*\(/);
      });

      it('nested maps', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].map(x => [x * 2]), [[6], [2], [4]], 'map arr'),
                  ht_testResult([1,2,3].map(x => [x * 2]), [[2], [4], [6]], 'map [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].map(x => [x + x]), [['aa'], ['bb'], ['cc']], 'map [a,b,c]'),
                ]);
              }
            `),
        ]);
      });

      it('works with flatMap, with callback that contains a function call with a map', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult([1, 2, 3].flatMap(x => [x, x + 1].map(y => y * 2)), [2, 4, 4, 6, 6, 8], 'flatMap with map'),
            ht_testResult(['a', 'b'].flatMap(x => [x, x.toUpperCase()].map(y => y + '!')), ['a!', 'A!', 'b!', 'B!'], 'flatMap with strings'),
          ]);
        }
      `
          ),
        ]);
      });

      it('transpiles flatMap inside array spread, containing a nested map call', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
      function Label(props) {
        // hs:disable-next-line HS-1163
        return "Label:" + props.text;
      }

      function Button(props) {
        // hs:disable-next-line HS-1163
        return "Button:" + props.text;
      }

      function GridGroup(buttons: any[]) {
        return "Grid:" + buttons.join("|");
      }

      function Group(children: any[]) {
        return "Group:" + children.join(" + ");
      }

      function _main() {
        const viewData = [
          {
            title: "Section A",
            buttons: [
              { label: "Hello" },
              { label: "World" },
            ]
          },
          {
            title: "Section B",
            buttons: [
              { label: "Goodbye" }
            ]
          }
        ];

        const result = Group([
          ...viewData.flatMap(section => [
            Label({ text: section.title }),
            GridGroup(section.buttons.map(button => Button({ text: button.label })))
          ])
        ]);

        ht_return([
          ht_testResult(result,
            "Group:Label:Section A + Grid:Button:Hello|Button:World + Label:Section B + Grid:Button:Goodbye",
            "flatMap inside Group() with nested map in GridGroup()"
          )
        ]);
      }
      `
          ),
        ]);
      });


      //END of map
    });

    describe('filter', async () => {
      it('simple filters', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].filter(x => x > 1), [3, 2], 'filter arr'),
                  ht_testResult([1,2,3].filter(x => x > 1), [2, 3], 'filter [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].filter(x => x === 'b'), ['b'], 'filter [a,b,c]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('forEach', async () => {
      it('forEach with object and () => {} function', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                let obj = {sum: 0};
                [3, 1, 2].forEach(x => {
                  obj.sum = obj.sum + x;
                  });

                //note we cannot mutate simple values, like sum
                // [3, 1, 2].forEach(x => sum = sum + x);
                // [3, 1, 2].forEach(x => obj.sum += x);
                // [3, 1, 2].forEach(x => obj.sum = obj.sum + x);
                ht_return([
                  ht_testResult(obj.sum, 6, 'forEach arr'),
                ]);
              }
            `),
        ]);
      });
      it('forEach with object and () => {} function += operator', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                let obj = {sum: 0};
                [3, 1, 2].forEach(x => {
                  obj.sum += x;
                  });
                ht_return([
                  ht_testResult(obj.sum, 6, 'forEach arr'),
                ]);
              }
            `),
        ]);
      });

      it('forEach with object and () => {} function ++ operator', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                let obj = {sum: 0};
                [3, 1, 2].forEach(x => {
                  obj.sum ++;
                  });
                ht_return([
                  ht_testResult(obj.sum, 3, 'forEach arr'),
                ]);
              }
            `),
        ]);
      });
      it('forEach with object and () => expresion', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                let obj = {sum: 0};
                [3, 1, 2].forEach(x => obj.sum += x);
                ht_return([
                  ht_testResult(obj.sum, 6, 'forEach arr'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('reduce', async () => {
      it('simple reduces', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].reduce((acc, x) => acc + x, 0), 6, 'reduce arr'),
                  ht_testResult([1,2,3].reduce((acc, x) => acc + x, 0), 6, 'reduce [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].reduce((acc, x) => acc + x, ''), 'abc', 'reduce [a,b,c]'),
                ]);
              }
            `),
        ]);
      });
    });


    describe('every', async () => {
      it('simple everys', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].every(x => x > 1), false, 'every arr'),
                  ht_testResult([1,2,3].every(x => x > 1), false, 'every [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].every(x => x === 'b'), false, 'every [a,b,c]'),
                ]);
              }
            `),
        ]);
      });
    });

    describe('some', async () => {
      it('simple somes', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([3, 1, 2].some(x => x > 1), true, 'some arr'),
                  ht_testResult([1,2,3].some(x => x > 1), true, 'some [1,2,3]'),
                  ht_testResult(['a', 'b', 'c'].some(x => x === 'b'), true, 'some [a,b,c]'),
                ]);
              }
            `),
        ]);
      });

      it('can access an object method (function property) inside array.some callback', async () => {
        await transpileAndRunBrs([
          new HsTestFile(
            'source/main.ts',
            `// hs:no-module
            function _main() {
              const obj: any = {
                value: 2
              };
              // hs:disable-next-line HS-1163
              obj.getValue = () => {
                // hs:disable-next-line HS-1163
                return obj.value;
              };
              const o2 = obj as { value: number, getValue: () => number };

              const arr = [1, 2, 3];
              let result = false;

              result = arr.some(x => x === o2.getValue());

              ht_return([
                ht_testResult(result, true)
              ]);
            }
            `
          )
        ]);
      });
    });

    describe('flat', async () => {
      it('simple flats', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([[3, 1], [2]].flat(), [3, 1, 2], 'flat arr'),
                  ht_testResult([[1,2], [3]].flat(), [1, 2, 3], 'flat [1,2,3]'),
                  ht_testResult([['a', 'b'], ['c']].flat(), ['a', 'b', 'c'], 'flat [a,b,c]'),
                ]);
              }
            `),
        ]));
    });

    describe('flatMap', async () => {
      it('simple flatMaps', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult([[3, 1], [2]].flatMap(x => x), [3, 1, 2], 'flatMap arr'),
                  ht_testResult([[1,2], [3]].flatMap(x => x), [1, 2, 3], 'flatMap [1,2,3]'),
                  ht_testResult([['a', 'b'], ['c']].flatMap(x => x), ['a', 'b', 'c'], 'flatMap [a,b,c]'),
                ]);
              }
            `),
        ]));
    });

    //END OF INSTANCE
  });

  describe('handles conditional?.operation', async () => {
    it('simple conditional?.operation', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const arr: number[] | undefined = undefined;
              ht_return([
                ht_testResult(arr?.sort(), undefined, 'conditional?.operation arr'),
              ]);
            }
          `),
      ]);
    });
  });


  describe('handles vague data expressions', async () => {


    it('does not warn if an interface has the member', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          import { INavController, View } from './api';
      // hs:no-module

      function _main() {
        const view = new View();
        view.getNavController().pop();
        view.getNavController().push(view);

        ht_return([
          ht_testResult(true, true)
        ]);
      }

    `),
        new HsTestFile('source/api.ts', `
          export interface INavController {
            push(view: View): void;
            pop(): void;
          }
            class NavController implements INavController {
              push(view: View): void {
                console.info("push");
              }
              pop(): void {
                console.info("pop");
              }
            }
            export class View {
              getNavController(): INavController {
                return new NavController();
              }
            }
            `),
      ]);
    });

    it('does not warn if an extended interface has the member in the parent interface (i.e. ISpecialNavController extending INavController)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          import { INavController, View } from './api';
      // hs:no-module

      function _main() {
        const view = new View();
        view.getNavController().pop();
        view.getNavController().push(view);

        ht_return([
          ht_testResult(true, true)
        ]);
      }

    `),
        new HsTestFile('source/api.ts', `
          export interface INavController {
            push(view: View): void;
            pop(): void;
          }
            class NavController implements INavController {
              push(view: View): void {
                console.info("push");
              }
              pop(): void {
                console.info("pop");
              }
            }
            export class View {
              getNavController(): INavController {
                return new NavController();
              }
            }
            `),
      ]);
    });

    it('does not warn if a class NavController has the method no interfaces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          import { NavController, View } from './api';
      // hs:no-module

      function _main() {
        const view = new View();
        view.getNavController().pop();
        view.getNavController().push(view);

        ht_return([
          ht_testResult(true, true)
        ]);
      }

    `),
        new HsTestFile('source/api.ts', `
            export class NavController {
              push(view: View): void {
                console.info("push");
              }
              pop(): void {
                console.info("pop");
              }
            }
            export class View {
              getNavController(): NavController {
                return new NavController();
              }
            }
            `),
      ]);
    });

    it('does not warn if a class SpecialNavController has the method in the NavController superclass no interfaces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          import { View } from './api';
      // hs:no-module

      function _main() {
        const view = new View();
        view.getNavController().pop();
        view.getNavController().push(view);

        ht_return([
          ht_testResult(true, true)
        ]);
      }

    `),
        new HsTestFile('source/api.ts', `
            export class NavController {
              push(view: View): void {
                console.info("push");
              }
              pop(): void {
                console.info("pop");
              }
            }
           export class SpecialNavController extends NavController {
          }
            export class View {
              getNavController(): SpecialNavController {
                return new SpecialNavController();
              }
            }
            `),
      ]);
    });

    it('Warns if array functions are found; but type is unclear', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `

      // hs:no-module

      function _main() {
        const rows: any[] = [
          {
            title: "Row 1",
            items: [
              { imageUri: "uri1" },
              { imageUri: "uri2" }
            ]
          },
          {
            title: "Row 2",
            items: [
              { imageUri: "uri3" }
            ]
          }
        ];

        const res: string[] = [];

        rows.map((row) => {
          row.items.map((item) => {
            res.push(item.imageUri);
          });
        });

        ht_return([
          ht_testResult(res, ["uri1", "uri2", "uri3"])
        ]);
      }

    `)
      ], /PossibleArrayMethodInvocationOnAmiguousType.*/);
    });

    it('preserves inner .map call on row.items inside nested map, when correct type info is provided', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `

      // hs:no-module

      function _main() {
        const rows = [
          {
            title: "Row 1",
            items: [
              { imageUri: "uri1" },
              { imageUri: "uri2" }
            ]
          },
          {
            title: "Row 2",
            items: [
              { imageUri: "uri3" }
            ]
          }
        ] as any[];

        const res: string[] = [];

        rows.map((row) => {
          row.items.map((item) => {
            res.push(item.imageUri);
          });
        });

        ht_return([
          ht_testResult(res, ["uri1", "uri2", "uri3"])
        ]);
      }

    `)
      ], /PossibleArrayMethodInvocationOnAmiguousType.*/);
    });



    describe('False positive: PossibleArrayMethodInvocationOnAmiguousType', async () => {
      it('does not warn on toString() calls for timer IDs', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let counter = 0;
        console.info(counter?.toString());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // number.toString
      it('does not warn on number.toString()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let counter = 0;
        console.info(counter.toString());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // number.valueOf
      it('does not warn on number.valueOf()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let counter = 0;
        console.info(counter.valueOf());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.slice
      it('does not warn on string.slice()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.slice(1));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });
      it('does not warn for hasOwnProperty()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = { o: 'hello'};
        const a = text.hasOwnProperty('foo');
        // console.info(text.hasOwnProperty('foo'));
        ht_return([
          ht_testResult(a, false)
        ]);
      }
    `)
        ]);
      });

      // string.concat
      it('does not warn on string.concat()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.concat(' world'));
        console.info(text.concat(' world', ' again'));
        console.info(text.concat(' world', ' again', '!'));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.includes
      it('does not warn on string.includes()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.includes('e'));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.indexOf
      it('does not warn on string.indexOf()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.indexOf('e'));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.lastIndexOf
      it('does not warn on string.lastIndexOf()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.lastIndexOf('l'));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.replace
      it('does not warn on string.replace()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.replace('e', 'a'));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.split
      it('does not warn on string.split()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.split(''));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.substring
      it('does not warn on string.substring()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.substring(1, 3));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // string.toString
      it('does not warn on string.toString()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let text = 'hello';
        console.info(text.toString());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // boolean.toString
      it('does not warn on boolean.toString()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let flag = true;
        console.info(flag.toString());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      // object.toString
      it('does not warn on object.toString()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let obj = {};
        console.info(obj.toString());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      it('does not warn on static functoin Object.entries', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
      // hs:no-module

      function _main() {
        let obj = {};
        console.info(Object.entries(obj));
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `)
        ]);
      });

      it('does not warn on class method with name map', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts', `
            import { Mapper } from './Mapper';
      // hs:no-module

      function _main() {
        let obj = new Mapper();
        console.info(obj.map());
        ht_return([
          ht_testResult(true, true)
        ]);
      }
    `),
          new HsTestFile('source/Mapper.ts', `
      export class Mapper {
        map() {
          return 'hello';
          }
          }
          `)
        ],
        );
      });

      //END of false positive
    });



  })

  //END OF ARRAY METHOD CALL EXPRESSIONS
});
