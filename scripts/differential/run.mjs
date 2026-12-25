import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { initializesOnly } from './answers.mjs';
import { project, runCase } from './build.mjs';
import { seeds } from './cases.mjs';
import { grammarSeeds } from './generated.mjs';
import { selectCases } from './suites.mjs';
import { checkExpectation, expectations, fingerprint } from './golden.mjs';
import { compilers, workers } from './workers.mjs';

const usage = `node scripts/differential/run.mjs (--reference DIR | --golden) --candidate DIR --report NEW_DIR
  [--suite local|legacy|focused|generated|edits|regressions|upstream|full] [--upstream DIR]
  [--cleanup-reference DIR] [--jobs 2] [--case ID | --group NAME]
  --list prints case IDs. --show --case ID prints its exact inputs without compiling.
  0 matched, 1 differences or runtime failures, 2 incomplete run.`;

function options() {
  return parseArgs({ options: {
    golden: { type: 'boolean' }, reference: { type: 'string' }, candidate: { type: 'string' }, report: { type: 'string' },
    'cleanup-reference': { type: 'string' }, jobs: { type: 'string', default: '2' },
    suite: { type: 'string', default: 'local' }, upstream: { type: 'string' },
    case: { type: 'string' }, group: { type: 'string' }, list: { type: 'boolean' }, show: { type: 'boolean' }, help: { type: 'boolean' },
  } }).values;
}

function summarize(rows, versions) {
  const categories = {};
  const changed = [];
  const runtimeFailures = [];
  const initializationOnly = [];
  let builds = 0;
  for (const { id, group, snapshots, differences, runtimeFailures: failures, initializesOnly } of rows) {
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
      builds += Object.keys(runs).length;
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
  return { node: process.version, revisions, seeds, grammarSeeds, cases: rows.length, builds, categories, changed, runtimeFailures, initializationOnly };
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
  const expected = values.golden ? expectations() : undefined;
  if (expected && values.suite === 'full' && !values.case && !values.group) {
    assert.deepEqual(new Set(selected.map(f => f.id)), new Set(expected.keys()), 'Full corpus and golden IDs differ');
  }
  const versions = compilers(values);
  const parser = side => join(versions[side].cwd, 'node_modules', '@babel', 'parser', 'lib', 'index.js');
  const report = resolve(values.report);
  mkdirSync(report, { mode: 0o700 });
  const rows = [];
  await workers(jobs, versions, selected, async (dir, fixture) => {
    const row = await runCase(dir, fixture, Object.keys(versions), values.case ? report : undefined);
    if (expected) {
      checkExpectation(row, expected, dir, parser('candidate'));
    } else {
      row.fingerprints = Object.fromEntries(Object.entries(row.snapshots).map(([side, snapshots]) => [
        side, fingerprint(row.inputHash, snapshots, join(dir, 'compiler', 'dist'), join(dir, row.id), parser(side)),
      ]));
    }
    row.initializesOnly = initializesOnly(fixture) && Object.values(row.snapshots).some(side => side.initial.runtime);
    writeFileSync(join(report, fixture.id + '.json'), JSON.stringify(row, null, 2) + '\n', { flag: 'wx' });
    rows.push(row);
    if (Object.keys(row.differences).length) console.log(row.id, JSON.stringify(row.differences));
    if (rows.length % 100 === 0) console.log(`${rows.length}/${selected.length}`);
  });
  assert.equal(rows.length, selected.length);
  const summary = summarize(rows.sort((a, b) => a.id.localeCompare(b.id)), versions);
  summary.suite = values.suite;
  writeFileSync(join(report, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
  console.log(`${summary.cases} cases, ${summary.builds} CLI processes, ${summary.changed.length} cases with differences`);
  if (summary.runtimeFailures.length) console.log(`${summary.runtimeFailures.length} cases with runtime failures`);
  if (summary.changed.length || summary.runtimeFailures.length) process.exitCode = 1;
}

run().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
