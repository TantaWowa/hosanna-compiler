import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, project } from '../../../scripts/differential/build.mjs';
import { corpus, focused, seeded, seeds } from '../../../scripts/differential/cases.mjs';
import { capture, compare } from '../../../scripts/differential/compare.cjs';

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'hsc-differential-test-'));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

it('sanity: exercises distinct projects and reproducible seeds', () => {
  const cases = [...corpus()];
  expect([...focused()]).toHaveLength(2400);
  expect(new Set(cases.map(t => t.id)).size).toBe(cases.length);
  const inputs = cases.map(t => JSON.stringify([project(t), t.broken, t.repaired]));
  expect(new Set(inputs).size).toBe(cases.length);
  expect(seeds.map(seed => [...seeded(seed)][0].expected)).toEqual([105, 0, 6259, 823]);
  const generated = seeds.flatMap(seed => [...seeded(seed)]);
  expect(generated).toHaveLength(256);
  expect(generated).toEqual(cases.filter(t => t.group === 'seeded'));
});

it('sanity: catches byte changes and both directions of a file rename on failure', () => {
  const output = join(cwd, 'output');
  mkdirSync(join(output, 'components'), { recursive: true });
  mkdirSync(join(output, 'source'));
  const snapshot = () => capture({ output, exit: 1, diagnostics: [], displayed: [] });
  const write = (file: string, bytes: string) => writeFileSync(join(output, file), bytes);
  const files = ['source/a.brs', 'source/a.brs.map', 'components/a.xml', 'asset.txt', 'source/.hosanna-build-cache'];
  for (const name of files) write(name, 'x\r\n');
  write('components/.hosanna-build-cache', 'build 1');
  const baseline = snapshot();
  for (const name of files) {
    write(name, 'x\n');
    expect(compare(baseline, snapshot())).toEqual(['changed: ' + name]);
    write(name, 'x\r\n');
  }
  write('components/.hosanna-build-cache', 'build 2');
  expect(snapshot().metadata).not.toEqual(baseline.metadata);
  expect(compare(baseline, snapshot())).toEqual([]);
  renameSync(join(output, 'asset.txt'), join(output, 'moved.txt'));
  expect(compare(baseline, snapshot())).toEqual(['missing: asset.txt', 'extra: moved.txt']);
});

it('sanity: detects ordered diagnostic, printed output, exit and execution changes', () => {
  const first = {
    code: 'TS2322', file: 'one.ts', source: 'typescript', message: 'type', severity: 1,
    range: { start: { line: 2, character: 3 }, end: { line: 2, character: 6 } },
  };
  const second = { ...first, file: 'two.ts' };
  const baseline = capture({
    output: cwd, exit: 1, diagnostics: [first, second], displayed: ['one', 'two'], received: ['one', 'two'],
    stderr: 'failed', runtime: [3],
  });
  for (const change of [
    { code: 'HS-1163' }, { source: 'compiler' }, { file: 'three.ts' }, { message: 'TYPE' }, { severity: 2 },
    { range: { ...first.range, start: { line: 3, character: 3 } } },
    { range: { ...first.range, end: { line: 2, character: 7 } } },
  ]) {
    const modified = { ...first, ...change };
    expect(compare(baseline, { ...baseline, diagnostics: [modified, second] })).toEqual(['diagnostics']);
  }
  for (const diagnostics of [[first], [second, first], [first, second, second]]) {
    expect(compare(baseline, { ...baseline, diagnostics })).toEqual(['diagnostics']);
  }
  for (const change of [
    { exit: 0 }, { displayed: ['two', 'one'] }, { received: ['one', 't'] }, { runtime: [4] }, { stderr: '' },
  ]) {
    expect(compare(baseline, { ...baseline, ...change })).toEqual(Object.keys(change));
  }
  expect(() => capture({ output: cwd, exit: 1, diagnostics: [] })).toThrow('Missing diagnostic trace');
  expect(() => capture({ output: cwd, exit: 0, diagnostics: [], displayed: [] })).toThrow('produced no files');
});

async function compile(main: string, expected?: number, config = {}) {
  const fixture = { files: { 'main.ts': main }, config, expected };
  for (const [name, text] of Object.entries(project(fixture))) writeFileSync(join(cwd, name), String(text));
  const result = await build(cwd, resolve('dist/cli.js'), fixture);
  expect(result.received).toEqual(result.displayed);
  expect(result.dropped).toEqual({ stdout: 0, stderr: 0 });
  return result;
}

