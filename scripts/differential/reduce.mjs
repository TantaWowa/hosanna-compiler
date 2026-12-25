import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import ts from 'typescript';
import { inputHash, runCase, TrialExitMismatch } from './build.mjs';
import { typeScriptDiagnostics } from './diagnostics.mjs';
import { shrink } from './shrink.mjs';
import { selectCases } from './suites.mjs';
import { compilers, workers } from './workers.mjs';

const { values } = parseArgs({ options: {
  reference: { type: 'string' }, candidate: { type: 'string' }, input: { type: 'string' }, output: { type: 'string' },
  jobs: { type: 'string', default: '2' }, case: { type: 'string' }, upstream: { type: 'string' }, suite: { type: 'string' },
} });
const read = name => JSON.parse(readFileSync(join(values.input, name + '.json')));
const save = (name, data) => writeFileSync(join(values.output, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const diagnostics = typeScriptDiagnostics();
const codes = records => records.map(d => d.code);
const bytes = files => Object.values(files).reduce((n, text) => n + Buffer.byteLength(text), 0);

function parseFailure(parser, text) {
  try {
    parser.parse(text, {
      sourceType: 'module', plugins: ['typescript', 'nullishCoalescingOperator', 'optionalChaining',
        ['decorators', { decoratorsBeforeExport: true }], 'classProperties'],
    });
  } catch (error) {
    return error.reasonCode ?? error.name + ': ' + error.message;
  }
}

function predicate(row, files, step, reference, context) {
  const before = row.snapshots.reference[step];
  const after = row.snapshots.candidate[step];
  const target = codes(after.diagnostics);
  const signature = snapshot => [snapshot.exit, snapshot.diagnostics.map(d => [d.file, d.code, d.severity])];
  const verify = (a, b) => equal(signature(before), signature(a)) && equal(signature(after), signature(b));
  if (before.diagnostics[0]?.message.startsWith('Error occurred during Babel transpile:') &&
      after.exit === 1 && after.diagnostics.every(d => d.source === 'typescript')) {
    const parser = createRequire(join(reference, 'package.json'))('@babel/parser');
    const syntax = inputs => {
      const issues = [];
      for (const [name, text] of Object.entries(inputs)) {
        const reason = parseFailure(parser, text);
        if (!reason) continue;
        const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
        const errors = file.parseDiagnostics.map(d => 'TS' + d.code);
        issues.push({ name, reason, errors });
      }
      return issues;
    };
    const original = syntax(files);
    if (original.length) return {
      kind: 'parser',
      search: inputs => equal(syntax(inputs), original) && equal(codes(diagnostics({ ...context, ...inputs })), target),
      verify,
    };
  }
  if (before.stderr.includes('tsNode.members is not iterable')) return {
    kind: 'interface',
    search: inputs => {
      if (!inputs['main.ts']) return false;
      const file = ts.createSourceFile('main.ts', inputs['main.ts'], ts.ScriptTarget.Latest, true);
      const first = file.statements[0];
      return first && ts.isInterfaceDeclaration(first) && first.end === file.end && !file.parseDiagnostics.length &&
        (target.includes('HS-1080') === first.members.some(m => m.name && ts.isComputedPropertyName(m.name))) &&
        !diagnostics(inputs).length;
    },
    verify: (a, b) => a.stderr.includes('tsNode.members is not iterable') && verify(a, b),
  };
  if (after.diagnostics.some(d => d.message.includes('Debug Failure.'))) return {
    kind: 'typescript-crash',
    search: inputs => {
      try {
        ts.createSourceFile('main.ts', inputs['main.ts'], ts.ScriptTarget.Latest);
        return false;
      } catch (error) {
        return error.message.includes('Debug Failure.') && error.stack.includes('parseVariableDeclarationList');
      }
    },
    verify: (a, b) => verify(a, b) && b.diagnostics.some(d => d.message.includes('Debug Failure.')),
  };
  if (before.diagnostics.some(d => d.message.includes('TSFunctionType')) && !after.exit) return {
    kind: 'binding',
    search: inputs => {
      const text = inputs['main.ts'];
      if (!text || (files['main.ts'].includes('function probe') && !text.includes('function probe('))) return false;
      const source = ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true);
      const patterns = [];
      function visit(node) {
        if (ts.isFunctionTypeNode(node)) {
          for (const p of node.parameters) {
            if (ts.isObjectBindingPattern(p.name)) patterns.push('HS-1040');
            if (ts.isArrayBindingPattern(p.name)) patterns.push('HS-1041');
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
      return equal(patterns, codes(before.diagnostics)) && !diagnostics(inputs).length;
    },
    verify,
  };
  return { kind: 'cli', verify };
}

async function run() {
  const versions = compilers(values);
  const summary = read('summary');
  for (const [side, version] of Object.entries(versions)) assert.deepEqual(version.fingerprint, summary.revisions[side]);
  const changed = new Set(summary.changed);
  const selected = selectCases(values).filter(f => changed.has(f.id));
  assert.equal(selected.length, values.case ? 1 : changed.size, 'Use the same suite and upstream directory as the original report');
  mkdirSync(values.output, { mode: 0o700 });
  const reductions = [];
  const replays = new Map();
  await workers(Number(values.jobs), versions, selected, async (dir, fixture) => {
    const row = read(fixture.id);
    assert.equal(inputHash(fixture), row.inputHash, 'Original fixture changed');
    const step = Object.keys(row.differences).find(k => row.snapshots.reference[k]) ?? 'initial';
    const failure = fixture.broken && /failed/i.test(step);
    const original = failure ? { 'main.ts': fixture.broken } : fixture.files;
    const change = files => failure ? { ...fixture, broken: files['main.ts'] } : { ...fixture, files };
    const test = predicate(row, original, step, versions.reference.cwd, failure ? fixture.files : {});
    const trialErrors = [];
    if (test.search) {
      const search = test.search;
      test.search = files => {
        try {
          return search(files);
        } catch (error) {
          if (!error.message.startsWith('Debug Failure.') || !error.stack.includes('typescript.js')) throw error;
          trialErrors.push({ files, message: error.message });
          return false;
        }
      };
    }
    const replay = async files => {
      const trial = change(files);
      const key = test.kind === 'parser' && !fixture.broken ? inputHash(trial) : JSON.stringify(trial);
      if (!replays.has(key)) replays.set(key, runCase(dir, trial, ['reference', 'candidate'], undefined, row.snapshots));
      const result = await replays.get(key);
      return { ...result, id: fixture.id };
    };
    const matches = async files => {
      if (!files['main.ts'] && original['main.ts']) return false;
      if (test.search && !test.search(files)) return false;
      let result;
      try {
        result = await replay(files);
      } catch (error) {
        if (error.cause instanceof TrialExitMismatch) return false;
        if (error.cause?.message.includes('Missing main module in ' + fixture.id)) return false;
        throw error;
      }
      const a = result.snapshots.reference[step];
      const b = result.snapshots.candidate[step];
      return test.verify(a, b) && equal(result.differences, row.differences) && equal(result.runtimeFailures, row.runtimeFailures);
    };
    if (test.search && !test.search(original)) delete test.search;
    let reduced = await shrink(original, test.search ?? matches);
    if (!(await matches(reduced.files))) reduced = await shrink(original, matches);
    assert(await matches(reduced.files), 'Reduced case did not reproduce');
    const record = { id: fixture.id, kind: test.kind, before: bytes(original), after: bytes(reduced.files), trials: reduced.trials, rejectedParserCrashes: trialErrors.length };
    const result = await replay(reduced.files);
    reductions.push(record);
    save(fixture.id, { ...record, inputHash: row.inputHash, fixture: change(reduced.files), replay: result, trialErrors });
    if (reductions.length % 50 === 0) console.log(`${reductions.length}/${selected.length}`);
  });
  save('summary', { revisions: summary.revisions, replays: replays.size, reductions: reductions.sort((a, b) => a.id.localeCompare(b.id)) });
  console.log(`${reductions.length} differences reproduced, ${replays.size} distinct CLI trials`);
}

run().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
