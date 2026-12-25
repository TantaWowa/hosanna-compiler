import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SourceMapConsumer } from 'source-map';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { build, project, runCase } from '../../../scripts/differential/build.mjs';
import { compare } from '../../../scripts/differential/compare.cjs';
import { checkRuntime } from '../../../scripts/differential/probes.mjs';
import { stage } from '../../../scripts/differential/workers.mjs';

let root: string;
let worker: string;
beforeAll(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'hsc-imports-'));
  worker = stage(root, { candidate: { cwd: process.cwd() } });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

it.each(['bundle', 'individual'])('calls namespace members and initializes imports once in source order in %s output', async sourceMode => {
  const main = `import type { Label } from "./unused";
import { note, log } from "./state";
import { execute } from "./explicit";
import "./first";
import "./last.js";
import "./first";
import * as data from "./data.js";
import * as forwarded from "./forward";
note("m");
export function probe(n: number) {
  const indirect = () => data.read(n);
  const detached = data.read;
  execute();
  const result: Label = log();
  return [result, data.read(n), indirect(), detached(n), data.arrow(n), data.receiver(), forwarded.read(n)];
}`;
  const files = {
    'main.ts': main,
    'state.ts': `const marks: string[] = [];
      export function note(id: string) { marks.push(id); }
      export function log() { return marks.join(""); }`,
    'explicit.ts': 'import { note } from "./state"; note("e"); export function execute() { note("r"); }',
    'first.ts': 'import "./second"; import { note } from "./state"; note("a");',
    'second.ts': 'import "./first"; import { note } from "./state"; note("b");',
    'forward.ts': 'export { read } from "./data";',
    'last.ts': 'import { note } from "./state"; note("z");',
    'unused.ts': 'import { note } from "./state"; note("x"); export type Label = string;',
    'data.ts': `export const offset = 2;
      export function read(n: number) { return n + offset; }
      export const arrow = (n: number) => n - offset;
      export function receiver() { return (this as { offset: number }).offset; }`,
  };
  const fixture = {
    id: 'imports-' + sourceMode, group: 'imports', files, config: { sourceGenerationOptions: { sourceMode } },
    expected: ['ebazmr', 9, 9, 9, 5, 2, 9],
  };
  const evidence = join(root, fixture.id);
  const row = await runCase(worker, fixture, ['candidate'], evidence);
  const initial = row.snapshots.candidate.initial;
  expect(initial.diagnostics).toEqual([]);
  expect(initial.exit).toBe(0);
  expect(row.differences).toEqual({});
  expect(row.runtimeFailures).toEqual({});
  const file = join(evidence, 'candidate/initial', sourceMode === 'bundle' ? 'source/source-0.brs' : 'components/main.brs');
  const lines = readFileSync(file, 'utf8').split('\n');
  await SourceMapConsumer.with(JSON.parse(readFileSync(file + '.map', 'utf8')), null, map => {
    for (const [pattern, source] of [[/__hs_m_first_\d+\(\)$/, 'import "./first"'], [/__hs_m_data_\d+\(\)\.read\(n\)/, 'data.read(n),']] as const) {
      const line = lines.findIndex(text => !text.includes('function ') && pattern.test(text));
      expect(line).toBeGreaterThanOrEqual(0);
      const where = map.originalPositionFor({ line: line + 1, column: lines[line].search(pattern) });
      const original = main.split('\n').findIndex(text => text.includes(source));
      expect(where).toMatchObject({ source: '../../main.ts', line: original + 1, column: main.split('\n')[original].indexOf(source) });
    }
  });
}, 30000);

it('matches clean output after a namespace edit, a missing side-effect import and recovery', async () => {
  const main = `import "./setup";
import * as data from "./data";
export function probe(n: number): number { return data.read(n); }`;
  const row = await runCase(worker, {
    id: 'imports-recovery', group: 'imports', config: {},
    files: {
      'main.ts': main,
      'setup.ts': 'import { register } from "./data"; register();',
      'data.ts': `let offset = 0;
        export function register() { offset++; }
        export function read(n: number) { return n + offset; }`,
    },
    expected: 8,
    edited: main.replace('data.read(n)', 'data.read(n + 1)'), editedExpected: 9,
    broken: main.replace('./setup', './missing'),
    repaired: main.replace('import "./setup";', ''), repairedExpected: 7,
  }, ['candidate']);
  expect(row.differences).toEqual({});
  expect(row.runtimeFailures).toEqual({});
  const failed = row.snapshots.candidate.failed;
  expect(failed.exit).toBe(1);
  expect(failed.files).toEqual({});
  expect(failed.diagnostics).toEqual([{
    file: 'main.ts', code: 'HS-1165', severity: 1,
    message: 'UnresolvedSideEffectImport: Cannot resolve side-effect import "./missing".',
    range: { start: { line: 1, character: 7 }, end: { line: 1, character: 18 } },
  }]);
}, 30000);

it('adds and removes transitive registration before a named import is first called', async () => {
  const cwd = mkdtempSync(join(root, 'named-'));
  const cli = join(worker, 'candidate/dist/cli.js');
  const plugin = `import { note } from "./state";
    const entries: Record<number, number> = {};
    function populate(key: number, value: number) { entries[key] = value; }
    populate(1, 2);
    export function register() { note(entries[1]); }`;
  const files = {
    'main.ts': `import { invoke } from "./bridge";
      import { count } from "./state";
      export function probe() { const before = count(); invoke(); return before * 10 + count(); }`,
    'bridge.ts': 'import { register } from "./forward"; export function invoke() { register(); }',
    'forward.ts': 'export { register } from "./plugin";',
    'plugin.ts': plugin,
    'state.ts': `const marks: number[] = [];
      export function note(n: number) { marks.push(n); }
      export function count() { return marks.length; }`,
  };
  const fixture = { id: 'imports-named', group: 'imports', files, config: {}, member: 'probe()' };
  for (const [name, text] of Object.entries(project(fixture))) writeFileSync(join(cwd, name), String(text));
  const initial = await build(cwd, cli, fixture);
  expect(initial.exit).toBe(0);
  expect(checkRuntime(initial.runtime, [1])).toBeUndefined();
  expect(initial.diagnostics).toEqual([[3, 52, 64], [5, 38, 48]].map(([line, start, end]) => ({
    code: 'HS-1043', file: 'plugin.ts', severity: 2,
    message: 'SubOptimalArrayAccesss_UncommonAccess: Accessing object with numeric key; coercing to string at runtime. Consider using a string key.',
    range: { start: { line, character: start }, end: { line, character: end } },
  })));
  const initialization = () => readFileSync(join(cwd, 'output/source/source-0.brs'), 'utf8').match(/^ +__hs_m_plugin_\d+\(\)$/gm) ?? [];
  expect(initialization()).toHaveLength(0);
  for (const [source, expected, calls] of [
    [plugin.replace('entries[key] = value;', 'entries[key] = value; note(key);'), 12, 1],
    [plugin + ' const ready = note(1);', 12, 1],
    [plugin, 1, 0],
  ] as const) {
    writeFileSync(join(cwd, 'plugin.ts'), source);
    const warm = await build(cwd, cli, fixture);
    expect(warm.exit).toBe(0);
    expect(warm.diagnostics).toEqual(initial.diagnostics);
    expect(initialization()).toHaveLength(calls);
    expect(checkRuntime(warm.runtime, [expected])).toBeUndefined();
    for (const path of ['output', 'node_modules']) rmSync(join(cwd, path), { recursive: true, force: true });
    const clean = await build(cwd, cli, fixture);
    expect(compare(clean, warm)).toEqual([]);
  }
}, 30000);
