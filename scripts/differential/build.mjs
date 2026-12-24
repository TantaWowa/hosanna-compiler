import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  closeSync, cpSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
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

async function execute(cwd, argv) {
  const trace = join(cwd, 'trace.json');
  const fd = openSync(trace, 'w');
  let child;
  try {
    child = spawn(process.execPath, argv, {
      cwd, stdio: ['ignore', 'pipe', 'pipe', fd], timeout: 180000,
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME, TZ: 'UTC', FORCE_COLOR: '0',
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

export async function build(cwd, cli, fixture) {
  const args = ['--require', fileURLToPath(new URL('capture-cli.cjs', import.meta.url)), cli, '--project', 'hsconfig.json'];
  const { exit, trace, stdout, stderr } = await execute(cwd, args);
  const output = join(cwd, 'output');
  const received = trace.displayed.map((text, index) => {
    const offset = trace.offsets[index];
    assert(Number.isInteger(offset), 'Missing stdout offset');
    return stdout.subarray(offset, offset + Buffer.byteLength(text)).toString();
  });
  const result = capture({ output, exit, ...trace, received, stderr: stderr.toString() });
  result.dropped = { stdout: trace.stdoutBytes - stdout.length, stderr: trace.stderrBytes - stderr.length };
  if (!exit && fixture.expected !== undefined) {
    const runner = fileURLToPath(new URL('runtime.mjs', import.meta.url));
    const run = await execute(cwd, [runner, cli, fixture.member ?? 'probe(7)']);
    assert.equal(run.exit, 0, run.stderr.toString());
    result.runtime = run.trace;
  }
  return result;
}

function clean(cwd) {
  for (const name of ['output', 'node_modules', 'entry.brs', 'trace.json']) rmSync(join(cwd, name), { recursive: true, force: true });
}

function runtimeMatches({ runtime }, expected) {
  const prints = runtime?.filter(s => s.startsWith('print,RESULT:'));
  return prints?.length === 1 && !runtime.some(s => s.startsWith('error,')) &&
    runtime.filter(s => s.startsWith('end,')).join('').trim() === 'end,EXIT_USER_NAV' &&
    prints[0].trim() === `print,RESULT:[${expected}]`;
}

export async function runCase(root, fixture, sides, evidence) {
  const { group, id, files, broken, repaired, expected } = fixture;
  const cwd = join(root, id);
  mkdirSync(cwd);
  const inputs = project(fixture);
  const snapshots = {};
  const differences = {};
  function check(key, a, b) {
    const result = compare(a, b);
    if (result.length) differences[key] = result;
  }
  try {
    for (const [file, contents] of Object.entries(inputs)) writeFileSync(join(cwd, file), contents);
    const main = join(cwd, 'main.ts');
    const active = join(root, 'compiler');
    const cli = join(active, 'dist/cli.js');
    for (const side of sides) {
      if (side === 'cleanup' && !broken) continue;
      renameSync(join(root, side), active);
      clean(cwd);
      if (broken) writeFileSync(main, files['main.ts']);
      const current = snapshots[side] = {};
      async function record(step) {
        let snapshot;
        try {
          snapshot = current[step] = await build(cwd, cli, fixture);
        } catch (error) {
          throw new Error(`Unable to run ${side} ${step}`, { cause: error });
        }
        if (snapshot.dropped.stdout !== 0 || snapshot.dropped.stderr !== 0 ||
            snapshot.displayed.some((text, i) => snapshot.received[i] !== text)) {
          differences[side + '.' + step + '.stream'] = [snapshot.dropped];
        }
        const names = Object.keys(snapshot.files);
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
      if (expected !== undefined && !runtimeMatches(current.initial, expected)) {
        differences[side + '.runtime'] = [`Expected probe(7) to return ${expected}`];
      }
      if (broken) {
        for (const [step, text] of Object.entries({ failed: broken, repaired, cleanFailed: broken, cleanRepaired: repaired })) {
          if (step.startsWith('clean')) clean(cwd);
          writeFileSync(main, text);
          await record(step);
        }
        const exits = Object.values(current).map(snapshot => snapshot.exit);
        if (exits.join() !== '0,1,0,1,0') differences[side + '.exits'] = [`Unexpected recovery exits ${exits}`];
        check(side + '.failed', current.cleanFailed, current.failed);
        check(side + '.repaired', current.cleanRepaired, current.repaired);
      }
      renameSync(active, join(root, side));
    }
    for (const [step, reference] of Object.entries(snapshots.reference)) {
      check(step, reference, snapshots.candidate[step]);
      if (snapshots.cleanup) check('cleanup.' + step + '.candidate', snapshots.cleanup[step], snapshots.candidate[step]);
    }
    return { id, group, inputHash: digest(JSON.stringify([inputs, broken, repaired])), snapshots, differences };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
