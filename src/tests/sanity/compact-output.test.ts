import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const cli = resolve('dist/cli.js');
let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'hsc-compact-'));
  writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions: { skipLibCheck: true }, files: ['main.ts'] }));
});

afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function build(indent: boolean, generationOptions: Record<string, unknown> = {}) {
  const outDir = indent ? 'indented' : 'compact';
  writeFileSync(join(cwd, 'hsconfig.json'), JSON.stringify({
    cwd: '.', rootDir: '.', outDir, files: ['main.ts'], tsConfig: './tsconfig.json',
    transpileOptions: { indent },
    sourceGenerationOptions: { sourceMode: 'bundle', bundlePath: '', bundleFileTemplate: 'source.brs', ...generationOptions },
    logLevel: 'info'
  }));
  return spawnSync(process.execPath, [cli, '--project', 'hsconfig.json', '--forceRebuild'], { cwd, encoding: 'utf8' });
}

describe('CLI source generation', () => {
  it('sanity: indentation changes only leading whitespace in the emitted bundle', () => {
    writeFileSync(join(cwd, 'main.ts'), 'export function increment(value: number) { return value + 1; }');
    for (const indent of [true, false]) {
      const result = build(indent);
      expect(result.status, result.stderr).toBe(0);
    }
    const indented = readFileSync(join(cwd, 'indented/source.brs'), 'utf8');
    const compact = readFileSync(join(cwd, 'compact/source.brs'), 'utf8');
    expect(indented).toMatch(/^ +return value \+ 1$/m);
    expect(compact).toMatch(/^return value \+ 1$/m);
    expect(compact).toBe(indented.replace(/^ +/gm, ''));
  });

  it.each([
    { stage: 'bundle write', options: { bundlePath: '../occupied' }, error: /occupied/ },
    { stage: 'component write', options: { bundlePath: 'Scene.xml' }, error: /Scene\.xml/ },
    { stage: 'XML import generation', options: { xmlScriptTemplates: [{ path: 'Scene.xml', scriptPlaceholder: '<!--scripts-->' }] }, error: /includes/ },
  ])('sanity: a failed $stage exits nonzero even after a warning', ({ options, error }) => {
    writeFileSync(join(cwd, 'main.ts'), 'export function limit() { return Infinity; }');
    writeFileSync(join(cwd, 'occupied'), 'file in place of the bundle directory');
    writeFileSync(join(cwd, 'Scene.xml'), '<component name="Scene" extends="Group"/>');
    const result = build(true, options);
    expect(result.stdout).toContain('InfinityNotSupported');
    expect(result.stderr).toMatch(error);
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).not.toMatch(/Build succeeded|Finished transpiling/);
  });
});
