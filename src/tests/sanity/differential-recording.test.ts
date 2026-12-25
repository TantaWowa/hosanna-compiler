import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inputHash } from '../../../scripts/differential/build.mjs';
import { editCases } from '../../../scripts/differential/edits.mjs';
import { checkFingerprint } from '../../../scripts/differential/golden.mjs';
import { captureInputs, readRecording, startRecording } from '../../../scripts/differential/recording.mjs';
import { summarize } from '../../../scripts/differential/run.mjs';
import { selectCases } from '../../../scripts/differential/suites.mjs';

const [edit] = editCases();
const rejected = { id: 'parser-init-alone', group: 'parser', files: { 'main.ts': 'const n = ;' }, config: {}, expectedExit: 1 };
const fixtures = [edit, rejected];
const actual = 'a'.repeat(64);
let root: string;
let harness: string;
let dir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'hsc-recording-'));
  harness = join(root, 'scripts/differential');
  dir = join(root, 'report');
  mkdirSync(harness, { recursive: true });
  mkdirSync(join(root, 'node_modules'));
  for (const path of ['package.json', 'package-lock.json', 'node_modules/index.js', 'scripts/differential/run.mjs']) {
    writeFileSync(join(root, path), '{}');
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function inputs() {
  const compiler = { cwd: root, fingerprint: { revision: 'revision', buildDate: 'date', distHash: 'dist' } };
  return captureInputs({ reference: compiler, candidate: compiler, cleanup: compiler }, fixtures, { suite: 'local' }, harness);
}

function row(fixture = edit) {
  const runs = () => {
    const steps = fixture.edited ? ['initial', 'edited', 'failed', 'repaired', 'cleanEdited', 'cleanFailed', 'cleanRepaired'] : ['initial'];
    return Object.fromEntries(steps.map(step => {
      const exit = fixture.edited && !/failed/i.test(step) ? 0 : 1;
      return [step, {
        exit, diagnostics: [], displayed: [], received: [], stderr: '', files: {}, metadata: {},
        dropped: { stdout: 0, stderr: 0 }, reused: step === 'edited' ? 1 : 0,
        ...(!exit && { runtime: ['print,RESULT:[9]', 'end,EXIT_USER_NAV'] }),
      }];
    }));
  };
  const snapshots = { reference: runs(), candidate: runs(), ...(fixture.edited && { cleanup: runs() }) };
  return {
    id: fixture.id, group: fixture.group, inputHash: inputHash(fixture), snapshots,
    differences: { initial: ['diagnostics'] }, runtimeFailures: { 'reference.edited': 'wrong answer' },
    fingerprints: { reference: 'b'.repeat(64), candidate: actual },
  };
}

it('sanity: selects every requested case and rejects a partly missing sample', () => {
  const ids = fixtures.map(f => f.id);
  expect(selectCases({ case: ids }).map(f => f.id).sort()).toEqual(ids.sort());
  expect(() => selectCases({ case: [...ids, 'unknown-case'] })).toThrow('missing');
});

it('sanity: resumes only sealed cases, never a half-written row or an incomplete edit sequence', () => {
  const context = inputs();
  const report = startRecording(dir, context, { mode: 'fresh' });
  for (const [side, step] of [['reference', 'edited'], ['candidate', 'cleanEdited'], ['cleanup', 'failed']]) {
    const partial = row();
    delete partial.snapshots[side][step];
    expect(() => report.save(edit, partial)).toThrow('Incomplete');
  }
  const partial = row();
  delete partial.snapshots.candidate.initial.runtime;
  expect(() => report.save(edit, partial)).toThrow('Incomplete');
  report.save(edit, row());
  writeFileSync(join(dir, rejected.id + '.json'), '{"partial":');
  expect(() => report.finish({ cases: 2 })).toThrow('Incomplete comparison');
  expect(() => readRecording(dir, context, true)).toThrow('complete recording');
  const resume = readRecording(dir, context, false);
  expect(resume.get(edit)).toEqual(row());
  expect(resume.get(rejected)).toBeUndefined();
  expect(() => resume.get({ ...edit, editedExpected: 0 })).toThrow('Wrong case');
});

it('sanity: rechecks only the golden decision and preserves raw differences, failures and the original evidence', () => {
  const context = inputs();
  const report = startRecording(dir, context, { mode: 'fresh' });
  for (const fixture of fixtures) report.save(fixture, row(fixture));
  report.finish({ cases: 2 });
  const stored = join(dir, edit.id + '.json');
  const bytes = readFileSync(stored);
  const previous = readRecording(dir, context, true).get(edit);
  const check = (hash: string) => checkFingerprint(previous, new Map([[edit.id, { hash, revision: 'reviewed' }]]), previous.fingerprints.candidate);
  check('f'.repeat(64));
  expect(previous.differences.golden).toBeDefined();
  check(actual);
  expect(previous.differences).toEqual(row().differences);
  expect(previous.runtimeFailures).toEqual(row().runtimeFailures);
  expect(readFileSync(stored)).toEqual(bytes);
  const summary = summarize([previous, row(rejected)], context.compilers, new Set([edit.id]), 'resume', { directory: dir });
  expect(summary.work.recorded).toEqual({ cases: 1, builds: 21, engines: 15 });
  expect(summary.work.recordedIds).toEqual([edit.id]);
  expect(summary.work.fresh).toEqual({ cases: 1, builds: 2, engines: 0 });
  expect(summary.builds).toBe(23);
  expect(summary.rawChanged).toContain(edit.id);
  expect(summary.goldenChanged).toEqual([]);
  expect(summary.runtimeFailures).toContain(edit.id);
});

it('sanity: refuses corrupt evidence, a missing seal on a completed case and a changed summary', () => {
  const context = inputs();
  const report = startRecording(dir, context, { mode: 'fresh' });
  for (const fixture of fixtures) report.save(fixture, row(fixture));
  report.finish({ cases: 2 });
  writeFileSync(join(dir, edit.id + '.json'), JSON.stringify({ ...row(), runtimeFailures: {} }));
  rmSync(join(dir, 'checksums', rejected.id));
  for (const strict of [true, false]) {
    const source = readRecording(dir, context, strict);
    expect(() => source.get(edit)).toThrow('Corrupt recording');
    expect(() => source.get(rejected)).toThrow();
  }
  writeFileSync(join(dir, 'summary.json'), '{"cases":2,"changed":[]}');
  expect(() => readRecording(dir, context, true)).toThrow('Corrupt recording');
});

it('sanity: invalidates changed inputs and settings while keeping permanent decisions separate', () => {
  const context = inputs();
  startRecording(dir, context, { mode: 'fresh' });
  for (const name of ['approved.json', 'reference.json']) writeFileSync(join(harness, name), 'changed');
  expect(inputs()).toEqual(context);
  for (const name of ['package.json', 'package-lock.json', 'node_modules/index.js', 'scripts/differential/run.mjs']) {
    writeFileSync(join(root, name), 'changed');
    expect(() => readRecording(dir, inputs(), false)).toThrow('inputs changed');
    writeFileSync(join(root, name), '{}');
  }
  for (const changed of [
    { suite: 'full' }, { cases: {} }, { seeds: [1] }, { grammarSeeds: [2] },
    { compilers: { ...context.compilers, reference: { fingerprint: { distHash: 'new' } } } },
  ]) expect(() => readRecording(dir, { ...context, ...changed }, false)).toThrow('inputs changed');
  vi.stubEnv('NODE_OPTIONS', '--changed');
  expect(() => readRecording(dir, inputs(), false)).toThrow('inputs changed');
});
