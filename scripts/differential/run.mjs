import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { initializesOnly } from './answers.mjs';
import { project, runCase } from './build.mjs';
import { seeds } from './cases.mjs';
import { digest } from './compare.cjs';
import { grammarSeeds } from './generated.mjs';
import { selectCases } from './suites.mjs';
import { checkExpectation, checkFingerprint, expectations, fingerprint } from './golden.mjs';
import { captureInputs, readRecording, startRecording } from './recording.mjs';
import { compilers, workers } from './workers.mjs';

const usage = `node scripts/differential/run.mjs (--reference DIR | --golden) --candidate DIR --report NEW_DIR
  [--suite local|legacy|focused|generated|edits|regressions|upstream|full] [--upstream DIR]
  [--cleanup-reference DIR] [--jobs 2] [--case ID ... | --group NAME]
  [--resume OLD_REPORT | --recheck COMPLETE_REPORT]
  Resume reruns unfinished cases. Recheck applies current golden expectations without running a compiler.
  --list prints case IDs. --show --case ID prints its exact inputs without compiling.
  0 matched, 1 differences or runtime failures, 2 incomplete run.`;

function options() {
  return parseArgs({ options: {
    golden: { type: 'boolean' }, reference: { type: 'string' }, candidate: { type: 'string' }, report: { type: 'string' },
    'cleanup-reference': { type: 'string' }, jobs: { type: 'string', default: '2' },
    suite: { type: 'string', default: 'local' }, upstream: { type: 'string' },
    resume: { type: 'string' }, recheck: { type: 'string' },
    case: { type: 'string', multiple: true }, group: { type: 'string' },
    list: { type: 'boolean' }, show: { type: 'boolean' }, help: { type: 'boolean' },
  } }).values;
}

export function summarize(rows, versions, recorded, mode, source) {
  const categories = {};
  const changed = [];
  const rawChanged = [];
  const goldenChanged = [];
  const runtimeFailures = [];
  const initializationOnly = [];
  const counts = () => ({ cases: 0, builds: 0, engines: 0 });
  const work = { mode, source, fresh: counts(), recorded: counts(), recordedIds: [...recorded].sort() };
  for (const { id, group, snapshots, differences, runtimeFailures: failures, initializesOnly } of rows) {
    const cost = recorded.has(id) ? work.recorded : work.fresh;
    cost.cases++;
    if (differences.golden) goldenChanged.push(id);
    if (Object.keys(differences).some(key => key !== 'golden')) rawChanged.push(id);
    if (initializesOnly) initializationOnly.push(id);
    if (Object.keys(failures).length) runtimeFailures.push(id);
    const totals = categories[group] ??= {
      cases: 0, differences: 0, reference: { successes: 0, warnings: 0, failures: 0, multiError: 0, runtime: 0, runtimeFailures: 0 },
      candidate: { successes: 0, warnings: 0, failures: 0, multiError: 0, runtime: 0, runtimeFailures: 0 },
    };
    totals.cases++;
    if (Object.keys(differences).length) {
      totals.differences++;
      changed.push(id);
    }
    for (const [side, runs] of Object.entries(snapshots)) {
      cost.builds += Object.keys(runs).length;
      cost.engines += Object.values(runs).filter(run => run.runtime).length;
      if (side === 'cleanup') continue;
      for (const [step, { exit, diagnostics, runtime }] of Object.entries(runs)) {
        const stats = totals[side];
        if (exit) stats.failures++;
        else {
          stats.successes++;
          if (diagnostics.some(d => d.severity === 2) && !diagnostics.some(d => d.severity === 1)) stats.warnings++;
        }
        if (diagnostics.filter(d => d.severity === 1).length > 1) stats.multiError++;
        if (runtime) stats.runtime++;
        if (failures[side + '.' + step]) stats.runtimeFailures++;
      }
    }
  }
  const revisions = Object.fromEntries(Object.entries(versions).map(([name, { fingerprint }]) => [name, fingerprint]));
  return {
    node: process.version, revisions, seeds, grammarSeeds, cases: rows.length, builds: work.fresh.builds + work.recorded.builds, work,
    categories, changed, rawChanged, goldenChanged, runtimeFailures, initializationOnly,
  };
}

