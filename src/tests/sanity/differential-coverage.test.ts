import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { answersFor } from '../../../scripts/differential/answers.mjs';
import { build, inputHash, project, runCase, TrialExitMismatch } from '../../../scripts/differential/build.mjs';
import { checkExpectation, expectations, fingerprint } from '../../../scripts/differential/golden.mjs';
import { checkRuntime } from '../../../scripts/differential/probes.mjs';
import { shrink } from '../../../scripts/differential/shrink.mjs';
import { localCases } from '../../../scripts/differential/suites.mjs';
import { upstreamCases } from '../../../scripts/differential/upstream.mjs';
import { stage } from '../../../scripts/differential/workers.mjs';

const corpus = [...localCases()];
const golden = expectations();
let root: string;
let worker: string;

beforeAll(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'hsc-coverage-'));
  worker = stage(root, { candidate: { cwd: process.cwd() } });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('sanity: counts unique inputs and enforces each coverage target independently of random and upstream tests', () => {
  expect(new Set(corpus.map(inputHash)).size).toBe(corpus.length);
  expect(new Set(corpus.map(f => f.id)).size).toBe(corpus.length);
  expect(corpus.filter(f => !golden.has(f.id))).toEqual([]);
  const count = (...groups: string[]) => corpus.filter(t => groups.includes(t.group)).length;
  expect(count('severity', 'hs-order', 'ts-order')).toBeGreaterThanOrEqual(400);
  expect(count('unsafe', 'narrowing', 'union')).toBeGreaterThanOrEqual(300);
  expect(count('syntax')).toBeGreaterThanOrEqual(200);
  expect(count('parser')).toBeGreaterThanOrEqual(200);
  expect(count('closures')).toBeGreaterThanOrEqual(300);
  expect(count('async', 'control')).toBeGreaterThanOrEqual(200);
  expect(count('modules')).toBeGreaterThanOrEqual(200);
  expect(count('maps', 'bom', 'unicode')).toBeGreaterThanOrEqual(200);
  expect(count('suppression')).toBeGreaterThanOrEqual(150);
  expect(count('recovery')).toBeGreaterThanOrEqual(250);
  expect(corpus.filter(t => t.broken && t.repaired && t.edited)).toHaveLength(240);
  const random = corpus.filter(t => t.group === 'generated');
  expect(random.filter(t => Number.isSafeInteger(t.expected))).toHaveLength(2048);
  expect(random.filter(t => t.expectedExit === 1)).toHaveLength(2048);
});

it('sanity: refuses an upstream file whose bytes differ from the pinned version', () => {
  type Fixture = ['value', string, string, number[]] | ['parse' | 'types' | 'private' | 'field', string, string, ...unknown[]];
  const suites: Record<string, { directory: string; fixtures: Fixture[] }> =
    JSON.parse(readFileSync('scripts/differential/upstream.json', 'utf8'));
  const path = join(root, 'TypeScript', suites.TypeScript.directory, suites.TypeScript.fixtures[0][1]);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'export const changed = 1;');
  expect(() => upstreamCases(root).next()).toThrow('Wrong fixture version');
  const upstream = Object.values(suites).reduce((total, suite) => {
    return total + suite.fixtures.reduce((n, item) => n + (item[0] === 'value' ? item[3].length : 1), 0);
  }, 0);
  expect(upstream).toBe(430);
  expect(golden.size).toBe(corpus.length + upstream);
});

it('sanity: minimizes across files and tokens without losing Unicode separators or independent errors', async () => {
  const files = { 'main.ts': 'let a = 1;\nvalue\u2029++;\nlet b = ;', 'unused.ts': 'const n = 7;' };
  const result = await shrink(files, candidate => {
    const source = candidate['main.ts'];
    return source?.includes('\u2029++') && source.includes('= ;');
  });
  expect(result.files).toEqual({ 'main.ts': '\u2029++= ;' });
  await expect(shrink(files, () => false)).rejects.toThrow('Original case did not reproduce');
});

