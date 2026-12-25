import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('typeof null and void', () => {
  it('distinguishes literal null from undefined through erased wrappers', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  ht_return([
    typeof null,
    typeof ((null as unknown)!),
    typeof (<unknown>null),
    typeof (null satisfies unknown),
    typeof undefined,
    typeof (undefined as unknown as null),
    typeof void 0,
    typeof ((void 'discarded') as unknown),
    typeof (<unknown>(void true))
  ]);
}`)], ['object', 'object', 'object', 'object', 'undefined', 'undefined', 'undefined', 'undefined', 'undefined']);
  });

  it('evaluates each discarded operand once in order, including nested calls and updates', async () => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function mark(state: { seen: string }, label: string) {
  state.seen += label;
  return 5;
}
function _main() {
  const state = { seen: '', count: 0 };
  const first = typeof void mark(state, 'a');
  const second = typeof ((void [mark(state, 'b')]) as unknown);
  const third = typeof void void mark(state, 'c');
  const fourth = typeof void state.count++;
  let index = 0;
  const fifth = typeof void (mark(state, 'd'), index++, mark(state, 'e'));
  const sixth = typeof (mark(state, 'f'), null);
  const seventh = typeof (mark(state, 'g'), void mark(state, 'h'));
  ht_return([first, second, third, fourth, fifth, sixth, seventh, state.seen, state.count, index]);
}`)], ['undefined', 'undefined', 'undefined', 'undefined', 'undefined', 'object', 'undefined', 'abcdefgh', 1, 1]);
    const brs = suite.files.find(file => file.path.endsWith('main.brs')).contents;
    expect(brs).not.toMatch(/\bvoid\b/);
  });

  it.each([false, true])('runs only selected console statements once with remoteLog=%s', async remoteLog => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let next = 0;
  const result = typeof void console.log('seen', next++);
  const skipped = false && typeof void console.log('skip', next++);
  const nested = typeof void (false && console.log('skip', next++));
  const chosen = typeof (true ? void console.log('chosen', next++) : null);
  ht_return([result, skipped, nested, chosen, next]);
}`)], ['undefined', false, 'undefined', 'undefined', 2], true, undefined, false, { transpileOptions: { remoteLog } });
    expect(suite.result.output).toContain('seen 0');
    expect(suite.result.output).toContain('chosen 1');
    expect(suite.result.output).not.toContain('skip');
  });

  it('uses null-only declarations without losing a call or a property read', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function inspect(value: null) { return typeof value; }
function read(state: { count: number }): null { state.count++; return null; }
function _main() {
  const x = null;
  const y: null = null;
  const state = { count: 0 };
  const record: { value: null } = { value: null };
  ht_return([typeof x, typeof y, inspect(null), typeof record.value, typeof read(state), state.count]);
}`)], ['object', 'object', 'object', 'object', 'object', 1]);
  });

  it('keeps dynamic invalid and other runtime types on the ordinary lookup path', async () => {
    const suite = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function inspect(value: unknown) { return typeof value; }
function wide(value: unknown | null) { return typeof value; }
function dynamic(value: any | null) { return typeof value; }
function _main() {
  ht_return([inspect(undefined), inspect(0), inspect('ok'), inspect(false), inspect({}), wide(undefined), dynamic(undefined)]);
}`)], ['undefined', 'number', 'string', 'boolean', 'object', 'undefined', 'undefined']);
    expect(suite.files.find(file => file.path.endsWith('main.brs')).contents).toContain('hs_typeof(value)');
  });

  it('discriminates null and undefined before a conditional combines their representations', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function choose(flag: boolean) { return typeof (flag ? null : undefined); }
function _main() { ht_return([choose(true), choose(false)]); }`)], ['object', 'undefined']);
  });

  it('preserves getter, throw and branch effects for discarded values', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Recorder.ts', `export class Recorder {
  seen = '';
  get item(): null { this.seen += 'r'; return null; }
  get broken(): number { this.seen += 'b'; throw new Error('broken'); }
  mark(): void { this.seen += 'm'; }
}`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { Recorder } from './Recorder';
function _main() {
  const log = new Recorder();
  const a = typeof log.item;
  const b = typeof void log.item;
  const c = typeof void log.mark();
  try { typeof void log.broken; } catch (e) { log.seen += 'x'; }
  const d = typeof (true ? null : void log.mark());
  const e = typeof (false ? null : void log.mark());
  const f = typeof (false ? log.item : undefined);
  const g = typeof (true ? log.item : undefined);
  const h = typeof void (false ? log.broken : undefined);
  ht_return([a, b, c, d, e, f, g, h, log.seen]);
}`),
    ], ['object', 'undefined', 'undefined', 'object', 'undefined', 'undefined', 'object', 'undefined', 'rrmbxmr']);
  });

  it.each([false, true])('retains known values, guards and optional access with strictNullChecks=%s', async strictNullChecks => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
type Maybe = string | null;
type Mixed = null | undefined;
function field(item?: { value?: string | null }) {
  return item?.value ? (typeof item.value === 'string' ? item.value : JSON.stringify(item.value)) : undefined;
}
function inspect(value: Maybe) { return typeof value; }
function narrowed(value: Maybe | undefined) {
  if (value) return typeof value;
  if (value != null) return typeof value;
  return 'empty';
}
function guard(value: Mixed) { return typeof value === 'string'; }
function optional(item?: { value?: number }) { return typeof item?.value; }
function _main() {
  const absent: Mixed = undefined;
  const present: Mixed = null;
  const alias = present;
  ht_return([typeof absent, typeof present, typeof alias, inspect(null), inspect('x'), guard(null), guard(undefined),
    optional(), optional({ value: 3 }), field({ value: 'ok' }), narrowed('ok'), narrowed(''), narrowed(null)]);
}`)], ['undefined', 'object', 'object', 'object', 'string', false, false, 'undefined', 'number', 'ok', 'string', 'string', 'empty'],
    true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
  });

  it.each([false, true])('reports only ambiguous typeof uses in source order with strictNullChecks=%s', async strictNullChecks => {
    const file = new HsTestFile('source/main.ts', `type Maybe = null | undefined;
export function inspect(value: Maybe, other?: { item?: string | null }) {
  const a = typeof value;
  const b = typeof value === 'string';
  const c = typeof other?.item;
  const alias = value;
  const d = typeof alias;
  const choice = b ? null : undefined;
  const e = typeof choice;
  return [a, b, c, d, e];
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file], false, { tsCompilerOptions: { strictNullChecks } });
      const error = (line: number, end: number) => ({
        code: 'HS-1070', severity: 1,
        message: expect.stringContaining('typeof cannot distinguish null from undefined'),
        range: { start: { line, character: 12 }, end: { line, character: end } },
      });
      const diagnostics = builder.program.getDiagnostics().map(({ code, severity, range, message }) => ({ code, severity, range, message }));
      expect(diagnostics).toEqual([error(3, 24), error(5, 30), error(7, 24), error(9, 25)]);
    } finally {
      builder.program?.cleanup();
    }
  });

  it('maps the result, the evaluated operand and the next statement to their source positions', async () => {
    const file = new HsTestFile('source/main.ts', `function mark(n: number) { return n; }
export function probe(n: number) {
  const a = typeof null;
  const b = typeof void 0;
  const c = typeof void mark(n);
  return [a, b, c, n];
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const lines = file.hsFile.transpiledCode.split('\n');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        const check = (fragment: string, token: string, line: number, column: number) => {
          const index = lines.findIndex(text => text.includes(fragment));
          expect(index).toBeGreaterThan(-1);
          const position = { line: index + 1, column: lines[index].indexOf(token) };
          expect(map.originalPositionFor(position)).toMatchObject({ line, column });
        };
        check('a = "object"', '"object"', 3, 12);
        check('b = "undefined"', '"undefined"', 4, 12);
        check('c = hs_coalesce("undefined"', 'hs_coalesce', 5, 12);
        check('c = hs_coalesce("undefined"', 'mark', 5, 24);
        check('return [', 'return', 6, 2);
      });
    } finally {
      builder.program?.cleanup();
    }
  });
});
