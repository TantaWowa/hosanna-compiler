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
      expect(edited.files['main.brs']).toContain('hs_toString(value)');

      write('shared.ts', 'export type Value = string;');
      expect(compareWithForced().files['main.brs']).toContain('return "v=" + value');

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
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }, 30000);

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