it('sanity: checks raw error order, exact ranges, suppression scope and printed order', async () => {
  const result = await compile([
    'export function probe(v: any) {',
    '  v.before();',
    '  // hs:disable-next-line HS-1163',
    '  v.skipped();',
    '  v.after();',
    '  return Infinity;',
    '}',
  ].join('\r\n'));
  const error = "UnsafeAnyOperation: Unsafe member access on a value of type 'any'. Narrow the value or give it a known type before this operation.";
  const warning = 'InfinityNotSupported: Infinity is not supported in BrightScript and is transpiled as MAXINT (2147483647).';
  const at = (line: number, start: number, end: number) => ({ start: { line, character: start }, end: { line, character: end } });
  expect(result.exit).toBe(1);
  expect(result.files).toEqual({});
  expect(result.diagnostics).toEqual([
    { file: 'main.ts', code: 'HS-1163', severity: 1, message: error, range: at(2, 2, 10) },
    { file: 'main.ts', code: 'HS-1163', severity: 1, message: error, range: at(5, 2, 9) },
    { file: 'main.ts', code: 'HS-1038', severity: 2, message: warning, range: at(6, 9, 17) },
  ]);
  const headers = [
    'main.ts lines 6-6, cols 9-17 - warning HS-1038: ' + warning,
    'main.ts lines 2-2, cols 2-10 - error HS-1163: ' + error,
    'main.ts lines 5-5, cols 2-9 - error HS-1163: ' + error,
  ];
  expect(result.displayed.join('').split('\n').filter(line => line.includes(' - '))).toEqual([...headers, ...headers]);
}, 30000);

it('sanity: reports a malformed decorator before await and repairs it like a clean build', async () => {
  const valid = 'export function probe(n: number) { return n + 1; }';
  expect((await compile(valid, 8)).exit).toBe(0);
  const failed = await compile('@()await');
  expect(failed.exit).toBe(1);
  expect(failed.files).toEqual({});
  expect(failed.stderr).not.toContain('Debug Failure');
  expect(failed.diagnostics.length).toBeGreaterThan(1);
  const headers = failed.diagnostics.map(({ file, code, severity, message, source, range: { start, end } }) => {
    expect({ file, severity, source }).toEqual({ file: 'main.ts', severity: 1, source: 'typescript' });
    expect(start.line).toBe(1);
    expect(end.line).toBe(1);
    expect(start.character).toBeGreaterThan(0);
    expect(end.character).toBeGreaterThan(start.character);
    return `main.ts lines 1-1, cols ${start.character}-${end.character} - error ${code}: ${message}`;
  });
  const positions = failed.diagnostics.map(d => d.range.start.character);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  const printed = failed.displayed.join('').split('\n').filter(line => line.includes(' - error '));
  expect(printed).toEqual([...headers, ...headers]);

  const repaired = await compile(valid, 8);
  expect(repaired.exit).toBe(0);
  expect(repaired.runtime.join('')).toContain('print,RESULT:[8]');
  rmSync(join(cwd, 'output'), { recursive: true });
  expect(compare(repaired, await compile(valid, 8))).toEqual([]);
}, 30000);

it('sanity: rejects a malformed decorator even when its TypeScript errors are ignored', async () => {
  const failed = await compile('@()await', undefined, { ignoreErrorCodes: [1109, 1146, 2304] });
  expect(failed.exit).toBe(1);
  expect(failed.files).toEqual({});
  expect(failed.stderr).not.toContain('Debug Failure');
  expect(failed.diagnostics).toMatchObject([{
    file: 'main.ts', code: 'HS-1000', severity: 1,
    range: { start: { line: 1, character: 4 }, end: { line: 1, character: 9 } },
  }]);
}, 30000);

it('sanity: executes a warning-only build and verifies its script, XML and map', async () => {
  const text = 'export function probe(n: number) { return n >>> 1; }';
  const result = await compile(text, 3);
  expect(result.exit).toBe(0);
  expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'HS-1119', file: 'main.ts', severity: 2 })]);
  expect(result.displayed.join('')).toContain(' - warning HS-1119:');
  const read = (name: string) => readFileSync(join(cwd, 'output', name), 'utf8');
  expect(read('components/probe.xml')).toContain('pkg:/source/source-0.brs');
  expect(read('source/source-0.brs')).toContain('hs_unsigned_right_shift');
  expect(JSON.parse(read('source/source-0.brs.map')).sourcesContent).toEqual([text]);
  expect(result.runtime.join('')).toContain('print,RESULT:[3]');
  expect(result.runtime.join('')).toContain('end,EXIT_USER_NAV');
}, 30000);
