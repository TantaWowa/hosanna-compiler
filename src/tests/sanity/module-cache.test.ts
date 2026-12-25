import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SourceMapConsumer } from 'source-map';

let cwd: string;
const write = (file: string, text: string) => writeFileSync(path.join(cwd, file), text);
const read = (file: string) => readFileSync(path.join(cwd, file), 'utf8');

function project() {
  cwd = mkdtempSync(path.join(tmpdir(), 'hsc-modules-'));
  write('hsconfig.json', JSON.stringify({
    cwd: '.', rootDir: '.', outDir: 'output/components', files: ['*.ts'], tsConfig: './tsconfig.json',
    sourceGenerationOptions: { sourceMode: 'bundle', bundlePath: '../source', xmlScriptTemplates: [] },
  }));
  write('tsconfig.json', JSON.stringify({ compilerOptions: { noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  write('main.ts', 'export function count(): number { return 100; }');
  write('other.ts', "import { count } from './main'; export function other() { return count(); }");
  write('test.xml', '<component name="Test" extends="Group" />');
}

afterEach(() => {
  vi.unstubAllEnvs();
  if (cwd) rmSync(cwd, { recursive: true, force: true });
});

function run(script = 'dist/cli.js', ...args: string[]) {
  const result = spawnSync(process.execPath, [path.resolve(script), '--project', 'hsconfig.json', ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

function snapshot() {
  const root = path.join(cwd, 'output');
  const files = readdirSync(root, { recursive: true, withFileTypes: true });
  return Object.fromEntries(files.filter(file => file.isFile() && file.name !== '.hosanna-build-cache')
    .map(file => [path.relative(root, path.join(file.parentPath, file.name)), readFileSync(path.join(file.parentPath, file.name), 'utf8')]));
}

it('sanity: compares emitted bundles outside outDir, maps, runtime files, XML and diagnostics against a clean build', () => {
  project();
  expect(run().status).toBe(0);
  write('main.ts', 'export function count(): number { return 200; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(verified.output).toContain('Verified 6 outputs and 0 diagnostics');
  expect(read('output/source/source-0.brs')).toContain('return 200');
  expect(JSON.parse(read('output/source/source-0.brs.map')).sourcesContent).toContain(read('main.ts'));
}, 30000);

it('sanity: maps a UTF-8 byte order mark only on the first line across rebuilds', async () => {
  project();
  const input = '\uFEFFexport function count(): number { const value = 317;\r\n  return value + 921;\r\n}';
  write('main.ts', input);
  const check = async () => {
    const source = read('main.ts');
    const code = read('output/source/source-0.brs').split('\n');
    const map = JSON.parse(read('output/source/source-0.brs.map'));
    expect(map.sourcesContent[map.sources.indexOf('main.ts')]).toBe(source);
    await SourceMapConsumer.with(map, undefined, consumer => {
      for (const [i, token] of ['317', '921'].entries()) {
        const row = code.findIndex(line => line.includes(token));
        expect(row).toBeGreaterThanOrEqual(0);
        const position = consumer.originalPositionFor({ line: row + 1, column: code[row].indexOf(token) });
        expect(position).toMatchObject({ line: i + 1, column: source.split('\r\n')[i].indexOf(token) });
      }
    });
    return map;
  };
  expect(run().status).toBe(0);
  await check();
  write('other.ts', "import { count } from './main'; export function other() { return count() + 1; }");
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(edited.output).toContain('Reused 1 of 2 BrightScript modules');
  const incremental = await check();
  expect(run('dist/cli.js', '--forceRebuild').status).toBe(0);
  expect(await check()).toEqual(incremental);
  write('main.ts', input.slice(1));
  expect(run().status).toBe(0);
  await check();
  write('main.ts', input);
  expect(run().status).toBe(0);
  expect(await check()).toEqual(incremental);
}, 30000);

it('sanity: locates the first-line diagnostic after a UTF-8 byte order mark with incremental checking disabled', () => {
  project();
  const config = JSON.parse(read('tsconfig.json'));
  config.compilerOptions.incremental = false;
  write('tsconfig.json', JSON.stringify(config));
  const input = '\uFEFFexport function count(n: Date) { return 1; }';
  write('main.ts', input);
  write('other.ts', 'export const other = 1;');
  const result = run();
  const column = input.indexOf('Date');
  expect(result.status).toBe(1);
  expect(result.output).toContain('main.ts lines 1-1, cols ' + column + '-' + (column + 4) + ' - error HS-1083');
});

it('sanity: compares two forced rebuilds using a reference checkout', () => {
  project();
  expect(run().status).toBe(0);
  mkdirSync(path.join(cwd, 'reference/dist'), { recursive: true });
  write('reference/dist/config-utils.js', `
    const config = require(${JSON.stringify(path.resolve('dist/config-utils.js'))});
    exports.normalizeAndResolveConfig = options => {
      require('node:fs').writeFileSync('reference-options.json', JSON.stringify(options));
      return config.normalizeAndResolveConfig(options);
    };
  `);
  write('reference/dist/Program.js', `exports.Program = require(${JSON.stringify(path.resolve('dist/Program.js'))}).Program;`);
  const verified = run('scripts/verify-incremental.mjs', '--reference', 'reference');
  expect(verified.status, verified.output).toBe(0);
  expect(JSON.parse(read('reference-options.json'))).toEqual({ project: 'hsconfig.json', forceRebuild: true });
  expect(verified.output).toMatch(/Reference \d+ ms, clean \d+ ms/);
  expect(verified.output).not.toContain('Build cache hit');
  expect(verified.output).toContain('Verified 6 outputs and 0 diagnostics');
}, 30000);

it('sanity: removes stale package files after a failed edit and recovers with clean output', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.files.push('test.xml');
  config.staticFiles = [{ src: 'art', dest: '../assets' }, { src: ['art/*.txt'], dest: '../copies' }];
  write('hsconfig.json', JSON.stringify(config));
  mkdirSync(path.join(cwd, 'art'));
  write('art/label.txt', 'asset');
  const seed = read('main.ts');
  const invalid = seed.replace('100', '"bad"');
  write('main.ts', invalid);
  const cleanFailure = run();
  expect(cleanFailure.status).toBe(1);
  const diagnostics = (output: string) => output.split('\n').filter(line => / - (error|warning) (TS|HS-)\d+/.test(line));
  expect(diagnostics(cleanFailure.output).join('\n')).toContain('TS2322');
  expect(snapshot()).toEqual({});
  write('main.ts', seed);
  expect(run().status).toBe(0);
  const good = snapshot();
  expect(good['source/source-0.brs']).toContain('return 100');
  expect(good['source/source-0.brs.map']).toBeTruthy();
  expect(good['components/test.xml']).toContain('<component');
  expect(good['assets/label.txt']).toBe('asset');
  expect(good['copies/label.txt']).toBe('asset');
  for (let attempt = 0; attempt < 2; attempt++) {
    write('main.ts', invalid);
    const failed = run();
    expect(failed.status).toBe(1);
    expect(diagnostics(failed.output)).toEqual(diagnostics(cleanFailure.output));
    expect(snapshot()).toEqual({});
    expect(existsSync(path.join(cwd, 'output/components/.hosanna-build-cache'))).toBe(false);
    write('main.ts', seed);
    const recovered = run();
    expect(recovered.status, recovered.output).toBe(0);
    expect(recovered.output).toContain('Reused 0 of 2 BrightScript modules');
    expect(snapshot()).toEqual(good);
  }
  write('main.ts', seed.replace('100', '101'));
  expect(run().status).toBe(0);
  const edited = snapshot();
  expect(edited['source/source-0.brs']).toContain('return 101');
  rmSync(path.join(cwd, 'output'), { recursive: true });
  expect(run('dist/cli.js', '--forceRebuild').status).toBe(0);
  expect(snapshot()).toEqual(edited);
}, 30000);

it('sanity: protects pre-existing, modified and newly tracked files inside and beside outDir', () => {
  project();
  execFileSync('git', ['init', '-q'], { cwd });
  const config = JSON.parse(read('hsconfig.json'));
  config.staticFiles = [{ src: 'test.xml', dest: '../assets/copy.xml' }];
  write('hsconfig.json', JSON.stringify(config));
  mkdirSync(path.join(cwd, 'output/components'), { recursive: true });
  mkdirSync(path.join(cwd, 'output/assets'));
  write('output/components/owned.xml', 'keep me');
  write('output/assets/copy.xml', read('test.xml'));
  expect(run().status).toBe(0);
  write('output/components/hs_bridge_core.brs', 'locally edited');
  write('output/source/source-0.brs.map', 'changed map');
  const bundle = read('output/source/source-0.brs');
  execFileSync('git', ['add', 'output/source/source-0.brs'], { cwd });
  write('main.ts', 'export function count(): number { return "bad"; }');
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(read('output/components/owned.xml')).toBe('keep me');
  expect(read('output/components/hs_bridge_core.brs')).toBe('locally edited');
  expect(read('output/assets/copy.xml')).toBe(read('test.xml'));
  expect(read('output/source/source-0.brs')).toBe(bundle);
  expect(read('output/source/source-0.brs.map')).toBe('changed map');
  expect(existsSync(path.join(cwd, 'output/components/hs_bridge_data.brs'))).toBe(false);
}, 30000);

it('sanity: rejects tampered output paths and preserves links without following them', () => {
  project();
  expect(run().status).toBe(0);
  const cachePath = 'output/components/.hosanna-build-cache';
  const cache = JSON.parse(read(cachePath));
  const bundle = 'source/source-0.brs';
  const value = read('output/' + bundle);
  const digest = cache.outputs.files[bundle];
  expect(digest).toBeTruthy();
  write('user.brs', value);
  write('output/components/user.brs', value);
  cache.outputs.files['../user.brs'] = digest;
  cache.outputs.files[path.join(cwd, 'user.brs')] = digest;
  cache.outputs.files['components/user.brs'] = digest;
  cache.outputs.files['components/' + 'a'.repeat(300)] = digest;
  cache.outputs.files['invalid\0path'] = digest;
  cache.outputs.files['components/missing'] = null;
  write(cachePath, JSON.stringify(cache));
  renameSync(path.join(cwd, 'output/source'), path.join(cwd, 'source'));
  symlinkSync(path.join(cwd, 'source'), path.join(cwd, 'output/source'), 'dir');
  const bridge = 'output/components/hs_bridge_core.brs';
  write('original.brs', read(bridge));
  rmSync(path.join(cwd, bridge));
  symlinkSync(path.join(cwd, 'original.brs'), path.join(cwd, bridge));
  write('main.ts', 'export function count(): number { return "bad"; }');
  const failed = run('dist/cli.js', '--forceRebuild');
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(read('user.brs')).toBe(value);
  expect(read('output/components/user.brs')).toBe(value);
  expect(read('output/' + bundle)).toBe(value);
  expect(lstatSync(path.join(cwd, bridge)).isSymbolicLink()).toBe(true);
  expect(read(bridge)).toBe(read('original.brs'));
  expect(existsSync(path.join(cwd, 'output/components/hs_bridge_data.brs'))).toBe(false);
}, 30000);

it('sanity: never removes a cache through a symlinked output directory', () => {
  project();
  expect(run().status).toBe(0);
  const cache = read('output/components/.hosanna-build-cache');
  renameSync(path.join(cwd, 'output/components'), path.join(cwd, 'original'));
  symlinkSync(path.join(cwd, 'original'), path.join(cwd, 'output/components'), 'dir');
  write('main.ts', 'export function count(): number { return "bad"; }');
  const failed = run('dist/cli.js', '--clearCache');
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(read('original/.hosanna-build-cache')).toBe(cache);
}, 30000);

it('sanity: rolls back partial output on a failed copy without overwriting pre-existing data', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.isWritingSourceFiles = true;
  config.sourceOutputFolder = 'preserved';
  config.staticFiles = [{ src: 'test.xml', dest: '../copy.xml' }, { src: 'absent.txt', dest: '../missing.txt' }];
  write('hsconfig.json', JSON.stringify(config));
  mkdirSync(path.join(cwd, 'output'));
  write('output/copy.xml', 'user content');
  mkdirSync(path.join(cwd, 'preserved'));
  write('preserved/other.ts', 'user source');
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('absent.txt');
  expect(read('output/copy.xml')).toBe('user content');
  expect(read('preserved/other.ts')).toBe('user source');
  expect(existsSync(path.join(cwd, 'preserved/main.ts'))).toBe(false);
  expect(existsSync(path.join(cwd, 'output/source/source-0.brs'))).toBe(false);
  expect(existsSync(path.join(cwd, 'output/components/hs_bridge_data.brs'))).toBe(false);
}, 30000);

it('sanity: keeps ownership across compiler upgrades without reusing stale analysis', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.isWritingSourceFiles = true;
  config.sourceOutputFolder = 'preserved';
  config.files.push('test.xml');
  write('hsconfig.json', JSON.stringify(config));
  mkdirSync(path.join(cwd, 'preserved'));
  write('preserved/other.ts', read('other.ts'));
  expect(run().status).toBe(0);
  const cachePath = 'output/components/.hosanna-build-cache';
  const cache = JSON.parse(read(cachePath));
  write(cachePath, JSON.stringify({ ...cache, version: '1.0.0', buildDate: '2020-01-01' }));
  const upgraded = run();
  expect(upgraded.status, upgraded.output).toBe(0);
  expect(upgraded.output).not.toContain('Build cache hit');
  expect(upgraded.output).toContain('Reused 0 of 2 BrightScript modules');
  expect(read('preserved/main.ts')).toBe(read('main.ts'));
  expect(read('preserved/test.xml')).toBe(read('test.xml'));
  write('main.ts', 'export function count(): number { return "bad"; }');
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(read('preserved/other.ts')).toBe(read('other.ts'));
  expect(existsSync(path.join(cwd, 'preserved/main.ts'))).toBe(false);
  expect(existsSync(path.join(cwd, 'preserved/test.xml'))).toBe(false);
  expect(existsSync(path.join(cwd, 'output/source/source-0.brs'))).toBe(false);
  expect(existsSync(path.join(cwd, 'output/components/hs_bridge_core.brs'))).toBe(false);
}, 30000);

it('sanity: does not infer ownership from a legacy cache without a manifest', () => {
  project();
  expect(run().status).toBe(0);
  const cachePath = 'output/components/.hosanna-build-cache';
  const cache = JSON.parse(read(cachePath));
  delete cache.outputs;
  write(cachePath, JSON.stringify({ ...cache, version: '1.0.0' }));
  const bundle = read('output/source/source-0.brs');
  write('output/components/user.xml', 'keep');
  const config = JSON.parse(read('hsconfig.json'));
  config.staticFiles = [{ src: 'test.xml', dest: '../new.xml' }];
  write('hsconfig.json', JSON.stringify(config));
  expect(run().status).toBe(0);
  expect(read('output/new.xml')).toBe(read('test.xml'));
  write('main.ts', 'export function count(): number { return "bad"; }');
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(read('output/components/user.xml')).toBe('keep');
  expect(read('output/source/source-0.brs')).toBe(bundle);
  expect(existsSync(path.join(cwd, 'output/new.xml'))).toBe(false);
  expect(existsSync(path.join(cwd, cachePath))).toBe(false);
}, 30000);

it.each([false, true])('sanity: keeps legacy XML out of recovery with an intervening rebuild %s', rewrite => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.files.push('test.xml');
  write('hsconfig.json', JSON.stringify(config));
  const seed = read('main.ts');
  expect(run().status).toBe(0);
  const clean = snapshot();
  expect(clean['components/test.xml']).toContain('<component');
  const cachePath = 'output/components/.hosanna-build-cache';
  const cache = JSON.parse(read(cachePath));
  delete cache.outputs;
  write(cachePath, JSON.stringify({ ...cache, version: '1.0.0' }));
  if (rewrite) {
    write('main.ts', seed.replace('100', '101'));
    expect(run().status).toBe(0);
    expect(Object.keys(snapshot()).sort()).toEqual(Object.keys(clean).sort());
  }
  const beforeFailure = snapshot();
  write('main.ts', seed.replace('100', '"bad"'));
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(snapshot()).toEqual(beforeFailure);
  write('main.ts', seed);
  expect(run().status).toBe(0);
  expect(snapshot()).toEqual(clean);
}, 30000);

it('sanity: excludes the output subtree from source globs without hiding adjacent inputs', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.files = ['**/*.ts', '**/*.xml'];
  config.staticFiles = ['**/*.txt'];
  write('hsconfig.json', JSON.stringify(config));
  const tsconfig = JSON.parse(read('tsconfig.json'));
  write('tsconfig.json', JSON.stringify({ ...tsconfig, include: ['**/*.ts'] }));
  const invalid = 'export function stale(): number { return "bad"; }';
  mkdirSync(path.join(cwd, config.outDir), { recursive: true });
  write('output/components/stale.ts', invalid);
  write('output/components/old.xml', '<component name="Old" extends="Group" />');
  write('output/components/old.txt', 'keep');
  mkdirSync(path.join(cwd, 'output/components-extra'));
  write('output/components-extra/peer.ts', 'export function peer(): number { return 7; }');
  write('output/components-extra/peer.xml', '<component name="Peer" extends="Group" />');
  write('output/components-extra/peer.txt', 'peer');
  const built = run();
  expect(built.status, built.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('module.peer = function');
  expect(read('output/components/output/components-extra/peer.xml')).toContain('Peer');
  expect(read('output/components/output/components-extra/peer.txt')).toBe('peer');
  expect(existsSync(path.join(cwd, 'output/components/output/components'))).toBe(false);
  write('output/components/stale.ts', invalid + '\n');
  write('output/components/old.txt', 'edited');
  const cached = run();
  expect(cached.status, cached.output).toBe(0);
  expect(cached.output).toContain('Build cache hit');
  write('output/components-extra/peer.ts', invalid);
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(failed.output).toContain('peer.ts');
  expect(failed.output).not.toContain('stale.ts');
  expect(read('output/components/stale.ts')).toBe(invalid + '\n');
  expect(read('output/components/old.txt')).toBe('edited');
  expect(read('output/components/old.xml')).toContain('Old');
}, 30000);

it.each([false, true])('sanity: preserves source-copy inputs and diagnostics with explicit files %s', explicit => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  const file = 'source-copies/copy.ts';
  config.files = explicit ? ['main.ts', 'other.ts', file] : ['**/*.ts'];
  config.staticFiles = ['**/*.txt'];
  config.isWritingSourceFiles = true;
  config.sourceOutputFolder = 'source-copies';
  write('hsconfig.json', JSON.stringify(config));
  const { compilerOptions } = JSON.parse(read('tsconfig.json'));
  const inputs = explicit ? { files: config.files } : { include: config.files };
  write('tsconfig.json', JSON.stringify({ compilerOptions, ...inputs }));
  mkdirSync(path.join(cwd, 'source-copies'));
  const valid = 'export function copy(): number { return 2; }';
  write(file, valid);
  write('source-copies/label.txt', 'copy');
  write('source-copies/info.xml', '<component name="Info" extends="Group" />');
  const built = run();
  expect(built.status, built.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('module.copy = function');
  expect(JSON.parse(read('output/source/source-0.brs.map')).sources).toContain(file);
  expect(read('output/components/source-copies/label.txt')).toBe('copy');
  expect(read('output/components/source-copies/info.xml')).toContain('Info');
  const invalid = valid.replace('2', '"bad"');
  write(file, invalid);
  const failed = run();
  expect(failed.status).toBe(1);
  const error = "source-copies/copy.ts lines 1-1, cols 34-40 - error TS2322: Type 'string' is not assignable to type 'number'.";
  expect(failed.output.split(/\r?\n/).filter(line => line.includes(' - error '))).toEqual([error, error]);
  expect(read(file)).toBe(invalid);
}, 30000);

it('sanity: rejects a valid ownership record copied from a sibling target', () => {
  project();
  expect(run().status).toBe(0);
  const bundle = read('output/source/source-0.brs');
  const bridge = read('output/components/hs_bridge_core.brs');
  const config = JSON.parse(read('hsconfig.json'));
  config.outDir = 'output/second';
  write('hsconfig.json', JSON.stringify(config));
  mkdirSync(path.join(cwd, config.outDir));
  write('output/second/.hosanna-build-cache', read('output/components/.hosanna-build-cache'));
  write('main.ts', 'export function count(): number { return "bad"; }');
  const failed = run();
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(read('output/components/hs_bridge_core.brs')).toBe(bridge);
  expect(read('output/source/source-0.brs')).toBe(bundle);
}, 30000);

it('sanity: reuses an unchanged module across CLI processes when an explicitly typed body changes', () => {
  project();
  expect(run().status).toBe(0);
  write('main.ts', 'export function count(): number {\n  return 200 + 3;\n}');
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(edited.output).toContain('Reused 1 of 2 BrightScript modules');
  const code = read('output/source/source-0.brs');
  const map = read('output/source/source-0.brs.map');
  expect(code).toContain('return 200');
  expect(code).toContain('module.other = function');
  const forced = run('dist/cli.js', '--forceRebuild');
  expect(forced.status, forced.output).toBe(0);
  expect(forced.output).not.toContain('Reused 1 of');
  expect(read('output/source/source-0.brs')).toEqual(code);
  expect(read('output/source/source-0.brs.map')).toEqual(map);
}, 30000);

it.each(['base', 'derived'])('sanity: keeps inherited constructor parameters and positions after a %s edit', edited => {
  project();
  const base = (value: string) => `export class Base {
    size(): number { return ${value}; }
    constructor(public n: number = 10) {}
  }`;
  const derived = (value: string) => `import { Base } from './main';
    export class Derived extends Base { width(): number { return ${value}; } }`;
  write('main.ts', base('1'));
  write('other.ts', derived('2'));
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  if (edited === 'base') write('main.ts', base('12 +\n 13'));
  else write('other.ts', derived('25'));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(read('output/source/source-0.brs')).not.toContain('REPLACE ME');
}, 30000);

it('sanity: skips unchanged function bodies while preserving diagnostics and later temporary names', () => {
  project();
  write('alpha.ts', 'export function firstValue(xs: number[]): number { return xs[0] ?? 0; }');
  write('other.ts', 'export function last(xs: number[]): number { return xs[1] ?? 1; }');
  write('warning.ts', 'export function get(value: any): string { return value.text; }');
  const config = JSON.parse(read('hsconfig.json'));
  config.diagnosticSeverityOverrides = { 'HS-1163': 'warn' };
  write('hsconfig.json', JSON.stringify(config));
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  write('main.ts', 'export function count(): number { let n = 0; switch (n) { case 0: return 2; } return 3; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toMatch(/Skipped body analysis for [1-9]/);
  expect(verified.output).toContain('HS-1163');
  expect(verified.output).toContain('Verified 6 outputs and 1 diagnostics');
}, 30000);

it('sanity: regenerates a private Map loop when a different module starts exposing the Map', () => {
  project();
  write('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2020', noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  write('other.ts', `export class Store {
    private items = new Map<number, number>();
    read(): number {
      let sum = 0;
      for (const item of this.items.values()) sum += item;
      return sum;
    }
  }`);
  const user = (body: string) => `import { Store } from './other';
    export function read(store: Store): number { ${body} return store.read(); }`;
  write('main.ts', user(''));
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('valuesArray()');
  write('main.ts', user("const alias = store['items']; alias.values = alias.keys;"));
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('hs_iterable_toArray(');
  write('alpha.ts', 'export function offset(): number { return 1; }');
  expect(run().status).toBe(0);
  write('alpha.ts', 'export function offset(): number { return 2; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 1 of 3 BrightScript modules');
}, 30000);

it('sanity: reuses structural interface reads until a getter or its type changes', () => {
  project();
  write('other.ts', `export interface Size { width: number }
    export class Dimensions { get width(): number { return 3; } }`);
  const main = (scale: number) => `import { Size } from './other';
    export function measure(size: Size): number { return size.width * ${scale}; }`;
  write('main.ts', main(2));
  expect(run().status).toBe(0);
  write('main.ts', main(4));
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(edited.output).toContain('Reused 1 structural interface read');
  expect(read('output/source/source-0.brs')).toContain('hs_read_interface_field(size, "width")');
  write('other.ts', `export interface Size { width: number }
    export class Dimensions { get width(): string { return 'a'; } }`);
  const changed = run('scripts/verify-incremental.mjs');
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).not.toContain('Reused 1 structural interface read');
  expect(read('output/source/source-0.brs')).not.toContain('hs_read_interface_field(size, "width")');
}, 30000);

it('sanity: distinguishes inherited, missing and incompatible fields when matching structural getters', () => {
  project();
  write('other.ts', `export interface Bounds { origin?: [number, number]; width: number }
    export interface Labeled extends Bounds { label: string }
    export interface Named extends Bounds { name: string }
    export class Base { name = 'box'; }
    export class Panel extends Base {
      get width(): number { return 5; }
    }
    export class Label {
      label = 'label';
      origin: number[] = [1, 2];
      get width(): number { return 4; }
    }`);
  write('main.ts', `import { Labeled, Named } from './other';
    export function measure(a: Labeled, b: Named): number { return a.width + b.width; }`);
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  const code = () => read('output/source/source-0.brs');
  expect(code()).not.toContain('hs_read_interface_field(a, "width")');
  expect(code()).toContain('hs_read_interface_field(b, "width")');
  write('other.ts', read('other.ts').replace('origin: number[]', 'origin: [number, number]'));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(code()).toContain('hs_read_interface_field(a, "width")');
  expect(code()).toContain('hs_read_interface_field(b, "width")');
}, 30000);

it('sanity: preserves shared Map escape information when one of two consumers stops exposing an instance', () => {
  project();
  write('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2020', noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  write('store.ts', `export class Store {
    private items = new Map<number, number>();
    read(): number {
      let sum = 0;
      for (const item of this.items.values()) sum += item;
      return sum;
    }
  }`);
  const consumer = (exposed: boolean) => `import { Store } from './store';
    export function useStore(store: Store): number {
      ${exposed ? "const exposedItems = store['items'];" : ''}
      return store.read();
    }`;
  write('main.ts', consumer(true));
  write('other.ts', consumer(true));
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  write('main.ts', consumer(false));
  const edit = run('scripts/verify-incremental.mjs');
  expect(edit.status, edit.output).toBe(0);
  expect(edit.output).toContain('Reused 1 of 3 BrightScript modules');
  expect(read('output/source/source-0.brs')).toContain('hs_iterable_toArray(');
  write('other.ts', consumer(false));
  const last = run('scripts/verify-incremental.mjs');
  expect(last.status, last.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('valuesArray()');
}, 30000);

it('sanity: falls back to a clean emission if the module cache is damaged, missing or unwritable', () => {
  project();
  const folder = 'node_modules/.cache/hosanna-compiler';
  const dir = path.join(cwd, folder);
  expect(run().status).toBe(0);
  const [cache] = readdirSync(dir);
  write(path.join(folder, cache), 'truncated');
  const edit = (value: number) => {
    write('main.ts', `export function count(): number { return ${value}; }`);
    const result = run();
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain('Reused 1 of 2');
    expect(read('output/source/source-0.brs')).toContain(`return ${value}`);
  };
  edit(12);
  rmSync(dir, { recursive: true });
  edit(13);
  rmSync(path.join(cwd, 'node_modules/.cache'), { recursive: true });
  write('node_modules/.cache', 'reserved');
  edit(14);
  expect(read('node_modules/.cache')).toEqual('reserved');
}, 30000);

it('sanity: rebuilds after an output path setting changes even without source edits', () => {
  project();
  expect(run().status).toBe(0);
  const config = JSON.parse(read('hsconfig.json'));
  write('hsconfig.json', JSON.stringify({ ...config, emitFullPaths: true }));
  const changed = run();
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).not.toContain('Build cache hit');
  expect(changed.output).toContain('Reused 0 of 2 BrightScript modules');
  expect(read('output/components/hs_bridge_data.brs')).toContain('hsc-modules-');
}, 30000);

it('sanity: fails verification and identifies an external bundle, its map and changed diagnostics', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.diagnosticSeverityOverrides = { 'HS-1163': 'warn' };
  write('hsconfig.json', JSON.stringify(config));
  expect(run().status).toBe(0);
  write('between.cjs', `
    if (process.argv.includes('--clean')) {
      require('node:fs').writeFileSync('main.ts', 'export function count(value?: any): number { return value.amount; }');
    }
  `);
  const result = spawnSync(process.execPath, [path.resolve('scripts/verify-incremental.mjs')], {
    cwd, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '--require=./between.cjs', FORCE_COLOR: '0' },
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Incremental build differs from clean build');
  expect(result.stderr).toContain('source-0.brs,');
  expect(result.stderr).toContain('source-0.brs.map');
  expect(result.stderr).toContain('diagnostics');
  expect(result.stderr).toContain('HS-1163');
}, 30000);

it('sanity: repacks cached modules when an edit moves a bundle boundary', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.sourceGenerationOptions.maxLines = 5;
  config.staticFiles = [{ src: 'test.xml', dest: 'copied.xml' }];
  write('hsconfig.json', JSON.stringify(config));
  expect(run().status).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('module.other = function');
  write('main.ts', 'export function count(): number {\n  return 200;\n}');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(verified.output).toContain('Verified 9 outputs');
  expect(read('output/source/source-0.brs')).not.toContain('module.other = function');
  expect(read('output/source/source-1.brs')).toContain('module.other = function');
  expect(JSON.parse(read('output/source/source-1.brs.map')).sourcesContent).toEqual([read('other.ts')]);
  expect(read('output/components/copied.xml')).toBe(read('test.xml'));
}, 30000);

it('sanity: invalidates shared closure assignments that can alter calls in another module', () => {
  project();
  write('main.ts', 'export let callback: () => number; export function set(): void {}');
  write('other.ts', "import { callback } from './main'; export function call(): number { return callback(); }");
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  write('main.ts', 'export let callback: () => number; export function set(): void { callback = () => 100; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).not.toContain('Reused 1 of 2 BrightScript modules');
}, 30000);

it('sanity: reuses a parent constructor when the files inheriting it are unchanged', () => {
  project();
  write('base.ts', 'export class Base { constructor(public value: number = 42) {} }');
  write('other.ts', "import { Base } from './base'; export class Derived extends Base {}");
  expect(run().status).toBe(0);
  write('main.ts', 'export function count(): number { return 7; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 2 of 3 BrightScript modules');
  expect(read('output/source/source-0.brs')).not.toContain('REPLACE ME');
}, 30000);

it('sanity: clears the module cache even after removing output, and never publishes a failed build', () => {
  project();
  const dir = path.join(cwd, 'node_modules/.cache/hosanna-compiler');
  expect(run().status).toBe(0);
  const [cache] = readdirSync(dir);
  expect(cache).toBeTruthy();
  rmSync(path.join(cwd, 'output'), { recursive: true });
  write('main.ts', 'export function count(): number { return "oops"; }');
  const failed = run('dist/cli.js', '--clearCache');
  expect(failed.status).toBe(1);
  expect(failed.output).toContain('TS2322');
  expect(readdirSync(dir)).toEqual([]);
  write('main.ts', 'export function count(): number { return 14; }');
  const fixed = run();
  expect(fixed.status, fixed.output).toBe(0);
  expect(fixed.output).toContain('Reused 0 of 2 BrightScript modules');
  expect(readdirSync(dir)).toEqual([cache]);
}, 30000);

it('sanity: verifies unchanged individual output without maps and reports timing for both passes', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.sourceMap = false;
  config.sourceGenerationOptions.sourceMode = 'individual';
  write('hsconfig.json', JSON.stringify(config));
  expect(run().status).toBe(0);
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 2 of 2 BrightScript modules');
  expect(verified.output).toMatch(/Incremental \d+ ms, clean \d+ ms/);
  expect(verified.output).toContain('Verified 6 outputs');
  expect(readdirSync(path.join(cwd, 'output/components')).some(file => file.endsWith('.map'))).toBe(false);
}, 30000);

it('sanity: distinguishes modules with the same normalized name across edits', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.sourceGenerationOptions.sourceMode = 'individual';
  write('hsconfig.json', JSON.stringify(config));
  write('hs-date.ts', 'export class FirstDate { stamp(): number { return 11; } }');
  write('hs_date.ts', 'export class SecondDate { stamp(): number { return 22; } }');
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  const unchanged = read('output/components/hs_date.brs');
  write('hs-date.ts', 'export class FirstDate { stamp(): number { return 33; } }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 3 of 4 BrightScript modules');
  expect(read('output/components/hs-date.brs')).toContain('return 33');
  expect(read('output/components/hs_date.brs')).toBe(unchanged);
}, 30000);

it('sanity: reuses importers for stable inferred primitives and invalidates when the return type changes', () => {
  project();
  write('main.ts', 'export function count() { return 10; }');
  write('other.ts', "import { count } from './main'; export function other() { return 'value=' + count(); }");
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', 'export function count() { return 12 + 1; }');
  const local = run('scripts/verify-incremental.mjs');
  expect(local.status, local.output).toBe(0);
  expect(local.output).toContain('Reused 1 of 2 BrightScript modules');
  const before = read('output/source/source-0.brs');
  write('main.ts', "export function count() { return 'new'; }");
  const changed = run('scripts/verify-incremental.mjs');
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).not.toContain('Reused 1 of 2 BrightScript modules');
  expect(read('output/source/source-0.brs')).not.toBe(before);
}, 30000);

it('sanity: restores declaration metadata across edits to an importer of constants, classes and callbacks', () => {
  project();
  write('other.ts', `export const width = 17;
    export interface Sized { size(): number }
    export class Dimensions implements Sized { size(): number { return width; } }
    export function measure(item: Sized): number { return item.size(); }
    export const callback = measure;`);
  write('barrel.ts', "export * from './other';");
  const main = (value: number) => `import { Dimensions, callback, width } from './barrel';
    export function count(): number { return callback(new Dimensions()) + width + ${value}; }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const second = run();
  expect(second.status, second.output).toBe(0);
  write('main.ts', main(3));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(second.output).toMatch(/Restored declaration metadata for [1-9]/);
  expect(verified.output).toMatch(/Restored declaration metadata for [1-9]/);
  expect(read('output/source/source-0.brs')).toContain(' + 17 + 3');
}, 30000);

it('sanity: prepares a restored class again when an earlier edit shifts its switch numbering', () => {
  project();
  write('other.ts', `export class Last {
    value(n: number): number { switch (n) { case 1: return 13; } return 15; }
  }`);
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', 'export function count(): number { let n = 3; switch (n) { case 0: return 5; } return 1; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 1 module');
  expect(verified.output).toContain('Reused 0 of 2 BrightScript modules');
  expect(verified.output).not.toContain('TS NODE already exists');
  expect(read('output/source/source-0.brs')).toContain('return 13');
}, 30000);

it('sanity: preserves static dispatch when the class lives in a cached module', () => {
  project();
  write('other.ts', 'export class Helper { static scale(n: number): number { return 2 * n; } }');
  const main = (value: number) => `import { Helper } from './other';
    export function count(): number { return Helper.scale(${value}); }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 1 module');
  expect(read('output/source/source-0.brs')).toContain('__hs_getStaticMember("Helper", "scale")(2)');
}, 30000);

it('sanity: reuses the parent module when its inherited constructor needs no parameters', () => {
  project();
  write('other.ts', 'export class Parent { constructor() {} }');
  const main = (value: number) => `import { Parent } from './other';
    export class Child extends Parent { count(): number { return ${value}; } }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(read('output/source/source-0.brs')).not.toContain('REPLACE ME');
}, 30000);

it('sanity: restores enum values for an excluded platform declaration without emitting it', () => {
  project();
  write('platform.ts', '// hs:exclude-from-platform roku\nexport enum Mode { Fast = 7 }');
  const main = (value: number) => `import { Mode } from './platform';
    export function count(): number { return Mode.Fast + ${value}; }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 2 modules');
  expect(read('output/source/source-0.brs')).toContain('7 + 2');
}, 30000);

it('sanity: invalidates cached literals when the constant inlining override changes', () => {
  project();
  write('other.ts', 'export const width = 42;');
  const main = (n: number) => `import { width } from './other';
    export function count(): number { return width + ${n}; }`;
  write('main.ts', main(1));
  vi.stubEnv('HS_DISABLE_CONST_INLINE', '1');
  const first = run();
  expect(first.status, first.output).toBe(0);
  expect(read('output/source/source-0.brs')).not.toContain('return 42 + 1');
  vi.stubEnv('HS_DISABLE_CONST_INLINE', '0');
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('return 42 + 2');
}, 30000);

it('sanity: refreshes dependent inferred signatures before reusing them on the next edit', () => {
  project();
  write('middle.ts', "import { count } from './main'; export function display() { return count(); }");
  write('other.ts', "import { display } from './middle'; export function label() { return 'item=' + display(); }");
  write('main.ts', 'export function count() { return 1; }');
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', "export function count() { return 'text'; }");
  const changed = run();
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).toContain('Restored declaration metadata for 0 modules');
  write('middle.ts', "import { count } from './main'; export function display() { return count() + '!'; }");
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 2 of 3 BrightScript modules');
}, 30000);

it('sanity: reuses the maps of unchanged bundles and regenerates deleted outputs', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.sourceGenerationOptions.maxLines = 2;
  config.transpileOptions = { generateIndividualSourceWhenBundling: true };
  write('hsconfig.json', JSON.stringify(config));
  write('third.ts', 'export function label(): string { return "value"; }');
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  const bundle = read('output/source/source-1.brs');
  const map = read('output/source/source-1.brs.map');
  rmSync(path.join(cwd, 'output/source'), { recursive: true });
  write('main.ts', 'export function count(): number { return 112; }');
  const edit = run('scripts/verify-incremental.mjs');
  expect(edit.status, edit.output).toBe(0);
  expect(edit.output).toContain('Reused 2 bundle maps');
  expect(read('output/source/source-1.brs')).toEqual(bundle);
  expect(read('output/source/source-1.brs.map')).toEqual(map);
}, 30000);

it('sanity: restores local interfaces and type aliases in an unchanged module before emitting a dependent', () => {
  project();
  write('main.ts', `export interface Sized { width: number }
    export class Size { get width(): number { return 42; } }
    export function area(n: number): number {
      type Unit = number;
      interface Dimensions { width: Unit }
      const box: Dimensions = { width: n };
      return box.width * n;
    }`);
  const use = (n: number) => `import { area, Sized } from './main';
    export function other(item: Sized): number { return item.width + area(${n}); }`;
  write('other.ts', use(2));
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  write('other.ts', use(3));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 1 module');
  expect(read('output/source/source-0.brs')).toContain('hs_read_interface_field(item, "width")');
}, 30000);

it('sanity: rebuilds bundle maps when an early change moves unedited modules to different bundles', () => {
  project();
  const config = JSON.parse(read('hsconfig.json'));
  config.sourceGenerationOptions.maxLines = 3;
  config.transpileOptions = { generateIndividualSourceWhenBundling: false };
  write('hsconfig.json', JSON.stringify(config));
  write('third.ts', 'export function label(): string { return "π"; }');
  write('zlast.ts', 'export function width(): number { return 64; }');
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  expect(JSON.parse(read('output/source/source-1.brs.map')).sources).toEqual(['third.ts', 'zlast.ts']);
  write('main.ts', 'export function count(): number {\nreturn 112; }');
  const edit = run('scripts/verify-incremental.mjs');
  expect(edit.status, edit.output).toBe(0);
  expect(edit.output).toContain('Reused 3 of 4 BrightScript modules');
  expect(JSON.parse(read('output/source/source-1.brs.map')).sources).toEqual(['other.ts', 'third.ts']);
  expect(JSON.parse(read('output/source/source-2.brs.map')).sourcesContent).toEqual([read('zlast.ts')]);
}, 30000);
