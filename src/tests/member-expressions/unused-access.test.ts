import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('unused access expressions', () => {
  it('executes indexed, suppressed and asserted reads without changing the returned value', async () => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function first(x: unknown) {
  if (x !== undefined) { x[0]; }
  return x[0];
}
function inspect(x: any) {
  // hs:disable-next-line HS-1163
  x.value;
  // hs:disable-next-line HS-1163
  x["label"];
  // hs:disable-next-line HS-1163
  (x.row as { id: number }).id;
}
function _main() {
  const row = { id: 2 };
  inspect({ value: 1, label: 'ok', row });
  row.id as number;
  row as unknown;
  row?.id;
  (<{ id: number }>row).id;
  ht_return([first([7]), row.id]);
}`)], [7, 2]);
    const brs = suite.files.find(file => file.path.endsWith('main.brs')).contents;
    expect(brs).toContain('hs_discard(x[0])');
    expect(brs).toContain('hs_discard(x.value)');
    expect(brs).toContain('hs_discard(x["label"])');
    expect(brs).toContain('hs_discard(x.row.id)');
    expect(brs).toContain('hs_discard(row)');
    expect(brs).toContain('hs_discard(row?.id)');
    expect(brs.match(/hs_discard\(row\.id\)/g)).toHaveLength(2);
  });

  it('evaluates receivers, getters and keys once in order and leaves method references uncalled', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Recorder.ts', `export class Recorder {
  events = '';
  receiver() { this.events += 'r'; return this; }
  get items() { this.events += 'g'; return [7]; }
  get broken(): number[] { this.events += 'b'; throw new Error('broken'); }
  index() { this.events += 'i'; return 0; }
  record() { this.events += 'c'; }
}`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { Recorder } from './Recorder';
function _main() {
  const log = new Recorder();
  log.receiver().items[log.index()];
  log.receiver().record as unknown;
  log.receiver().record;
  log.record();
  log.items;
  try { log.receiver().broken[log.index()]; } catch (e) { log.events += 'x'; }
  ht_return([log.events]);
}`),
    ], ['rgirrcgrbx']);
  });

  it('leaves calls, assignments and updates as statements through casts', async () => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const row = { count: 0 };
  const values = [1];
  hs_native_roku('values.push(2) : values.push(3)') as unknown;
  (row.count = 3) as number;
  (row.count++) as number;
  values.push(row.count) as number;
  ht_return(values);
}`)], [1, 2, 3, 4]);
    expect(suite.files.find(file => file.path.endsWith('main.brs')).contents).not.toContain('hs_discard(');
  });

  it('keeps the receiver, index and subsequent call at their source locations', async () => {
    const file = new HsTestFile('source/main.ts', `export function read(rows: number[], key: number) {
  rows[key];
  rows.push(7);
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const lines = file.hsFile.transpiledCode.split('\n');
      const row = lines.findIndex(line => line.trim() === 'hs_discard(rows[key])');
      expect(row).toBeGreaterThan(-1);
      expect(lines[row + 1].trim()).toBe('rows.push(7)');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        for (const [offset, token, column] of [[0, 'rows', 2], [0, 'key', 7], [1, 'rows', 2]] as const) {
          const generated = { line: row + offset + 1, column: lines[row + offset].indexOf(token) };
          expect(map.originalPositionFor(generated)).toMatchObject({ line: 2 + offset, column });
        }
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('keeps unsafe access errors in order around a suppressed read', async () => {
    const file = new HsTestFile('source/main.ts', `export function read(x: any) {
  x.bad;
  // hs:disable-next-line HS-1163
  x.value;
  x['key'];
  x.read();
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      const error = (line: number, end: number) => ({
        code: 'HS-1163', severity: 1,
        range: { start: { line, character: 2 }, end: { line, character: end } },
      });
      expect(builder.program.getDiagnostics()).toMatchObject([error(2, 7), error(5, 10), error(6, 8)]);
    } finally {
      builder.program?.cleanup();
    }
  });
});
