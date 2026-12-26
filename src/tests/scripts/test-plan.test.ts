import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { selectCases } from '../../../scripts/differential/suites.mjs';
import { selectTests } from '../../../scripts/test-plan.mjs';

const moduleTests = ['declarations', 'dependencies', 'outputs', 'ownership']
  .map(name => 'src/tests/sanity/module-cache-' + name + '.test.ts');

const arrow = 'closures/closure-arrow-sanity';
const defaults = 'diagnostics/function-restrictions';
const imports = 'modules/import-runtime';
const classNames = 'classes/class-name-collisions';
const objectCalls = 'call-expression/call-expressions-object';
const math = 'call-expression/call-expressions-math';
const numbers = 'member-expressions/member-expression-Number-constants';
const operators = 'operators/operator';
const typeofNull = 'operators/typeof-null-void';
const decorators = ['diagnostics/typescript-validation-diagnostics', 'sanity/differential'];

it.each([
  ['DiagnosticMessages', numbers],
  ['Program', classNames],
  ['emitter/ArrowDefaultArguments', defaults],
  ['emitter/BinaryExpression-utils', operators],
  ['emitter/CallExpression-utils', defaults],
  ['emitter/CallExpressionExpressionHandler', 'diagnostics/api-restrictions', objectCalls, math, 'call-expression/call-expressions-array-method'],
  ['emitter/EmitUtils', imports, classNames],
  ['emitter/EmitVisitor', 'member-expressions/unused-access', operators, math],
  ['emitter/FunctionManager', arrow, numbers, objectCalls, math],
  ['emitter/Identifier-utils', numbers],
  ['emitter/InlineArrayCallbackLowering', arrow],
  ['emitter/InverseTrig', math],
  ['emitter/LocalIdentifierBindings', arrow],
  ['emitter/MemberExpression-utils', imports, classNames, math],
  ['emitter/MemberExpressionHandler', 'member-expressions/string-array-index', numbers],
  ['emitter/ModuleManager', imports, classNames],
  ['emitter/NullishCoalescing-utils', arrow, typeofNull],
  ['emitter/NullishValue', defaults, typeofNull],
  ['emitter/ObjectIs', 'diagnostics/api-restrictions', objectCalls],
  ['emitter/TypeofExpression', typeofNull, 'operators/typeof-object-guards'],
  ['emitter/UnaryExpression-utils', operators],
  ['emitter/brs-utils', operators, math],
  ['emitter/class-builder', classNames],
  ['emitter/enumMap', math],
  ['emitter/module-const-inline', operators, math],
  ['ir/bindings', arrow, 'async/async-arrow-calls'],
  ['node-library/NodeLibraryGenerator', 'node-library/node-library-generation'],
  ['typescript/TSProgram', ...decorators, 'diagnostics/api-restrictions', numbers, objectCalls, math],
  ['typescript/decorator-diagnostics', ...decorators],
  ['typescript/im-memory-compiler-host', 'sanity/modules-imports'],
])('selects focused regressions when only src/%s.ts changes', (source, ...expected) => {
  const { tests } = selectTests(['src/' + source + '.ts']);
  expect(tests).toEqual(expect.arrayContaining(expected.map(name => 'src/tests/' + name + '.test.ts')));
});

it('adds just the arrow diagnostic file to the shared checks for known null arguments', () => {
  const fallback = selectTests(['src/unknown.ts']);
  const plan = selectTests(['src/emitter/ArrowDefaultArguments.ts']);
  expect(plan.tests).toEqual(['src/tests/diagnostics/function-restrictions.test.ts', ...fallback.tests]);
  expect(plan.comparisons).toEqual(fallback.comparisons);
});

it.each([
  ['src/DiagnosticMessages.ts', 'diagnostics/typescript-validation-diagnostics', { case: 'suppression-next-method-bounded' }, 1],
  ['src/hs_bridge_core.brs', 'operators/runtime-fast-paths', { group: 'runtime' }, 96],
  ['src/emitter/BundleWriter.ts', 'sanity/brightscript-writer', { group: 'maps' }, 192],
  ['src/Program.ts', 'sanity/typed-ir', { suite: 'regressions' }, 20],
  ['package-lock.json', 'sanity/diagnostics', { suite: 'regressions' }, 20],
] as const)('recommends existing tests and a nonempty differential selection for %s', (file, test, selector, count) => {
  const plan = selectTests([file]);
  expect(plan.tests).toContain('src/tests/' + test + '.test.ts');
  expect(plan.comparisons).toContainEqual(expect.objectContaining({ selector }));
  expect(selectCases(selector)).toHaveLength(count);
  expect(plan.consumer).toBe(true);
});

