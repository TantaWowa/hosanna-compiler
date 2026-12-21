import { readFileSync } from 'fs';
import path from 'path';
import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const defaults = `// hs:no-module
function pick(labels: string[], index: number, spare: string) {
  const title = labels[index] ||
    spare ||
    'empty';
  return title;
}
function selectValue(first: string | number | boolean, last: number | boolean) {
  const selected = first || last;
  return selected;
}
function _main() {
  const labels = ['A', ''];
  let position = 0;
  const before = labels[position] || 'missing';
  position = 1;
  let after = labels[position] || 'missing';
  const saved = after;
  after = 'changed';
  ht_return([pick(labels, 0, 'B'), pick(labels, 1, 'B'), pick(labels, 8, ''),
    before, saved, after, selectValue(7, false), selectValue(0, 0),
    selectValue('', false), selectValue(false, 3), selectValue('text', 4)]);
}`;

describe('typed local || defaults', () => {
  it.each([true, false])('preserves operand values and local writes with lifting %s', async optimizeConditionalAssignments => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', defaults)],
      ['A', 'B', 'empty', 'A', 'missing', 'changed', 7, 0, false, 3, 'text'], true, undefined, false,
      { transpileOptions: { optimizeConditionalAssignments } });
    const brs = suite.files.find(f => f.path.endsWith('main.brs')).contents;
    if (optimizeConditionalAssignments) {
      expect(brs).not.toContain('hs_logical_');
      expect(brs).toMatch(/title = labels\[index\]\s+if not hs_truthy\(title\) then\s+title = spare\s+if not hs_truthy\(title\) then title = "empty"\s+end if/);
    } else {
      expect(brs).toContain('title = hs_logical_chain(');
    }
  });

  it('keeps helper dispatch when a sibling block or inline code shadows hs_truthy', async () => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function fromNative(label: string) {
  hs_native_roku('HS_TRUTHY = "local"');
  const chosen = label || 'native';
  return chosen;
}
function _main() {
  let size = 0;
  if (true) {
    const HS_TRUTHY = 'local';
    size = HS_TRUTHY.length;
  }
  const labels = [''];
  const title = labels[0] || 'ok';
  ht_return([title, size, fromNative('')]);
}`)], ['ok', 5, 'native']);
    const brs = suite.files.find(f => f.path.endsWith('main.brs')).contents;
    expect(brs).toContain('title = hs_logical_chain(');
    expect(brs).toContain('chosen = hs_logical_chain(');
  });

  it('maps each guarded read to the original operand by default', async () => {
    const builder = new ProgramBuilder();
    const file = new HsTestFile('source/main.ts', defaults);
    try {
      await builder.runTestFiles([file], false);
      const lines = file.hsFile.transpiledCode.split('\n');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        for (const [offset, text] of ['labels[index]', 'spare', '"empty"'].entries()) {
          const row = lines.findIndex(line => line.includes('title = ' + text));
          expect(row).toBeGreaterThan(-1);
          const position = map.originalPositionFor({ line: row + 1, column: lines[row].indexOf(text) });
          expect(position.line).toBe(3 + offset);
        }
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it.each([true, false])('keeps effects, throws, captures and typed coercions in order with lifting %s', async optimizeConditionalAssignments => {
    const source = `// hs:no-module
function read(events: string[], value: string) {
  events.push('read:' + value);
  if (value === 'throw') throw new Error('expected');
  return value;
}
function inspect(first: string, other: string, events: string[]) {
  const result = read(events, first) || read(events, other);
  events.push(result);
}
function _main() {
  const events: string[] = [];
  inspect('hit', 'throw', events);
  inspect('', 'miss', events);
  try { inspect('', 'throw', events); } catch (error) { events.push('caught'); }

  let source = '';
  const update = () => { source = 'next'; };
  const prior = source || 'before';
  update();
  let live = source || 'after';
  const snapshot = () => live;
  events.push(prior, snapshot());
  live = 'later';
  events.push(snapshot());

  const original = { value: 'one' };
  const spare = { value: 'two' };
  const alias = original || spare;
  alias.value = 'updated';
  const empty = '';
  const typed: string = empty || 'yes';
  const input: any = typed;
  const coerced: boolean = input || false;
  ht_return([events, original.value, spare.value, typed, coerced]);
}`;
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', source)],
      [['read:hit', 'hit', 'read:', 'read:miss', 'miss', 'read:', 'read:throw', 'caught', 'before', 'next', 'later'],
        'updated', 'two', 'yes', true], true, undefined, false, { transpileOptions: { optimizeConditionalAssignments } });
    const brs = suite.files.find(f => f.path.endsWith('main.brs')).contents;
    for (const name of ['result', 'prior', 'alias', 'typed']) expect(brs).toContain(name + ' = hs_logical_chain(');
    expect(brs).toContain('live = { v: hs_logical_chain(');
  });

  it('retains expression lowering for dynamic, generic, mixed, receiver and nested reads', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
function pick<T>(generic: T, dynamicValue: any, item: { label: string }, label: string, labels: string[]) {
  const dynamicResult = dynamicValue || 'empty';
  const genericResult = generic || 'empty';
  const receiver = item.label || 'empty';
  const mixed = label && labels[0] || 'empty';
  const indirect = label || item.label;
  const updateIndex = labels[label.length] || 'empty';
  const nested = () => { const fallback = label || 'empty'; return fallback; };
  return nested();
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file], false);
      expect(builder.program.getDiagnostics().filter(d => d.severity === 1).map(d => d.message)).toEqual([]);
      for (const name of ['dynamicResult', 'genericResult', 'receiver', 'mixed', 'indirect', 'updateIndex', 'fallback']) {
        expect(file.hsFile.transpiledCode).toContain(name + ' = hs_logical_chain(');
      }
    } finally {
      builder.program?.cleanup();
    }
  });

  it('keeps async defaults in their original steps and locals across suspension', async () => {
    const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `// hs:no-module
import { HsPromise } from './promises';
async function pick(label: string) {
  const before = label || 'before';
  const resolved = await Promise.resolve(label);
  const after = resolved || 'after';
  return before + ':' + after;
}
function _main() {
  const events: string[] = [];
  pick('').then(value => { events.push(value); });
  ht_asyncDrain();
  ht_return(events);
}`),
    ], ['before:after'], true, undefined, false, { transpileOptions: { enableAsyncAwait: true } });
    const brs = suite.files.find(f => f.path.endsWith('main.brs')).contents;
    expect(brs).toContain('__hsAsync_pick_step');
    expect(brs.match(/hs_logical_chain\(/g)).toHaveLength(2);
  });
});
