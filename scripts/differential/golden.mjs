import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from './compare.cjs';

function portable(snapshot, dist, project, parser) {
  const { exit, diagnostics, displayed, received, runtime, files, dropped } = snapshot;
  let stderr = snapshot.stderr;
  for (const name of ['core', 'data', 'reflection']) {
    const file = `hs_bridge_${name}.brs`;
    stderr = stderr.replaceAll('Absolute path detected: ' + join(dist, file), 'Absolute path detected: <dist>/' + file);
  }
  const modulePath = diagnostics.some(d => d.code === 'TS2613') ? join(project, 'data') : undefined;
  const location = text => {
    if (modulePath) text = text.replaceAll('"' + modulePath + '"', '"<project>/data"');
    if (parser) {
      text = text.replaceAll(parser + ':', '<babel-parser>:');
      text = text.replaceAll(join(dist, 'babel', 'BabelProgram.js') + ':', '<dist>/babel/BabelProgram.js:');
    }
    return text;
  };
  return {
    exit, files, runtime, stderr, dropped,
    diagnostics: diagnostics.map(d => ({ ...d, message: location(d.message) })),
    displayed: displayed.map(location), received: received.map(location),
  };
}

export function fingerprint(inputHash, steps, dist, project, parser) {
  const outputs = Object.entries(steps).map(([key, snapshot]) => [key, portable(snapshot, dist, project, parser)]);
  return digest(JSON.stringify([inputHash, outputs]));
}

export function expectations() {
  const load = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
  const sha = (text, size) => typeof text === 'string' && text.length === size && /^[a-f0-9]+$/.test(text);
  const { cases, revision } = load('reference.json');
  const { decisions } = load('approved.json');
  assert(sha(revision, 40), 'Invalid reference revision');
  const expected = new Map();
  for (const [id, hash] of Object.entries(cases)) {
    assert(sha(hash, 64), 'Invalid reference for ' + id);
    expected.set(id, { hash, revision });
  }
  for (const { reason, cases: accepted, revision: updated } of decisions) {
    assert(reason && sha(updated, 40) && Object.keys(accepted).length, 'Missing approval rationale or revision');
    for (const [id, hash] of Object.entries(accepted)) {
      assert(sha(hash, 64) && expected.has(id) && !expected.get(id).reason && hash !== cases[id], 'Invalid approval for ' + id);
      expected.set(id, { hash, revision: updated, reason });
    }
  }
  return expected;
}

export function checkExpectation(row, expected, worker, parser) {
  const actual = fingerprint(row.inputHash, row.snapshots.candidate, join(worker, 'compiler', 'dist'), join(worker, row.id), parser);
  checkFingerprint(row, expected, actual);
}

export function checkFingerprint(row, expected, actual) {
  const pin = expected.get(row.id);
  assert(pin, 'No permanent expectation for ' + row.id);
  assert(typeof actual === 'string' && /^[a-f0-9]{64}$/.test(actual), 'Missing candidate fingerprint for ' + row.id);
  row.golden = { ...pin, actual };
  delete row.differences.golden;
  if (actual !== pin.hash) row.differences.golden = ['Output or input changed since ' + pin.revision];
}