async function run() {
  const values = options();
  if (values.help) return console.log(usage);
  const selected = selectCases(values);
  if (values.list) return console.log(selected.map(t => t.id).join('\n'));
  if (values.show) {
    assert.equal(selected.length, 1, 'Specify one case with --case');
    const [fixture] = selected;
    return console.log(JSON.stringify({ inputs: project(fixture), ...fixture }, null, 2));
  }
  const jobs = Number(values.jobs);
  assert(!!values.reference !== !!values.golden && values.candidate && values.report, usage);
  assert(!values.golden || !values['cleanup-reference'], usage);
  assert(values.resume !== '' && values.recheck !== '' && !(values.resume && values.recheck), usage);
  const expected = values.golden || values.recheck ? expectations() : undefined;
  if (expected && values.suite === 'full' && !values.case && !values.group) {
    assert.deepEqual(new Set(selected.map(f => f.id)), new Set(expected.keys()), 'Full corpus and golden IDs differ');
  }
  const versions = compilers(values);
  const parser = side => join(versions[side].cwd, 'node_modules', '@babel', 'parser', 'lib', 'index.js');
  const report = resolve(values.report);
  const mode = values.recheck ? 'recheck' : values.resume ? 'resume' : 'fresh';
  const inputs = captureInputs(versions, selected, values);
  const directory = values.recheck || values.resume;
  const previous = directory && readRecording(resolve(directory), inputs, !!values.recheck);
  const source = previous && { directory: resolve(directory), id: previous.id };
  const recording = startRecording(report, inputs, { mode, source, expectations: expected && digest(JSON.stringify([...expected])) });
  const rows = [];
  const recorded = new Set();
  function save(fixture, row) {
    recording.save(fixture, row);
    rows.push(row);
    if (Object.keys(row.differences).length) console.log(row.id, JSON.stringify(row.differences));
    if (rows.length % 100 === 0) console.log(`${rows.length}/${selected.length}`);
  }
  const pending = [];
  for (const fixture of selected) {
    const row = previous?.get(fixture);
    if (!row) {
      pending.push(fixture);
      continue;
    }
    if (expected) checkFingerprint(row, expected, row.fingerprints?.candidate ?? row.golden?.actual);
    recorded.add(row.id);
    save(fixture, row);
  }
  assert(!values.recheck || !pending.length, 'Incomplete recording');
  await workers(jobs, versions, pending, async (dir, fixture) => {
    const row = await runCase(dir, fixture, Object.keys(versions), inputs.single ? report : undefined);
    if (expected) {
      checkExpectation(row, expected, dir, parser('candidate'));
    } else {
      row.fingerprints = Object.fromEntries(Object.entries(row.snapshots).map(([side, snapshots]) => [
        side, fingerprint(row.inputHash, snapshots, join(dir, 'compiler', 'dist'), join(dir, row.id), parser(side)),
      ]));
    }
    row.initializesOnly = initializesOnly(fixture) && Object.values(row.snapshots).some(side => side.initial.runtime);
    save(fixture, row);
  });
  assert.deepEqual(captureInputs(versions, selected, values), inputs, 'Inputs changed during verification');
  if (expected) assert.deepEqual(expectations(), expected, 'Expectations changed during verification');
  const summary = summarize(rows.sort((a, b) => a.id.localeCompare(b.id)), versions, recorded, mode, source);
  summary.suite = values.suite;
  recording.finish(summary);
  const { fresh, recorded: reused } = summary.work;
  console.log(`${mode}: ${fresh.cases} fresh cases (${fresh.builds} CLI, ${fresh.engines} engine processes), ` +
    `${reused.cases} recorded cases (${reused.builds} builds), ${summary.changed.length} cases with differences`);
  if (summary.runtimeFailures.length) console.log(`${summary.runtimeFailures.length} cases with runtime failures`);
  if (summary.changed.length || summary.runtimeFailures.length) process.exitCode = 1;
}

if (import.meta.main) run().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
