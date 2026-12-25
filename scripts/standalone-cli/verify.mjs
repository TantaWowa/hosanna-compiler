import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { SourceMapConsumer } from 'source-map';
import { accepted, rejected } from './cases.mjs';

if (process.argv.length !== 3) throw new Error('Usage: node scripts/standalone-cli/verify.mjs <compiler-directory>');
const cli = resolve(process.argv[2], 'dist/cli.js');
assert.ok(existsSync(cli), 'Build the target compiler first: ' + cli);
const capture = new URL('./capture.mjs', import.meta.url).href;

function compile(t, { text, options = {} }) {
  const cwd = mkdtempSync(join(tmpdir(), 'hsc-standalone-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, 'main.ts'), text);
  writeFileSync(join(cwd, 'hsconfig.json'), JSON.stringify({
    cwd: '.', rootDir: '.', outDir: 'output/components', files: ['*.ts'], tsConfig: './tsconfig.json',
    sourceGenerationOptions: { sourceMode: 'bundle', bundlePath: '../source', xmlScriptTemplates: [] },
    transpileOptions: options,
  }));
  writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { noEmit: true, skipLibCheck: true, types: [], target: 'ES2022', experimentalDecorators: true },
    include: ['*.ts'],
  }));
  const run = spawnSync(process.execPath, ['--import', capture, cli, '--project', 'hsconfig.json'], {
    cwd, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '0', TZ: 'UTC', HSC_EMITTER: 'js' },
  });
  if (run.error) throw run.error;
  const log = run.stdout + '\n' + run.stderr;
  assert.ok(run.output[3], log);
  const diagnostics = JSON.parse(run.output[3]);
  const printed = log.split(/\r?\n/).filter(line => / - (error|warning|info|hint|transpileError) /.test(line));
  const out = join(cwd, 'output');
  const files = existsSync(out) ? readdirSync(out, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory()).map(entry => relative(out, join(entry.parentPath, entry.name))).sort() : [];
  return { cwd, out, files, diagnostics, printed, status: run.status, log };
}

for (const fixture of rejected) {
  test(fixture.name, t => {
    const { code, message, start, end } = fixture;
    const run = compile(t, fixture);
    assert.equal(run.status, 1, run.log);
    assert.deepEqual(run.diagnostics, [{
      file: 'main.ts', severity: 1, code, message,
      range: { start: { line: 1, character: start }, end: { line: 1, character: end } },
      ...(code.startsWith('TS') ? { source: 'typescript' } : {}),
    }]);
    const header = `main.ts lines 1-1, cols ${start}-${end} - error ${code}: ${message}`;
    assert.deepEqual(run.printed, [header, header]);
    assert.deepEqual(run.files, []);
  });
}

async function checkMapping(out, { text, mapping }) {
  const bundle = join(out, 'source/source-0.brs');
  const map = JSON.parse(readFileSync(bundle + '.map', 'utf8'));
  assert.deepEqual(map.sources, ['main.ts']);
  assert.deepEqual(map.sourcesContent, [text]);
  const { statement, token, line, column } = mapping;
  const lines = readFileSync(bundle, 'utf8').split('\n');
  const row = lines.findIndex(s => s.includes(statement));
  assert.ok(row >= 0, statement);
  await SourceMapConsumer.with(map, null, consumer => {
    const position = consumer.originalPositionFor({ line: row + 1, column: lines[row].indexOf(token) });
    assert.equal(position.source, consumer.sources[0]);
    assert.equal(position.line, line);
    assert.equal(position.column, column);
    assert.ok(text.split(/\r?\n/)[line - 1].startsWith(token, column));
  });
}

async function checkRuntime({ cwd, out, files }, { call, result }) {
  const require = createRequire(cli);
  require('./test-utils/canvas-fallback.js').installCanvasFallback();
  const entry = join(dirname(require.resolve('brs-engine/package.json')), 'bin/brs.node.js');
  delete require.cache[entry];
  const brs = require(entry);
  const main = join(cwd, 'assert.brs');
  writeFileSync(main, [
    'function main()', '  hs_createTypeMap()', '  hs_core_init()',
    `  print "RESULT:"; FormatJson(${call})`, 'end function', '',
  ].join('\n'));
  const errors = [];
  const values = [];
  const exits = [];
  brs.registerCallback(message => {
    if (typeof message !== 'string') return;
    if (message.startsWith('error,')) errors.push(message);
    if (message.startsWith('print,RESULT:')) values.push(JSON.parse(message.slice('print,RESULT:'.length)));
    if (message.startsWith('end,')) exits.push(message.slice('end,'.length).trim());
  });
  const scripts = files.filter(file => file.endsWith('.brs')).map(file => join(out, file));
  await brs.executeFile(brs.createPayloadFromFiles([main, ...scripts], {}));
  assert.deepEqual(errors, []);
  assert.deepEqual(values, [result]);
  assert.deepEqual(exits, ['EXIT_USER_NAV']);
}

for (const fixture of accepted) {
  test(fixture.name, async t => {
    const run = compile(t, fixture);
    assert.equal(run.status, 0, run.log);
    assert.deepEqual(run.diagnostics, []);
    assert.deepEqual(run.printed, []);
    assert.deepEqual(run.files, ['components/.hosanna-build-cache', ...Object.keys(fixture.hashes)].sort());
    for (const [file, expected] of Object.entries(fixture.hashes)) {
      const hash = createHash('sha256').update(readFileSync(join(run.out, file))).digest('hex');
      assert.equal(hash, expected, file);
    }
    await checkMapping(run.out, fixture);
    await checkRuntime(run, fixture);
  });
}
