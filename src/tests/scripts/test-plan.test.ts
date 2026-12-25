import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { selectCases } from '../../../scripts/differential/suites.mjs';
import { selectTests } from '../../../scripts/test-plan.mjs';

const moduleTests = ['declarations', 'dependencies', 'outputs', 'ownership']
  .map(name => 'src/tests/sanity/module-cache-' + name + '.test.ts');

it.each([
  ['src/DiagnosticMessages.ts', 'diagnostics/typescript-validation-diagnostics', { case: 'suppression-next-method-bounded' }, 1],
  ['src/hs_bridge_core.brs', 'operators/runtime-fast-paths', { group: 'runtime' }, 96],
  ['src/emitter/BundleWriter.ts', 'sanity/brightscript-writer', { group: 'maps' }, 192],
  ['src/Program.ts', 'sanity/typed-ir', { suite: 'regressions' }, 20],
  ['package-lock.json', 'sanity/diagnostics', { suite: 'regressions' }, 20],
] as const)('recommends existing tests and a nonempty differential selection for %s', (file, test, selector, count) => {
  const plan = selectTests([file]);
  expect(plan.tests).toContain('src/tests/' + test + '.test.ts');
  expect(plan.comparisons).toMatchObject([{ selector }]);
  expect(selectCases(selector)).toHaveLength(count);
  expect(plan.consumer).toBe(true);
});

it('keeps cache callers and all recovery steps together without repeated selections', () => {
  const plan = selectTests(['src/tests/sanity/module-cache-project.ts', 'src/module-cache.ts', ...moduleTests]);
  expect(plan.tests).toEqual(moduleTests);
  expect(plan.comparisons).toHaveLength(1);
  const [fixture] = selectCases(plan.comparisons[0].selector);
  expect(fixture.edited && fixture.broken && fixture.repaired).toBeTruthy();
  expect(selectTests(['src/tests/sanity/module-cache-project.ts']).consumer).toBe(false);
});

it('broadens unknown edits alongside known edits and keeps packaging checks separate', () => {
  const plan = selectTests(['src/new-compiler-input.ts', 'src/diagnosticUtils.ts', 'scripts/package-npm.cjs']);
  expect(plan).toMatchObject({ shared: true, consumer: true, packaging: true });
  expect(plan.tests).toContain('src/tests/sanity/core-operations.test.ts');
  expect(plan.tests).toContain('src/tests/diagnostics/diagnostic-filters.test.ts');
  expect(selectTests(['src/tests/scripts/not-here.test.ts']).shared).toBe(true);
  expect(selectTests(['package.json']).packaging).toBe(true);
  expect(selectTests(['package-lock.json']).packaging).toBe(true);
});

function repository() {
  const cwd = mkdtempSync(join(tmpdir(), 'hsc-plan-'));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' });
  function write(file: string, content = 'old') {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  function plan(...args: string[]) {
    return spawnSync(process.execPath, [resolve('scripts/test-plan.mjs'), ...args], { cwd, env, encoding: 'utf8' });
  }
  git('init', '--quiet');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  write('README.md');
  write('.gitignore', 'dist/\nignored.test.ts\n');
  for (const name of ['committed', 'staged', 'unstaged', 'deleted', 'before']) write('src/tests/' + name + '.test.ts');
  git('add', '.');
  git('commit', '-qm', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { git, write, plan, cwd };
}

it('combines the merge-base diff with index and worktree paths, handles both sides of renames and never runs checks', () => {
  const { git, write, plan, cwd } = repository();
  write('src/tests/committed.test.ts', 'new');
  git('commit', '-qam', 'changed test');
  write('src/tests/staged.test.ts', 'new');
  git('add', 'src/tests/staged.test.ts');
  write('src/tests/staged.test.ts');
  write('src/tests/unstaged.test.ts', 'new');
  git('rm', 'src/tests/deleted.test.ts');
  git('mv', 'src/tests/before.test.ts', 'src/tests/after.test.ts');
  write("src/tests/new file's.test.ts");
  write('src/tests/ignored.test.ts');
  const status = git('status', '--porcelain');
  const { stdout, status: code } = plan();
  expect(code).toBe(0);
  expect(stdout).toContain('7 changed paths');
  expect(stdout).toContain('missing CLI build');
  expect(stdout).toContain('Impact is broad');
  for (const name of ['committed', 'staged', 'unstaged', 'after']) expect(stdout).toContain('src/tests/' + name + '.test.ts');
  expect(stdout).toContain("'src/tests/new file'\\''s.test.ts'");
  expect(stdout).not.toMatch(/(deleted|before|ignored)\.test\.ts/);
  expect(stdout).toContain('--minWorkers=1 --maxWorkers=2');
  expect(stdout.match(/npm run build/g)).toHaveLength(1);
  expect(plan('--base', 'HEAD').stdout).not.toContain('committed.test.ts');
  expect(git('status', '--porcelain')).toBe(status);
  expect(existsSync(join(cwd, 'dist'))).toBe(false);
});

it('keeps documentation feedback cheap, all PR gates ordered and release checks independent', () => {
  const { write, plan, cwd } = repository();
  write('README.md', 'changed');
  for (const file of ['cli.js', 'build-info.json', 'embedded-brs-files-map.js']) write('dist/' + file);
  const { stdout } = plan();
  const [local, pr] = stdout.split('PR requirements');
  expect(local).toContain('Documentation only');
  expect(local).not.toMatch(/vitest|differential|stale/);
  const [requirements, release] = pr.split('Release checks');
  expect(requirements.match(/npm run [\w:-]+/g)).toEqual(['npm run lint', 'npm run type-check', 'npm run build', 'npm run test:sanity']);
  expect(requirements).toContain('Full regression');
  expect(release).toMatch(/--golden .*--suite full/);
  expect(release).toMatch(/--reference .*--suite full/);
  expect(pr).not.toContain('install-local-hsc');
  write('src/cli.ts');
  utimesSync(join(cwd, 'dist/build-info.json'), 1, 1);
  expect(plan().stdout).toContain('stale CLI build');
  const missing = plan('--base', 'unknown-ref');
  expect(missing.status).toBe(1);
  expect(missing.stdout).toContain('Cannot compare against the base');
  expect(missing.stdout).toContain('npm run test:sanity');
});