it.each([
  ['src/emitter/EmitVisitor.ts', 'suppression-next-property-single', 'suppression-next-property-bounded', 'narrowing-defined-outside-unknown'],
  ['src/emitter/CallExpressionExpressionHandler.ts', 'hs-order-api-api-across', 'hs-order-infinity-infinity-across', 'syntax-object-alone'],
  ['src/emitter/ObjectIs.ts', 'hs-order-api-infinity-across', 'hs-order-string-api-repeats', 'syntax-object-alone'],
  ['src/emitter/FunctionManager.ts', 'closures-defaults-arrow-bundle', 'closures-sibling-arrow-bundle'],
  ['src/emitter/ModuleManager.ts', 'modules-resolution-namespace-direct-bundle', 'modules-resolution-named-direct-bundle'],
  ['src/emitter/ClassManager.ts', 'syntax-extra-collision-dependency', 'syntax-extra-collision-mixed'],
  ['src/emitter/MemberExpressionHandler.ts', 'union-array-invalidated', 'union-array-guard'],
  ['src/typescript/TSProgram.ts', 'parser-decorator-await', 'parser-unterminated-line', 'suppression-next-property-single', 'narrowing-defined-outside-unknown'],
  ['src/typescript/decorator-diagnostics.ts', 'parser-decorator-await', 'parser-unterminated-line'],
  ['src/emitter/BundleWriter.ts', 'runtime-0-inline-bundle', 'runtime-0-inline-individual'],
  ['src/HsFile.ts', 'runtime-0-inline-bundle', 'runtime-0-inline-individual'],
  ['src/RokuSourceGenerator.ts', 'runtime-0-inline-bundle', 'runtime-0-inline-individual'],
  ['src/build-outputs.ts', 'runtime-0-inline-bundle', 'ts-order-arity-assignment-across', 'recovery-edit-annotation-direct-bundle'],
  ['src/cli.ts', 'runtime-0-inline-bundle', 'ts-order-arity-assignment-across'],
  ['src/diagnosticUtils.ts', 'ts-order-arity-assignment-across', 'severity-shifted-default-single'],
  ['src/DiagnosticMessages.ts', 'unsafe-property-explicit', 'unsafe-property-implicit'],
])('selects the affected family and controls for %s alone', (file, ...expected) => {
  const { comparisons, tests } = selectTests([file]);
  const ids = comparisons.flatMap(({ selector }) => selectCases(selector).map(fixture => fixture.id));
  expect(tests.length).toBeGreaterThan(0);
  expect(ids).toEqual(expect.arrayContaining(expected));
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.length).toBeLessThan(selectCases({ suite: 'focused' }).length);
});

it('recommends overlapping groups only once and keeps both syntax suites', () => {
  const { comparisons, tests } = selectTests([
    'src/diagnosticUtils.ts', 'src/emitter/EmitVisitor.ts', 'src/DiagnosticMessages.ts',
    'src/emitter/ClassManager.ts', 'src/emitter/CallExpression-utils.ts', 'src/cli.ts', 'src/emitter/MemberExpressionHandler.ts',
    'src/emitter/ObjectIs.ts', 'src/emitter/CallExpressionExpressionHandler.ts', 'src/tests/diagnostics/api-restrictions.test.ts',
  ]);
  expect(new Set(tests).size).toBe(tests.length);
  const ids = comparisons.flatMap(({ selector }) => selectCases(selector).map(fixture => fixture.id));
  expect(ids).toEqual(expect.arrayContaining(['suppression-next-method-bounded', 'syntax-object-alone', 'syntax-extra-collision-mixed']));
  expect(new Set(ids).size).toBe(ids.length);
});

it.each([
  ['src/emitter/CallExpressionExpressionHandler.ts', 'call-expression/call-expressions-array-method', 'narrowing-array-', 16],
  ['src/emitter/CallExpression-utils.ts', 'call-expression/call-expressions-array-method', 'narrowing-array-', 16],
  ['src/hs_bridge_core.brs', 'call-expression/call-expressions-array-method', 'narrowing-array-', 16],
  ['src/emitter/MemberExpressionHandler.ts', 'member-expressions/member-expression-Number-constants', 'syntax-number-', 4],
  ['src/DiagnosticMessages.ts', 'member-expressions/member-expression-Number-constants', 'syntax-number-', 4],
] as const)('includes all array push or numeric constant variants for %s', (file, test, prefix, count) => {
  const { tests, comparisons } = selectTests([file]);
  expect(tests).toContain('src/tests/' + test + '.test.ts');
  const fixtures = comparisons.flatMap(({ selector }) => selectCases(selector));
  expect(fixtures.filter(fixture => fixture.id.startsWith(prefix))).toHaveLength(count);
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

it('shows the pinned upstream command once for related operator edits', () => {
  const { write, plan } = repository();
  for (const operator of ['BinaryExpression-utils', 'UnaryExpression-utils', 'TypeofExpression']) {
    const file = 'src/emitter/' + operator + '.ts';
    const { tests, comparisons } = selectTests([file]);
    if (operator === 'TypeofExpression') {
      expect(tests).toContain('src/tests/operators/typeof-object-guards.test.ts');
      expect(tests).toContain('src/tests/operators/typeof-null-void.test.ts');
    } else {
      expect(tests).toContain('src/tests/operators/operator.test.ts');
    }
    expect(comparisons).toContainEqual(expect.objectContaining({
      selector: { suite: 'upstream', group: 'test262', upstream: '../fixtures' },
    }));
    for (const test of tests) write(test);
    write(file);
  }
  const { stdout, status } = plan();
  expect(status).toBe(0);
  const local = stdout.split('PR requirements')[0];
  expect(local.match(/--suite upstream --group test262 --upstream \.\.\/fixtures/g)).toHaveLength(1);
  expect(local.match(/--group runtime/g)).toHaveLength(1);
  expect(local).not.toContain('--suite full');
});

it('fails when compiler changes have no available local tests in an incomplete checkout', () => {
  const { plan, write } = repository();
  expect(plan().status).toBe(0);
  write('src/emitter/BundleWriter.ts');
  write('src/tests/source-map-paths.test.ts/README.md');
  const { status, stdout } = plan();
  expect(status).toBe(1);
  expect(stdout).toContain('No local tests available');
  expect(stdout).toContain('npm run test:sanity');
  expect(stdout).toMatch(/--reference .*--suite full/);
});
