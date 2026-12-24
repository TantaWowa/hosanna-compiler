import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

async function rejectSource(text: string, slowReader = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'hsc-cli-diagnostics-'));
  try {
    writeFileSync(join(cwd, 'hsconfig.json'), JSON.stringify({
      cwd: '.', rootDir: '.', outDir: 'output/components', files: ['main.ts'], tsConfig: './tsconfig.json',
      sourceGenerationOptions: { sourceMode: 'individual' },
    }));
    writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { noEmit: true, skipLibCheck: true, types: [], target: 'ES2020' },
      include: ['*.ts'],
    }));
    const diagnostics = join(cwd, 'diagnostics.json');
    writeFileSync(diagnostics, '{}');
    writeFileSync(join(cwd, 'main.ts'), text);
    const child = spawn(process.execPath, [resolve('dist/cli.js'), '--project', 'hsconfig.json'], {
      cwd, env: { ...process.env, HSC_CONFIG: diagnostics, FORCE_COLOR: '0' }, timeout: 20000,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    if (slowReader) child.stdout.pause();
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr += chunk;
      if (stderr.includes('Build failed with critical errors')) child.stdout.resume();
    });
    child.once('exit', () => child.stdout.resume());
    const [code, signal] = await once(child, 'close');
    expect(signal).toBeNull();
    expect(code).toBe(1);
    return { stdout, stderr };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

it('sanity: preserves the full diagnostic stream when a pipe reader starts late', async () => {
  const text = Array.from({ length: 4500 }, (_, i) => 'const item' + i + ': number = "abc";').join('\n');
  const { stdout, stderr } = await rejectSource(text, true);
  expect(stderr).toContain('Build failed with critical errors');
  expect(stdout.match(/ - error TS2322/g) ?? []).toHaveLength(2);
  expect(stdout.match(/Errors: 4500/g) ?? []).toHaveLength(2);
  expect(stdout.match(/Build failed/g) ?? []).toHaveLength(2);
}, 30000);

it('sanity: preserves the skipped file warning for invalid array access', async () => {
  const { stdout, stderr } = await rejectSource('export function f(a: number[]) { a["x"]; }');
  expect(stdout).toContain('HS-1042_1');
  expect(stderr).toContain('error detected during transpile - skipping file: main.ts \n');
}, 30000);
