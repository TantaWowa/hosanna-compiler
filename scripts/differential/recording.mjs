import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { join, relative, sep } from 'node:path';
import { inputHash } from './build.mjs';
import { seeds } from './cases.mjs';
import { digest } from './compare.cjs';
import { grammarSeeds } from './generated.mjs';

const hash = value => digest(JSON.stringify(value));
const fileHash = file => digest(readFileSync(file));
const caseHash = fixture => hash([inputHash(fixture), fixture]);

function installed(root) {
  const files = [];
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (item.isDirectory()) continue;
    const file = join(item.parentPath, item.name);
    const name = relative(root, file);
    if (name.startsWith('.vite' + sep)) continue;
    if (item.isSymbolicLink()) {
      assert(realpathSync(file).startsWith(root + sep), 'Use a self-contained npm ci installation');
      files.push([name, 'link', readlinkSync(file)]);
    } else {
      assert(item.isFile(), 'Unexpected dependency file: ' + name);
      files.push([name, fileHash(file)]);
    }
  }
  return hash(files.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

export function captureInputs(versions, selected, values, harness = import.meta.dirname) {
  const modules = new Map();
  function dependencies(root) {
    const path = realpathSync(join(root, 'node_modules'));
    if (!modules.has(path)) modules.set(path, installed(path));
    return {
      manifest: fileHash(join(root, 'package.json')), lock: fileHash(join(root, 'package-lock.json')),
      installed: modules.get(path),
    };
  }
  const sources = readdirSync(harness).filter(name => /\.([mc]?js|json)$/.test(name) &&
    name !== 'reference.json' && name !== 'approved.json').sort();
  const environment = ['HOME', 'PATH', 'NODE_PATH', 'NODE_OPTIONS', 'LANG', 'LC_ALL', 'TZ'];
  return {
    compilers: Object.fromEntries(Object.entries(versions).map(([side, { cwd, fingerprint }]) => [
      side, { cwd, fingerprint, dependencies: dependencies(cwd) },
    ])),
    harness: hash(sources.map(name => [name, fileHash(join(harness, name))])),
    dependencies: dependencies(join(harness, '../..')),
    node: process.version, platform: process.platform, release: release(), arch: process.arch,
    environment: hash([process.execPath, process.versions, process.execArgv, ...environment.map(key => process.env[key])]),
    seeds, grammarSeeds, suite: values.suite, group: values.group, single: values.case?.length === 1,
    cases: Object.fromEntries(selected.map(fixture => [fixture.id, caseHash(fixture)])),
  };
}

function checkCase(row, fixture, inputs) {
  assert(inputs.cases[fixture.id] === caseHash(fixture) && row.id === fixture.id && row.group === fixture.group &&
    row.inputHash === inputHash(fixture), 'Wrong case: ' + fixture.id);
  const sides = Object.keys(inputs.compilers).filter(side => side !== 'cleanup' || fixture.broken);
  assert.deepEqual(Object.keys(row.snapshots), sides, 'Missing comparison side for ' + row.id);
  const steps = ['initial'];
  if (fixture.broken) {
    if (fixture.edited) steps.push('edited');
    steps.push('failed', 'repaired');
    steps.push(...steps.slice(1).map(name => 'clean' + name[0].toUpperCase() + name.slice(1)));
  }
  for (const side of sides) {
    const runs = row.snapshots[side];
    assert.deepEqual(Object.keys(runs), steps, 'Incomplete ' + side + ' sequence for ' + row.id);
    for (const [step, run] of Object.entries(runs)) {
      assert(Number.isInteger(run.exit) && Array.isArray(run.diagnostics) && Array.isArray(run.displayed) &&
        Array.isArray(run.received) && typeof run.stderr === 'string' && run.files && run.metadata &&
        Number.isInteger(run.dropped?.stdout) && Number.isInteger(run.dropped?.stderr) &&
        (run.exit || Array.isArray(run.runtime)) && (!fixture.edited || Number.isInteger(run.reused)),
      'Incomplete ' + side + '.' + step + ' for ' + row.id);
    }
  }
}

export function startRecording(dir, inputs, details) {
  mkdirSync(dir, { mode: 0o700 });
  mkdirSync(join(dir, 'checksums'));
  const manifest = JSON.stringify({ schema: 1, id: randomUUID(), inputs, ...details }, null, 2) + '\n';
  writeFileSync(join(dir, 'manifest.json'), manifest, { flag: 'wx' });
  const key = digest(manifest);
  const remaining = new Set(Object.keys(inputs.cases));
  function write(name, value) {
    const data = JSON.stringify(value, null, 2) + '\n';
    const checksum = join(dir, 'checksums', name);
    writeFileSync(join(dir, name + '.json'), data, { flag: 'wx' });
    writeFileSync(checksum + '.tmp', hash([key, name, data]), { flag: 'wx' });
    renameSync(checksum + '.tmp', checksum);
  }
  return {
    save(fixture, row) {
      checkCase(row, fixture, inputs);
      assert(remaining.delete(row.id), 'Unexpected case: ' + row.id);
      write(row.id, row);
    },
    finish(summary) {
      assert(!remaining.size && summary.cases === Object.keys(inputs.cases).length, 'Incomplete comparison');
      write('summary', summary);
    },
  };
}

export function readRecording(dir, inputs, recheck) {
  const manifest = readFileSync(join(dir, 'manifest.json'), 'utf8');
  const source = JSON.parse(manifest);
  assert(source.schema === 1 && hash(source.inputs) === hash(inputs), 'Recording inputs changed. Run a fresh comparison.');
  assert(recheck || source.mode !== 'recheck', 'Resume the original comparison, not an expectation recheck.');
  const key = digest(manifest);
  function read(name) {
    const data = readFileSync(join(dir, name + '.json'), 'utf8');
    const checksum = readFileSync(join(dir, 'checksums', name), 'utf8');
    assert(checksum === hash([key, name, data]), 'Corrupt recording: ' + name);
    return JSON.parse(data);
  }
  const complete = existsSync(join(dir, 'checksums', 'summary'));
  assert(!recheck || complete, 'Rechecking requires a complete recording. Resume the interrupted comparison first.');
  if (complete) assert.equal(read('summary').cases, Object.keys(inputs.cases).length, 'Incomplete recording');
  return {
    id: source.id,
    get(fixture) {
      if (!complete && !existsSync(join(dir, 'checksums', fixture.id))) return;
      const row = read(fixture.id);
      checkCase(row, fixture, inputs);
      return row;
    },
  };
}
