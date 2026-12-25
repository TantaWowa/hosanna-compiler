import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('string and array indexed reads', () => {
  it('uses the new receiver after an assignment and after conditional control flow rejoins', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
type Value = number[] | string;
function read(x: Value, y: Value) {
  if (Array.isArray(x)) {
    x = y;
    return x[0];
  }
  x = y;
  return x[0];
}
function change(x: Value, y: Value, replace: boolean) {
  if (replace) x = y;
  return [x[0], x.length];
}
function _main() {
  ht_return([
    read([7], [7]), read([1], 'ok'), read('hi', [5]), read('hi', 'yo'),
    change([1], 'ok', true), change([1], 'ok', false), change('hi', [5], true), change('hi', [5], false)
  ]);
}`)], [7, 'o', 5, 'y', ['o', 2], [1, 1], [5, 1], ['h', 2]]);
  });

  it('evaluates the receiver and index once in order and returns undefined for missing elements', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function read(value: string | readonly number[], position: number) {
  const events: string[] = [];
  const receiver = () => { events.push('receiver'); return value; };
  const index = () => { events.push('index'); return position; };
  const result = receiver()[index()];
  return [result === undefined, events.join(',')];
}
function _main() {
  ht_return([
    read('hi', 1), read([0], 0), read('', 0), read([], 0),
    read('hi', 2), read([1], 1), read('hi', -1), read([1], -1)
  ]);
}`)], [false, false, true, true, true, true, true, true].map(missing => [missing, 'receiver,index']));
  });

  it('only evaluates a computed optional key when its receiver exists', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function read(value: string | [number] | undefined) {
  const events: number[] = [];
  const key = () => { events.push(1); return 0; };
  const found = value?.[key()];
  return [found === undefined, events.length];
}
function _main() { ht_return([read(undefined), read('x'), read([0])]); }`)], [[true, 0], [false, 1], [false, 1]]);
  });

  it('uses ordinary property keys for generic string and array receivers', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function read<T extends string | string[]>(value: T, position: number) {
  return [value['0'], value['length'], value[position] === undefined];
}
function _main() { ht_return([read(['hello'], 0.5), read('hi', 1.5)]); }`)], [['hello', 1, true], ['h', 2, true]]);
  });

  it('maps both operands and the next statement, sharing one helper per file', async () => {
    const file = new HsTestFile('source/main.ts', `export function read(items: number[] | string, key: number) {
  const first = items[key];
  return [first, items[0]];
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const code = file.hsFile.transpiledCode;
      expect(code.match(/function __hs_index_/g)).toHaveLength(1);
      const lines = code.split('\n');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        for (const [call, token, line, column] of [
          ['(items, key)', 'items', 2, 16], ['(items, key)', 'key', 2, 22], ['(items, 0)', 'items', 3, 17],
        ] as const) {
          const row = lines.findIndex(text => text.includes(call) && text.includes('__hs_index_'));
          expect(row, code).toBeGreaterThan(-1);
          const point = { line: row + 1, column: lines[row].indexOf(token) };
          expect(map.originalPositionFor(point)).toMatchObject({ line, column });
        }
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('keeps direct array and string reads under unmodified guards', async () => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function read(x: number[] | string) {
  if (Array.isArray(x)) return x[0];
  return x[0];
}
function _main() { ht_return([read([7]), read('ok')]); }`)], [7, 'o']);
    const brs = suite.files.find(file => file.path.endsWith('main.brs')).contents;
    expect(brs).toContain('return x[0]');
    expect(brs).toContain('return x.mid(0, 1)');
    expect(brs).not.toContain('__hs_index_');
  });
});