it('sanity: rechecks file deletion after reducing a dependent expression', async () => {
  const { files } = await shrink({ 'main.ts': 'ab', 'other.ts': 'x' }, candidate =>
    candidate['main.ts']?.includes('a') && (candidate['main.ts'] === 'a' || candidate['other.ts'] === 'x'));
  expect(files).toEqual({ 'main.ts': 'a' });
});

it('sanity: rejects runtime crashes, malformed prints, missing results and wrong answers', () => {
  const ok = ['print,RESULT:[7]\r\n', 'end,EXIT_USER_NAV'];
  expect(checkRuntime(ok, [7])).toBeUndefined();
  for (const trace of [[], ok.slice(1), [...ok, ok[0]], ['error,crash', ...ok], ['print,RESULT:[', ok[1]]]) {
    expect(checkRuntime(trace, [7])).toBeTruthy();
  }
  expect(checkRuntime(ok, [9])).toBeTruthy();
  expect(checkRuntime(ok, [7, 7])).toBeTruthy();
  expect(checkRuntime(['print,RESULT:["CAF\\u00c9"]', ok[1]], ['CAFÉ'])).toBeUndefined();
});

it('sanity: pins raw diagnostics, streams, runtime and file contents while allowing an installation to move', () => {
  const sample = {
    files: { 'bundle.brs': '123', 'bundle.brs.map': '456', 'item.xml': '789' },
    exit: 0, runtime: ['print,RESULT:[7]'], diagnostics: [{ message: 'a' }, { message: 'b' }],
    displayed: ['one', 'two'], received: ['one', 'two'], dropped: { stdout: 0, stderr: 0 },
    stderr: 'Absolute path detected: /first/hs_bridge_core.brs',
  };
  const pin = (changes = {}, dist = '/first') => fingerprint('input', { initial: { ...sample, ...changes } }, dist, '/project');
  expect(pin({ stderr: 'Absolute path detected: /second/hs_bridge_core.brs' }, '/second')).toBe(pin());
  for (const change of [
    { exit: 1 }, { runtime: ['print,RESULT:[8]'] }, { stderr: 'new warning' },
    { diagnostics: [...sample.diagnostics].reverse() }, { displayed: ['one'] }, { received: ['one', 'tw'] },
    { diagnostics: [{ message: 'a', range: { line: 2 } }] }, { dropped: { stdout: 0, stderr: 2 } },
    ...Object.keys(sample.files).map(key => ({ files: { ...sample.files, [key]: 'new' } })),
  ]) expect(pin(change)).not.toBe(pin());
});

it('sanity: rejects modules-resolution-unused-direct-bundle before execution in the default project', async () => {
  const fixture = corpus.find(f => f.id === 'modules-resolution-unused-direct-bundle');
  expect(fixture.files).toEqual({
    'main.ts': 'import { read as get } from "./bridge";\nexport type Id = number;\nexport function probe(n: number) { return get(n); }',
    'bridge.ts': 'import "./missing"; export function read(n: number) { return n; }',
    'data.ts': 'export const value = 2; export function read(n: number) { return n + value; }',
  });
  const row = await runCase(worker, fixture, ['candidate']);
  const result = row.snapshots.candidate.initial;
  checkExpectation(row, golden, worker);
  expect(row.differences).toEqual({});
  expect(row.runtimeFailures).toEqual({});
  expect(result.exit).toBe(1);
  expect(result.files).toEqual({});
  expect(result.runtime).toBeUndefined();
  expect(result.diagnostics).toEqual([{
    file: 'bridge.ts', code: 'HS-1165', severity: 1,
    message: 'UnresolvedSideEffectImport: Cannot resolve side-effect import "./missing".',
    range: { start: { line: 1, character: 7 }, end: { line: 1, character: 18 } },
  }]);
  expect(result.displayed.join('')).toContain('bridge.ts lines 1-1, cols 7-18 - error HS-1165');
  expect(result.received).toEqual(result.displayed);
  expect(result.dropped).toEqual({ stdout: 0, stderr: 0 });
}, 30000);

