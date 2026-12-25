import { onTestFinished, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function createModuleCacheProject() {
  const cwd = mkdtempSync(path.join(tmpdir(), 'hsc-modules-'));
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(cwd, { recursive: true, force: true });
  });

  const write = (file: string, text: string) => writeFileSync(path.join(cwd, file), text);
  const read = (file: string) => readFileSync(path.join(cwd, file), 'utf8');
  write('hsconfig.json', JSON.stringify({
    cwd: '.', rootDir: '.', outDir: 'output/components', files: ['*.ts'], tsConfig: './tsconfig.json',
    sourceGenerationOptions: { sourceMode: 'bundle', bundlePath: '../source', xmlScriptTemplates: [] },
  }));
  write('tsconfig.json', JSON.stringify({ compilerOptions: { noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  write('main.ts', 'export function count(): number { return 100; }');
  write('other.ts', "import { count } from './main'; export function other() { return count(); }");
  write('test.xml', '<component name="Test" extends="Group" />');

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

  return { cwd, write, read, run, snapshot };
}
