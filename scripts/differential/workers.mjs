import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest } from './compare.cjs';

function compiler(path, recheck) {
  const cwd = realpathSync(path);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const scope = recheck ? ['--', '.', ':!scripts/differential/reference.json', ':!scripts/differential/approved.json'] : [];
  assert(!git('status', '--porcelain', '--untracked-files=no', ...scope), 'Use a clean compiler checkout');
  const dist = join(cwd, 'dist');
  const revision = git('rev-parse', 'HEAD');
  const buildDate = JSON.parse(readFileSync(join(cwd, 'dist/build-info.json'))).buildDate;
  const hashes = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(item => item.isFile())
    .map(item => [join(item.parentPath, item.name).slice(dist.length), digest(readFileSync(join(item.parentPath, item.name)))]);
  const fingerprint = { revision, buildDate, distHash: digest(JSON.stringify(hashes.sort())) };
  return { cwd, fingerprint, recheck };
}

export function stage(root, versions) {
  const dir = mkdtempSync(join(root, 'worker-'));
  for (const [side, { cwd }] of Object.entries(versions)) {
    const dest = join(dir, side);
    mkdirSync(dest);
    cpSync(join(cwd, 'dist'), join(dest, 'dist'), { recursive: true });
    copyFileSync(join(cwd, 'package.json'), join(dest, 'package.json'));
    symlinkSync(realpathSync(join(cwd, 'node_modules')), join(dest, 'node_modules'), 'dir');
  }
  return dir;
}

export function compilers(values) {
  const versions = {};
  if (values.reference) versions.reference = compiler(values.reference, !!values.recheck);
  versions.candidate = compiler(values.candidate, !!values.recheck);
  if (values.reference) {
    assert.notEqual(versions.reference.cwd, versions.candidate.cwd, 'Use separate compiler checkouts');
  }
  if (values['cleanup-reference']) versions.cleanup = compiler(values['cleanup-reference'], !!values.recheck);
  return versions;
}

export async function workers(jobs, versions, selected, visit) {
  assert(Number.isInteger(jobs) && jobs > 0 && jobs <= 16, 'Use 1 to 16 workers');
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'hsc-differential-'));
  let next = 0;
  async function worker() {
    const dir = stage(root, versions);
    while (next < selected.length) {
      const fixture = selected[next++];
      try {
        await visit(dir, fixture);
      } catch (error) {
        next = selected.length;
        throw new Error(`Failed to capture ${fixture.id}`, { cause: error });
      }
    }
  }
  try {
    const settled = await Promise.allSettled(Array.from({ length: Math.min(jobs, selected.length) }, worker));
    for (const result of settled) if (result.status === 'rejected') throw result.reason;
    for (const [key, version] of Object.entries(versions)) {
      assert.deepEqual(compiler(version.cwd, version.recheck), version, `${key} compiler changed during verification`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