it('sanity: verifies stricter side-effect import checking without changing the default project', async () => {
  const fixture = corpus.find(f => f.id === 'modules-resolution-unused-direct-bundle');
  const cwd = join(root, 'strict-imports');
  mkdirSync(cwd);
  const files = project(fixture);
  const config = JSON.parse(files['tsconfig.json']);
  expect(config.compilerOptions.noUncheckedSideEffectImports).toBeUndefined();
  config.compilerOptions.noUncheckedSideEffectImports = true;
  files['tsconfig.json'] = JSON.stringify(config);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, name), String(text));
  const result = await build(cwd, join(worker, 'candidate', 'dist/cli.js'), fixture);
  expect(result.exit).toBe(1);
  expect(result.files).toEqual({});
  expect(result.diagnostics).toEqual([{
    file: 'bridge.ts', source: 'typescript', code: 'TS2792', severity: 1,
    message: "Cannot find module './missing'. Did you mean to set the 'moduleResolution' option to 'nodenext', or to add aliases to the 'paths' option?",
    range: { start: { line: 1, character: 8 }, end: { line: 1, character: 19 } },
  }]);
  expect(result.received).toEqual(result.displayed);
  expect(result.dropped).toEqual({ stdout: 0, stderr: 0 });
}, 30000);

it('sanity: discards a reduction that changes the exit before attempting to run invalid test input', async () => {
  const fixture = corpus.find(f => f.id === 'unsafe-property-explicit');
  const original = { candidate: { initial: { exit: 1 } } };
  const trial = { ...fixture, parseOnly: true, files: { 'main.ts': 'export const n = 1;' } };
  const run = (input: typeof fixture) => runCase(worker, input, ['candidate'], undefined, original);
  await expect(run(trial)).rejects.toMatchObject({ cause: expect.any(TrialExitMismatch) });
  const row = await run(fixture);
  expect(row.snapshots.candidate.initial.diagnostics.map(d => d.code)).toEqual(['HS-1163']);
}, 30000);

it('sanity: catches drift after an approved change and refuses unpinned cases', () => {
  const id = 'parser-init-alone';
  const row = {
    id, inputHash: 'changed', differences: {},
    snapshots: {
      candidate: {
        initial: { exit: 1, files: {}, diagnostics: [], stderr: '', displayed: [], received: [] },
      },
    },
  };
  expect(golden.get(id).reason).toBeTruthy();
  checkExpectation(row, golden, worker);
  expect(row.differences).toHaveProperty('golden');
  expect(() => checkExpectation({ ...row, id: 'never-seen' }, golden, worker)).toThrow('No permanent expectation');
});

it('sanity: enforces a return value for every edit and repair, including the clean controls', () => {
  for (const fixture of corpus.filter(f => f.broken)) {
    expect(answersFor(fixture, 'repaired')).toEqual(answersFor(fixture, 'cleanRepaired'));
    expect(answersFor(fixture, 'initial')).toEqual([fixture.edited ? 9 : 8]);
    if (fixture.edited) {
      expect(answersFor(fixture, 'edited')).toEqual([11]);
      expect(answersFor(fixture, 'cleanEdited')).toEqual([11]);
    }
  }
  expect(() => answersFor({ group: 'unknown', id: 'unknown-a' }, 'initial')).toThrow('Missing expected return value');
});

it.each([
  'severity-shifted-default-single', 'hs-order-infinity-string-across', 'ts-order-arity-assignment-across',
  'unsafe-property-field', 'union-discriminant-guard', 'syntax-private-alone', 'parser-init-alone',
  'closures-shared-module-bundle', 'async-branch-method-true', 'control-flow-catch-module',
  'modules-alias-arrow-Thing2', 'modules-resolution-default-direct-individual', 'maps-object-crlf-comments',
  'unicode-11-string-astral', 'suppression-next-method-single', 'recovery-edit-annotation-direct-bundle',
  'generated-1196769618-5', 'modules-resolution-named-direct-bundle', 'recovery-mixed-individual',
])('sanity: replays the permanent standalone CLI expectation for %s', async id => {
  const fixture = corpus.find(f => f.id === id);
  const row = await runCase(worker, fixture, ['candidate']);
  checkExpectation(row, golden, worker);
  expect(row.differences).toEqual({});
  expect(row.runtimeFailures).toEqual({});
}, 45000);
