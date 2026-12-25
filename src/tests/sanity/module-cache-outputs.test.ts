import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { SourceMapConsumer } from 'source-map';
import { createModuleCacheProject } from './module-cache-project.js';

it('sanity: compares emitted bundles outside outDir, maps, runtime files, XML and diagnostics against a clean build', () => {
  const { write, read, run } = createModuleCacheProject();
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
  const { write, read, run } = createModuleCacheProject();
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
  const { write, read, run } = createModuleCacheProject();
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
  const { cwd, write, read, run } = createModuleCacheProject();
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

it('sanity: falls back to a clean emission if the module cache is damaged, missing or unwritable', () => {
  const { cwd, write, read, run } = createModuleCacheProject();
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
  const { write, read, run } = createModuleCacheProject();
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
  const { cwd, write, read, run } = createModuleCacheProject();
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
  const { write, read, run } = createModuleCacheProject();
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

it('sanity: clears the module cache even after removing output, and never publishes a failed build', () => {
  const { cwd, write, run } = createModuleCacheProject();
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
  const { cwd, write, read, run } = createModuleCacheProject();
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

it('sanity: reuses the maps of unchanged bundles and regenerates deleted outputs', () => {
  const { cwd, write, read, run } = createModuleCacheProject();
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

it('sanity: rebuilds bundle maps when an early change moves unedited modules to different bundles', () => {
  const { write, read, run } = createModuleCacheProject();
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
