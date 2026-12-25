import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { answersFor } from './answers.mjs';
import { checkRuntime } from './probes.mjs';
import { capture, compare, digest } from './compare.cjs';

const placeholder = '<!-- SCRIPTS -->';
export function project({ files, config }) {
  const hsconfig = {
    cwd: '.', rootDir: '.', outDir: 'output/components', files: ['*.ts', 'probe.xml'],
    tsConfig: './tsconfig.json', ...config,
    sourceGenerationOptions: {
      platform: 'roku', sourceMode: 'bundle', bundlePath: '../source',
      xmlScriptTemplates: [{ path: 'probe.xml', scriptPlaceholder: placeholder, scope: ['all'] }],
      ...config.sourceGenerationOptions,
    },
  };
  const tsconfig = {
    compilerOptions: { noEmit: true, skipLibCheck: true, types: [], target: 'ES2022', experimentalDecorators: true },
    include: ['*.ts'],
  };
  return {
    ...files,
    'probe.xml': `<component name="Probe" extends="Group">\n${placeholder}\n</component>\n`,
    'hsconfig.json': JSON.stringify(hsconfig),
    'tsconfig.json': JSON.stringify(tsconfig),
    'diagnostics.json': '{}',
  };
}

async function execute(cwd, argv, env = {}) {
  const trace = join(cwd, 'trace.json');
  const fd = openSync(trace, 'w');
  let child;
  try {
    child = spawn(process.execPath, argv, {
      cwd, stdio: ['ignore', 'pipe', 'pipe', fd], timeout: 180000,
      env: {
        ...env, PATH: process.env.PATH, HOME: process.env.HOME, TZ: 'UTC', FORCE_COLOR: '0',
        HSC_EMITTER: 'js', HSC_CONFIG: join(cwd, 'diagnostics.json'),
      },
    });
  } finally {
    closeSync(fd);
  }
  const out = [];
  const err = [];
  child.stdout.on('data', chunk => out.push(chunk));
  child.stderr.on('data', chunk => err.push(chunk));
  const [exit, signal] = await once(child, 'close');
  const stdout = Buffer.concat(out);
  const stderr = Buffer.concat(err);
  assert.equal(signal, null, `Child interrupted by ${signal}\n${stderr}`);
  const json = readFileSync(trace, 'utf8');
  assert(json, `No compiler or engine trace (exit ${exit})\n${stderr}`);
  return { exit, trace: JSON.parse(json), stdout, stderr };
}

export class TrialExitMismatch extends Error {}

export async function build(cwd, cli, fixture, originalExit) {
  const args = ['--require', fileURLToPath(new URL('capture-cli.cjs', import.meta.url)), cli, '--project', 'hsconfig.json'];
  const { exit, trace, stdout, stderr } = await execute(cwd, args, fixture.edited ? { HSC_TRACE_CACHE: '1' } : {});
  if (originalExit !== undefined && originalExit !== exit) {
    throw new TrialExitMismatch('Trial exited with ' + exit + ' instead of ' + originalExit);
  }
  const output = join(cwd, 'output');
  const received = trace.displayed.map((text, index) => {
    const offset = trace.offsets[index];
    assert(Number.isInteger(offset), 'Missing stdout offset');
    return stdout.subarray(offset, offset + Buffer.byteLength(text)).toString();
  });
  const result = capture({ output, exit, ...trace, received, stderr: stderr.toString() });
  if (fixture.edited) result.reused = trace.reused;
  result.dropped = { stdout: trace.stdoutBytes - stdout.length, stderr: trace.stderrBytes - stderr.length };
  if (!exit && (fixture.group || fixture.expected !== undefined)) {
    assert(!fixture.parseOnly, 'Unexpected success for parse-negative input, refusing execution');
    const runner = fileURLToPath(new URL('runtime.mjs', import.meta.url));
    const { id = 'standalone', group = 'standalone', member, probe, declarations } = fixture;
    const run = await execute(cwd, [runner, cli, JSON.stringify({ id, group, member, probe, declarations })]);
    assert.equal(run.exit, 0, run.stderr.toString());
    result.runtime = run.trace;
  }
  return result;
}

function clean(cwd) {
  for (const name of ['output', 'node_modules', 'entry.brs', 'trace.json']) rmSync(join(cwd, name), { recursive: true, force: true });
}

