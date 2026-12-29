import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { computeBuildHash } from '../../build-cache.js';
import { FinalizedHsConfig } from '../../HsConfig.js';
import * as fs from 'fs';
import * as path from 'path';
import { getTestTmpFolder } from '../../utils.js';

function runCli(cwd: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [path.resolve('dist/cli.js'), '--project', 'hsconfig.json', ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

describe('Sanity: Build Cache', async () => {

  it('sanity: rechecks fewer TypeScript files after a local edit across CLI processes', () => {
    const cwd = fs.mkdtempSync(path.join(tmpdir(), 'hsc-incremental-'));
    const write = (name: string, contents: string) => fs.writeFileSync(path.join(cwd, name), contents);
    const measure = (...args: string[]) => {
      const result = spawnSync(process.execPath, ['--require', './measure.cjs', path.resolve('dist/cli.js'), ...args], {
        cwd, encoding: 'utf8',
      });
      expect(result.status, result.stdout + result.stderr).toBe(0);
      return Number(fs.readFileSync(path.join(cwd, 'checks'), 'utf8'));
    };

    try {
      write('measure.cjs', `
        const ts = require('node:module').createRequire(process.argv[1])('typescript');
        ts.performance.enable();
        process.on('exit', () => require('node:fs').writeFileSync('checks', String(ts.performance.getCount('beforeCheck'))));
      `);
      write('hsconfig.json', JSON.stringify({
        cwd: '.', rootDir: '.', outDir: 'out', files: ['*.ts'], tsConfig: './tsconfig.json',
        sourceGenerationOptions: { sourceMode: 'individual', xmlScriptTemplates: [] },
      }));
      write('tsconfig.json', JSON.stringify({ compilerOptions: { noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
      const main = (value: number, width = 320) =>
        `export const WIDTH: number = ${width}; export function count(): number { return ${value}; }`;
      const importer = () => fs.readFileSync(path.join(cwd, 'out/other.brs'), 'utf8');
      write('other.ts', "import { WIDTH } from './main'; export function other() { return WIDTH; }");
      write('main.ts', main(1));
      const clean = measure();
      expect(clean).toBeGreaterThan(1);
      expect(measure()).toBe(0);
      write('main.ts', main(20));
      expect(measure()).toBe(1);
      expect(importer()).toContain('return 320');
      write('main.ts', main(20, 640));
      expect(measure()).toBe(1);
      const updated = importer();
      expect(updated).toContain('return 640');
      expect(measure('--forceRebuild')).toBe(clean);
      expect(importer()).toEqual(updated);
      expect(measure('--clearCache')).toBe(clean);

      const cachePath = path.join(cwd, 'out/.hosanna-build-cache');
      const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      expect(cache.typeScript.data).toBeTruthy();
      cache.typeScript.data = '{"fileNames":[17]}';
      fs.writeFileSync(cachePath, JSON.stringify(cache));
      write('main.ts', main(300));
      expect(measure()).toBe(clean);
      delete cache.typeScript;
      fs.writeFileSync(cachePath, JSON.stringify(cache));
      write('main.ts', main(4000));
      expect(measure()).toBe(clean);
      fs.writeFileSync(cachePath, '{');
      expect(measure()).toBe(clean);
      fs.unlinkSync(cachePath);
      expect(measure()).toBe(clean);

      write('tsconfig.json', JSON.stringify({
        compilerOptions: { skipLibCheck: true, types: [], incremental: true, tsBuildInfoFile: './project.tsbuildinfo' },
      }));
      write('project.tsbuildinfo', 'project-owned');
      expect(measure()).toBe(clean);
      expect(fs.readFileSync(path.join(cwd, 'project.tsbuildinfo'), 'utf8')).toBe('project-owned');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 60000);

  it.each([['*.ts'], ['main.ts']])('sanity: validates transitive type changes with tsconfig include %s', (include) => {
    const cwd = fs.mkdtempSync(path.join(tmpdir(), 'hsc-type-inputs-'));
    const write = (name: string, contents: string) => fs.writeFileSync(path.join(cwd, name), contents);
    try {
      write('hsconfig.json', JSON.stringify({
        cwd: '.', rootDir: '.', outDir: 'out', files: ['main.ts'], tsConfig: './tsconfig.json',
      }));
      write('tsconfig.json', JSON.stringify({
        compilerOptions: { skipLibCheck: true, types: [], assumeChangesOnlyAffectDirectDependencies: true },
        include: [include],
      }));
      write('shared.ts', 'export type Value = number;');
      write('middle.ts', "import { Value } from './shared'; export type Item = Value;");
      write('main.ts', "import { Item } from './middle'; export function label(value: Item) { return 'v=' + value; }");
      expect(runCli(cwd).status).toBe(0);
      expect(runCli(cwd).output).toContain('Build cache hit');
      write('edit.cjs', `
        const fs = require('node:fs');
        const write = fs.writeFileSync;
        fs.writeFileSync = (file, ...args) => {
          if (file.endsWith('.brs')) {
            fs.writeFileSync = write;
            write('shared.ts', 'export type Value = symbol;');
          }
          return write(file, ...args);
        };
      `);
      const writing = spawnSync(process.execPath, ['--require', './edit.cjs', path.resolve('dist/cli.js'), '--forceRebuild'], {
        cwd, encoding: 'utf8',
      });
      expect(writing.status, writing.stdout + writing.stderr).toBe(0);
      const changed = runCli(cwd);
      expect(changed.status, changed.output).toBe(1);
      expect(changed.output).toMatch(/main\.ts.*error TS2469/);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 15000);

  it('sanity: reports cached TypeScript errors when the project stops ignoring them', () => {
    const cwd = fs.mkdtempSync(path.join(tmpdir(), 'hsc-ignored-'));
    const config = { cwd: '.', rootDir: '.', outDir: 'out', files: ['main.ts'], tsConfig: './tsconfig.json' };
    try {
      fs.writeFileSync(path.join(cwd, 'main.ts'), 'export const count: number = "wrong";');
      fs.writeFileSync(path.join(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions: { skipLibCheck: true, types: [] } }));
      fs.writeFileSync(path.join(cwd, 'hsconfig.json'), JSON.stringify({ ...config, ignoreErrorCodes: [2322] }));
      const ignored = runCli(cwd);
      expect(ignored.status, ignored.output).toBe(0);
      fs.writeFileSync(path.join(cwd, 'hsconfig.json'), JSON.stringify(config));
      const restored = runCli(cwd);
      expect(restored.status, restored.output).toBe(1);
      expect(restored.output).toContain('error TS2322');
      expect(fs.readdirSync(path.join(cwd, 'out'))).toEqual([]);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 15000);

  it.each(['tsconfig.json', 'base.json'])('sanity: invalidates the CLI cache when strictNullChecks changes in %s', (configFile) => {
    const cwd = fs.mkdtempSync(path.join(tmpdir(), 'hsc-cache-'));
    const build = (...args: string[]) => runCli(cwd, ...args);
    function setStrictNullChecks(strictNullChecks: boolean) {
      fs.writeFileSync(path.join(cwd, configFile), JSON.stringify({
        compilerOptions: { skipLibCheck: true, strictNullChecks }, include: ['src/**/*.ts'],
      }));
    }

    try {
      fs.mkdirSync(path.join(cwd, 'src'));
      fs.writeFileSync(path.join(cwd, 'src/main.ts'), 'export function label(): string { return undefined; }');
      fs.writeFileSync(path.join(cwd, 'hsconfig.json'), JSON.stringify({
        cwd: '.', rootDir: '.', outDir: 'out', files: ['src/**/*.ts'], tsConfig: './tsconfig.json', logLevel: 'info',
      }));
      if (configFile === 'base.json') {
        fs.writeFileSync(path.join(cwd, 'tsconfig.json'), JSON.stringify({ extends: './base', compilerOptions: {} }));
      }
      setStrictNullChecks(false);
      const initial = build();
      expect(initial.status, initial.output).toBe(0);

      setStrictNullChecks(true);
      const changed = build();
      const forced = build('--forceRebuild');
      expect(changed.status, changed.output).toBe(1);
      expect(forced.status, forced.output).toBe(1);
      const diagnostic = forced.output.split('\n').find(line => line.includes('error TS2322'));
      expect(diagnostic).toContain('main.ts');
      expect(changed.output).toContain(diagnostic);

      setStrictNullChecks(false);
      const restored = build();
      expect(restored.status, restored.output).toBe(0);
      expect(build().output).toContain('Build cache hit');
      expect(build('--forceRebuild').output).toContain('Finished transpiling');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 30000);

  it('sanity: matches forced CLI output and diagnostics after edits, deletion and errors', () => {
    const cwd = fs.mkdtempSync(path.join(tmpdir(), 'hsc-rebuild-'));
    const out = path.join(cwd, 'out');
    const write = (name: string, contents: string) => fs.writeFileSync(path.join(cwd, name), contents);
    function build(...args: string[]) {
      const { status, output } = runCli(cwd, ...args);
      expect(output).not.toContain('Build cache hit');
      const files = fs.readdirSync(out).filter(name => name.endsWith('.brs') || name.endsWith('.map'));
      return {
        status,
        diagnostics: output.split('\n').filter(line => /(?:error|warning) (?:TS|HS-)\d+/.test(line)),
        files: Object.fromEntries(files.map(name => [name, fs.readFileSync(path.join(out, name), 'utf8')])),
      };
    }
    function compareWithForced(status = 0) {
      const normal = build();
      expect(normal.status, normal.diagnostics.join('\n')).toBe(status);
      expect(normal).toEqual(build('--forceRebuild'));
      return normal;
    }

    try {
      write('hsconfig.json', JSON.stringify({
        cwd: '.', rootDir: '.', outDir: 'out', files: ['*.ts'], tsConfig: './tsconfig.json', logLevel: 'info',
        sourceGenerationOptions: { sourceMode: 'individual', xmlScriptTemplates: [] },
      }));
      write('tsconfig.json', JSON.stringify({ extends: './base', compilerOptions: { skipLibCheck: true, types: [] }, include: ['*.ts'] }));
      write('base.json', JSON.stringify({ compilerOptions: { strictNullChecks: false } }));
      write('shared.ts', 'export type Value = number;');
      write('spare.ts', 'export function spare() { return 17; }');
      const source = `import { Value } from './shared';
export function label(value: Value) { return 'v=' + value; }
export function count() {
  let result = 1;
  const step = () => { result += 2; };
  step();
  return result;
}`;
      write('main.ts', source);
      const initial = build();
      expect(initial.status).toBe(0);
      expect(initial.files['spare.brs.map']).toBeTruthy();

      write('main.ts', source.replace('result += 2;', '\n    result += 3;'));
      const edited = compareWithForced();
      expect(edited.files['main.brs']).toContain('hs_local_step');
      expect(edited.files['main.brs']).toContain(' + (3)');
      expect(edited.files['main.brs.map']).not.toEqual(initial.files['main.brs.map']);
      expect(edited.files['main.brs']).toContain('hs_toStringNumeric(value)');

      write('shared.ts', 'export type Value = string;');
      const changedType = compareWithForced();
      expect(changedType.files['main.brs']).toContain('return "v=" + value');

      write('shared.ts', 'export type Value = symbol;');
      const importerError = compareWithForced(1);
      expect(importerError.diagnostics.join('\n')).toMatch(/main\.ts.*error TS2469/);
      expect(importerError.files).toEqual({});
      write('shared.ts', 'export type Value = string;');
      expect(compareWithForced()).toEqual(changedType);

      fs.unlinkSync(path.join(cwd, 'spare.ts'));
      const deleted = compareWithForced();
      expect(deleted.files['spare.brs']).toBeUndefined();
      expect(deleted.files['spare.brs.map']).toBeUndefined();

      write('base.json', JSON.stringify({ compilerOptions: { strictNullChecks: true } }));
      expect(compareWithForced().files['main.brs']).toEqual(deleted.files['main.brs']);

      write('main.ts', source + '\nexport const broken: number = "oops";');
      const failed = compareWithForced(1);
      expect(failed.diagnostics.join('\n')).toContain('error TS2322');
      expect(failed.files).toEqual({});
      write('main.ts', source);
      expect(compareWithForced().files['main.brs']).toContain(' + (2)');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 60000);

  it('sanity: build cache includes static files in hash calculation', async () => {
    // Create a temporary test directory
    const testDir = path.join(getTestTmpFolder(), `build-cache-sanity-${Date.now()}-${Math.random().toString(36).substring(7)}`);
    const srcDir = path.join(testDir, 'src');
    const staticDir = path.join(srcDir, 'static');

    try {
      // Setup: Create directories and files
      fs.mkdirSync(staticDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'main.ts'), 'export const x = 1;');
      fs.writeFileSync(path.join(staticDir, 'image.png'), 'fake-image-data');
      fs.writeFileSync(path.join(staticDir, 'config.json'), '{"key": "value"}');

      // Create config with static files
      const config = {
        cwd: testDir,
        rootDir: srcDir,
        outDir: path.join(testDir, 'out'),
        files: ['**/*.ts'],
        staticFiles: [
          { src: 'static/image.png', dest: 'assets/image.png' },
          { src: 'static/config.json', dest: 'data/config.json' },
        ],
        isVirtualBuild: false,
        isWritingFiles: true,
        transpileOptions: {
          indent: true,
          includeComments: false,
        },
        sourceGenerationOptions: {
          platform: 'roku',
          sourceMode: 'individual',
          maxLines: 1000,
          maxKb: 100,
          bundlePath: '',
          bundleFileTemplate: '',
        },
        generateBuildData: false,
        buildFlags: {},
        tsConfig: '',
        tsCompilerOptions: {},
      } as FinalizedHsConfig;

      // Test 1: Hash should be consistent for same inputs
      const hash1 = computeBuildHash(config);
      const hash2 = computeBuildHash(config);
      expect(hash1).toBe(hash2);
      expect(hash1).toBeTruthy();
      expect(typeof hash1).toBe('string');

      // Test 2: Hash should change when static file content changes
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(staticDir, 'image.png'), 'updated-image-data');
      const hash3 = computeBuildHash(config);
      expect(hash3).not.toBe(hash1);

      // Test 3: Hash should change when static file destination path changes
      const configWithDifferentDest: FinalizedHsConfig = {
        ...config,
        staticFiles: [
          { src: 'static/image.png', dest: 'new-assets/image.png' }, // Changed dest
          { src: 'static/config.json', dest: 'data/config.json' },
        ],
      };
      const hash4 = computeBuildHash(configWithDifferentDest);
      expect(hash4).not.toBe(hash1);

      // Test 4: Hash should change when adding a static file
      fs.writeFileSync(path.join(staticDir, 'new-file.txt'), 'new content');
      const configWithNewFile: FinalizedHsConfig = {
        ...config,
        staticFiles: [
          ...config.staticFiles!,
          { src: 'static/new-file.txt', dest: 'data/new-file.txt' },
        ],
      };
      const hash5 = computeBuildHash(configWithNewFile);
      expect(hash5).not.toBe(hash1);

      // All tests passed - caching feature works correctly
      expect(true).toBe(true);
    } finally {
      // Cleanup
      if (fs.existsSync(testDir)) {
        fs.rmSync(testDir, { recursive: true, force: true });
      }
    }
  });
});
