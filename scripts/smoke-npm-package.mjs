import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const archive = resolve(process.argv[2] || '');
const version = process.argv[3];
assert.ok(process.argv[2] && version, 'Usage: node scripts/smoke-npm-package.mjs <archive> <version>');
const directory = mkdtempSync(join(tmpdir(), 'hsc-npm-smoke-'));
const binary = join(directory, 'node_modules/@tantawowa/hsc/bin/hsc.cjs');
const env = { ...process.env };
delete env.NODE_PATH;
delete env.HSC_LICENSE_KEY;
delete env.KEYGEN_ADMIN_TOKEN;
delete env.KEYGEN_ACCOUNT_ID;
delete env.KEYGEN_PRODUCT_ID;

function run(args) {
  const result = spawnSync(process.execPath, [binary, ...args], { cwd: directory, env, encoding: 'utf8', timeout: 120000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${binary} ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`);
  return `${result.stdout}\n${result.stderr}`;
}

function brightScriptFiles(path) {
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    const filename = join(path, entry.name);
    return entry.isDirectory() ? brightScriptFiles(filename) : entry.name.endsWith('.brs') ? [filename] : [];
  });
}

function verifyCompilation(outDir, tsConfig) {
  writeFileSync(join(directory, 'hsconfig.json'), JSON.stringify({
    rootDir: 'src',
    files: ['**/*.ts'],
    outDir,
    tsConfig,
    sourceMap: false,
    generateBuildData: false,
    sourceGenerationOptions: { platform: 'roku', sourceMode: 'individual', xmlScriptTemplates: [] },
    transpileOptions: { emitConsoleFilePathPrintStatements: false, emitLogTimings: false },
  }));
  run(['--project', 'hsconfig.json']);
  const output = brightScriptFiles(join(directory, outDir)).map(filename => readFileSync(filename, 'utf8')).join('\n');
  assert.match(output, /compilerSmoke/i, 'Installed CLI must emit the synthetic function as BrightScript.');
  assert.match(output, /\+\s*1/, 'Installed CLI must retain the synthetic function behavior.');
}

try {
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'hsc-consumer', private: true }));
  const installation = spawnSync('npm', ['install', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund', archive],
    { cwd: directory, env, encoding: 'utf8', timeout: 180000 });
  assert.ifError(installation.error);
  assert.equal(installation.status, 0, installation.stderr);
  assert.ok(run(['--version']).includes(version), 'Installed CLI must report its package version.');
  assert.ok(run(['--help']).includes('--project'), 'Installed CLI must expose the compiler CLI.');
  mkdirSync(join(directory, 'src'));
  writeFileSync(join(directory, 'src/main.ts'), 'export function compilerSmoke(value: number): number { return value + 1; }\n');
  verifyCompilation('out');
  writeFileSync(join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions: {} }));
  verifyCompilation('out-default-libs', './tsconfig.json');
  console.info(`Verified hsc ${version} help, version and compilation with HSC and TypeScript defaults without a license key.`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