export function inputHash(fixture) {
  const steps = [project(fixture), fixture.broken, fixture.repaired];
  if (fixture.edited) steps.push(fixture.edited);
  return digest(JSON.stringify(steps));
}

export async function runCase(root, fixture, sides, evidence, originalSnapshots) {
  const { group, id, files, edited, broken, repaired, expected } = fixture;
  const cwd = join(root, id);
  const active = join(root, 'compiler');
  let staged;
  mkdirSync(cwd);
  const inputs = project(fixture);
  const snapshots = {};
  const differences = {};
  const runtimeFailures = {};
  function check(key, a, b) {
    const result = compare(a, b);
    if (result.length) differences[key] = result;
  }
  try {
    for (const [file, contents] of Object.entries(inputs)) writeFileSync(join(cwd, file), contents);
    const main = join(cwd, 'main.ts');
    const cli = join(active, 'dist/cli.js');
    for (const side of sides) {
      if (side === 'cleanup' && !broken) continue;
      renameSync(join(root, side), active);
      staged = side;
      clean(cwd);
      if (broken) writeFileSync(main, files['main.ts']);
      const current = snapshots[side] = {};
      async function record(step) {
        let snapshot;
        try {
          snapshot = current[step] = await build(cwd, cli, fixture, originalSnapshots?.[side][step].exit);
        } catch (error) {
          throw new Error(`Unable to run ${side} ${step}`, { cause: error });
        }
        if (snapshot.dropped.stdout !== 0 || snapshot.dropped.stderr !== 0 ||
            snapshot.displayed.some((text, i) => snapshot.received[i] !== text)) {
          differences[side + '.' + step + '.stream'] = [snapshot.dropped];
        }
        if (step === 'initial' && fixture.expectedExit !== undefined && fixture.expectedExit !== snapshot.exit) {
          differences[side + '.exit'] = [`Expected ${fixture.expectedExit}, got ${snapshot.exit}`];
        }
        if (!snapshot.exit) {
          const problem = checkRuntime(snapshot.runtime, answersFor(fixture, step));
          if (problem) runtimeFailures[side + '.' + step] = problem;
        } else if (step === 'initial' && expected !== undefined) {
          differences[side + '.runtime'] = ['Compiler rejected an executable example'];
        }
        const names = Object.keys(snapshot.files);
        if (snapshot.exit && names.length) differences[side + '.' + step + '.outputsOnFailure'] = names;
        if (!snapshot.exit) {
          const missing = [];
          if (!names.includes('components/probe.xml')) missing.push('XML');
          if (!names.some(name => name.endsWith('.brs'))) missing.push('BrightScript');
          if (group === 'maps' && !names.some(name => name.endsWith('.map'))) missing.push('map');
          if (missing.length) differences[side + '.' + step + '.missing'] = missing;
        }
        const output = join(cwd, 'output');
        if (evidence && existsSync(output)) cpSync(output, join(evidence, side, step), { recursive: true });
      }
      await record('initial');
      if (broken) {
        const sequence = [
          ['failed', broken],
          ['repaired', repaired],
        ];
        if (edited) sequence.unshift(['edited', edited]);
        for (const reset of [false, true]) {
          for (const [name, text] of sequence) {
            const step = reset ? 'clean' + name[0].toUpperCase() + name.slice(1) : name;
            if (reset) clean(cwd);
            writeFileSync(main, text);
            await record(step);
            if (reset) check(side + '.' + name, current[step], current[name]);
          }
        }
        const exits = Object.values(current).map(snapshot => snapshot.exit);
        if (exits.join() !== (edited ? '0,0,1,0,0,1,0' : '0,1,0,1,0')) {
          differences[side + '.exits'] = [`Unexpected recovery exits ${exits}`];
        }
        if (edited && !(current.edited.reused > 0 && current.cleanEdited.reused === 0)) {
          differences[side + '.reuse'] = ['Expected module reuse only in the warm edit'];
        }
      }
      renameSync(active, join(root, side));
      staged = undefined;
    }
    for (const [step, reference] of Object.entries(snapshots.reference ?? {})) {
      check(step, reference, snapshots.candidate[step]);
      if (snapshots.cleanup) check('cleanup.' + step + '.candidate', snapshots.cleanup[step], snapshots.candidate[step]);
    }
    return { id, group, inputHash: inputHash(fixture), snapshots, differences, runtimeFailures };
  } finally {
    if (staged) renameSync(active, join(root, staged));
    rmSync(cwd, { recursive: true, force: true });
  }
}
