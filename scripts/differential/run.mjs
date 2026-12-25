import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { project, runCase } from './build.mjs';
import { parseArgs } from 'node:util';
import { digest } from './compare.cjs';
import { corpus, seeds } from './cases.mjs';

const usage = `node scripts/differential/run.mjs --reference DIR --candidate DIR --report NEW_DIR
  [--cleanup-reference DIR] [--jobs 2] [--case ID | --group NAME]
  --list prints case IDs. --show --case ID prints its exact inputs without compiling.
  0 matched, 1 differences, 2 incomplete run.`;

function options() {
  return parseArgs({ options: {
    reference: { type: 'string' }, candidate: { type: 'string' }, report: { type: 'string' },
    'cleanup-reference': { type: 'string' }, jobs: { type: 'string', default: '2' },
    case: { type: 'string' }, group: { type: 'string' }, list: { type: 'boolean' }, show: { type: 'boolean' }, help: { type: 'boolean' },
  } }).values;
}

function compiler(path) {
  const cwd = realpathSync(path);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  assert(!git('status', '--porcelain', '--untracked-files=no'), 'Use a clean compiler checkout');
  const dist = join(cwd, 'dist');
  const revision = git('rev-parse', 'HEAD');
  const buildDate = JSON.parse(readFileSync(join(cwd, 'dist/build-info.json'))).buildDate;
  const hashes = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
    .map(item => [join(item.parentPath, item.name).slice(dist.length), digest(readFileSync(join(item.parentPath, item.name)))]);
  const fingerprint = { revision, buildDate, distHash: digest(JSON.stringify(hashes.sort())) };
  return { cwd, fingerprint };
}

function stage(root, versions) {
  const dir = mkdtempSync(join(root, 'worker-'));
  for (const [side, { cwd }] of Object.entries(versions)) {
    const dest = join(dir, side);
    mkdirSync(dest);
    cpSync(join(cwd, 'dist'), join(dest, 'dist'), { recursive: true });
    copyFileSync(join(cwd, 'package.json'), join(dest, 'package.json'));
    symlinkSync(realpathSync(join(cwd, 'node_modules')), join(dest, 'node_modules'), 'dir');
  }
  return dir;
}

function summarize(rows, versions) {
  const categories = {};
  const changed = [];
  let builds = 0;
  for (const { id, group, snapshots, differences } of rows) {
    const totals = categories[group] ??= {
      cases: 0, differences: 0, reference: { successes: 0, warnings: 0, failures: 0, multiError: 0, runtime: 0 },
      candidate: { successes: 0, warnings: 0, failures: 0, multiError: 0, runtime: 0 },
    };
    totals.cases++;
    if (Object.keys(differences).length) {
      totals.differences++;
      changed.push(id);
    }
    for (const [side, runs] of Object.entries(snapshots)) {
      builds += Object.keys(runs).length;
      if (side === 'cleanup') continue;
      for (const { exit, diagnostics, runtime } of Object.values(runs)) {
        const stats = totals[side];
        if (exit) stats.failures++;
        else {
          stats.successes++;
          if (diagnostics.some(d => d.severity === 2) && !diagnostics.some(d => d.severity === 1)) stats.warnings++;
        }
        if (diagnostics.filter(d => d.severity === 1).length > 1) stats.multiError++;
        if (runtime) stats.runtime++;
      }
    }
  }
  const revisions = Object.fromEntries(Object.entries(versions).map(([name, { fingerprint }]) => [name, fingerprint]));
  return { node: process.version, revisions, seeds, cases: rows.length, builds, categories, changed };
}

async function run() {
  const values = options();
  if (values.help) return console.log(usage);
  const selected = [...corpus()].filter(t => (!values.case || t.id === values.case) && (!values.group || t.group === values.group));
  assert(selected.length, 'No matching cases');
  if (values.list) return console.log(selected.map(t => t.id).join('\n'));
  if (values.show) {
    assert.equal(selected.length, 1, 'Specify one case with --case');
    const [fixture] = selected;
    return console.log(JSON.stringify({ inputs: project(fixture), ...fixture }, null, 2));
  }
  const jobs = Number(values.jobs);
  assert(values.reference && values.candidate && values.report && Number.isInteger(jobs) && jobs > 0 && jobs <= 16, usage);
  const versions = { reference: compiler(values.reference), candidate: compiler(values.candidate) };
  if (values['cleanup-reference']) versions.cleanup = compiler(values['cleanup-reference']);
  assert.notEqual(versions.reference.cwd, versions.candidate.cwd, 'Use separate compiler checkouts');
  const report = resolve(values.report);
  mkdirSync(report, { mode: 0o700 });
  const root = mkdtempSync(join(tmpdir(), 'hsc-differential-'));
  const rows = [];
  let next = 0;
  async function worker() {
    const dir = stage(root, versions);
    while (next < selected.length) {
      const fixture = selected[next++];
      try {
        const row = await runCase(dir, fixture, Object.keys(versions), values.case ? report : undefined);
        writeFileSync(join(report, fixture.id + '.json'), JSON.stringify(row, null, 2) + '\n', { flag: 'wx' });
        rows.push(row);
        if (Object.keys(row.differences).length) console.log(row.id, JSON.stringify(row.differences));
        if (rows.length % 100 === 0) console.log(`${rows.length}/${selected.length}`);
      } catch (error) {
        next = selected.length;
        throw new Error(`Failed to capture ${fixture.id}`, { cause: error });
      }
    }
  }
  try {
    const settled = await Promise.allSettled(Array.from({ length: Math.min(jobs, selected.length) }, worker));
    for (const result of settled) if (result.status === 'rejected') throw result.reason;
    assert.equal(rows.length, selected.length);
    for (const [key, version] of Object.entries(versions)) {
      assert.deepEqual(compiler(key === 'cleanup' ? values['cleanup-reference'] : values[key]), version,
        `${key} compiler changed during verification`);
    }
    const summary = summarize(rows.sort((a, b) => a.id.localeCompare(b.id)), versions);
    writeFileSync(join(report, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
    console.log(`${summary.cases} cases, ${summary.builds} CLI processes, ${summary.changed.length} cases with differences`);
    if (summary.changed.length) process.exitCode = 1;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
