import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { spawnSync } from 'child_process';

const tempDirs: string[] = [];
const compilerRoot = resolve(__dirname, '../../..');
const helperPath = join(compilerRoot, 'scripts/install-local-hsc.js');

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createFixture(withManifest = true) {
  const root = mkdtempSync(join(tmpdir(), 'hsc-install-local-'));
  tempDirs.push(root);
  const target = join(root, 'consumer project');
  const manifest = join(target, 'package.json');
  const receipt = join(root, 'npm-call.json');
  const npmCli = join(root, 'mock-npm.js');
  mkdirSync(target);
  if (withManifest) {
    writeFileSync(manifest, '{\n  "name": "example-consumer",\n  "private": true\n}\n');
  }
  writeFileSync(npmCli, `
    const fs = require('fs');
    fs.writeFileSync(process.env.MOCK_NPM_RECEIPT, JSON.stringify({
      args: process.argv.slice(2),
      cwd: process.cwd()
    }));
    process.exit(Number(process.env.MOCK_NPM_EXIT_STATUS || 0));
  `);
  return { target, manifest, receipt, npmCli };
}

function runHelper(fixture: ReturnType<typeof createFixture>, env: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [helperPath, fixture.target], {
    encoding: 'utf8',
    env: {
      ...process.env,
      npm_execpath: fixture.npmCli,
      MOCK_NPM_RECEIPT: fixture.receipt,
      ...env,
    },
  });
}

describe('install-local-hsc', () => {
  it('links this compiler through npm in the consumer project without changing its manifest', () => {
    const fixture = createFixture();
    const originalManifest = readFileSync(fixture.manifest, 'utf8');

    const result = runHelper(fixture);

    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(fixture.receipt, 'utf8'))).toEqual({
      args: ['link', compilerRoot, '--no-save'],
      cwd: realpathSync(fixture.target),
    });
    expect(readFileSync(fixture.manifest, 'utf8')).toBe(originalManifest);
    expect(existsSync(join(fixture.target, 'bin', 'hsc'))).toBe(false);
  });

  it('returns the npm failure status', () => {
    const fixture = createFixture();

    const result = runHelper(fixture, { MOCK_NPM_EXIT_STATUS: '23' });

    expect(result.status).toBe(23);
    expect(existsSync(fixture.receipt)).toBe(true);
  });

  it('rejects a target without package.json before invoking npm', () => {
    const fixture = createFixture(false);

    const result = runHelper(fixture);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('No package.json found in target project');
    expect(existsSync(fixture.receipt)).toBe(false);
  });

  it('explains how to run the helper when npm_execpath is unavailable', () => {
    const fixture = createFixture();

    const result = runHelper(fixture, { npm_execpath: undefined });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('npm run install-local-hsc');
    expect(existsSync(fixture.receipt)).toBe(false);
  });
});
