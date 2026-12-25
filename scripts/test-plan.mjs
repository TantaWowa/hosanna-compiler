import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';

const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const paths = (...args) => git(...args).split('\0').filter(Boolean);

function changes(base) {
  const files = new Set(paths('status', '--porcelain=v1', '--no-renames', '-z', '-uall').map(line => line.slice(3)));
  try {
    const fork = git('merge-base', 'HEAD', '--end-of-options', base).trim();
    for (const file of paths('diff', '--name-only', '--no-renames', '-z', fork, 'HEAD', '--')) files.add(file);
    return { files, fork };
  } catch {
    return { files };
  }
}

function staleBuild(files) {
  const outputs = ['dist/cli.js', 'dist/build-info.json', 'dist/embedded-brs-files-map.js'];
  if (!outputs.every(existsSync)) return 'missing CLI build';
  const built = statSync('dist/build-info.json').mtimeMs;
  const inputs = paths('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'src', 'scripts', 'package*.json', 'tsconfig*.json');
  for (const file of new Set([...inputs, ...files])) {
    if (!/^(src\/(?!tests\/).*\.ts|src\/.*\.brs|scripts\/generate(BuildInfo|EmbeddedBrsFiles)\.js|package(-lock)?\.json|tsconfig(-build)?\.json)$/.test(file)) continue;
    const input = statSync(file, { throwIfNoEntry: false });
    if (!input || input.mtimeMs > built) return 'possibly stale CLI build (changed or missing input)';
  }
}

const moduleTests = ['declarations', 'dependencies', 'outputs', 'ownership'].map(part => 'sanity/module-cache-' + part);
const recovery = { selector: { case: 'recovery-edit-annotation-direct-bundle' }, cost: '~4 s for 7 builds' };
const regressions = { selector: { suite: 'regressions' }, cost: 'several seconds for 20 cases' };
const checks = [
  [/^src\/diagnostic-path\.ts$/, 'diagnostic paths', ['diagnostics/diagnostic-path', 'diagnostics/diagnostic-exclude-paths']],
  [/^src\/(diagnostic|cli-error|eslintMappings|emitter\/(validation|UnsafeAnyOperation))/i,
    'diagnostic ranges and filtering', ['diagnostics/typescript-validation-diagnostics', 'diagnostics/diagnostic-filters'],
    { selector: { case: 'suppression-next-method-bounded' }, cost: '~1 s' }],
  [/^src\/(hs_bridge_.*\.brs|emitter\/(BinaryExpression|UnaryExpression|LogicalExpression|CallExpression|Object-utils))/,
    'runtime helpers and expressions', ['brs/hs_type-check-helpers', 'operators/runtime-fast-paths'],
    { selector: { group: 'runtime' }, cost: '~26 s for 96 cases' }],
  [/^src\/(SourceMapUtil|lib\/(MappedSourceNode|SourceIndentationUtil)|emitter\/(BundleWriter|HsSourceNode))/,
    'generated positions and bundles', ['source-map-paths', 'sanity/brightscript-writer'],
    { selector: { group: 'maps' }, cost: 'about a minute for 192 cases' }],
  [/^src\/((module|declaration)-cache|tests\/sanity\/module-cache-project)/,
    'module cache and importers', moduleTests, recovery],
  [/^(src\/(build-cache|build-outputs|emission-cache|lib\/span-cache)|scripts\/verify-incremental)/,
    'incremental output and recovery', ['build-cache', 'sanity/build-cache', 'sanity/emission-cache'], recovery],
  [/^scripts\/differential\//, 'comparison harness', ['sanity/differential', 'sanity/differential-coverage'], regressions],
  [/^scripts\/test-plan\.mjs$/, 'planner behavior', ['scripts/test-plan']],
];
const broad = [null, 'shared or unknown impact', ['sanity/typed-ir', 'sanity/diagnostics', 'sanity/core-operations'], regressions];
const packageInputs = /^(package(-lock)?\.json|\.nvmrc|distribution\/|\.github\/workflows\/npm-release|tsconfig-distro|LICENS)/;
const packageScripts = /^scripts\/.*(npm|distro|Distro|generateBuildInfo|generateEmbeddedBrsFiles|release\.sh)/;

export function selectTests(files, incomplete = false) {
  const tests = new Set();
  const reasons = new Set();
  const comparisons = new Map();
  let shared = incomplete;
  let consumer = incomplete;
  let packaging = incomplete;
  function include([, reason, names, comparison]) {
    reasons.add(reason);
    for (const name of names) tests.add('src/tests/' + name + '.test.ts');
    if (comparison) comparisons.set(comparison, { ...comparison, reason });
  }
  for (const file of files) {
    if (packageInputs.test(file) || packageScripts.test(file)) packaging = true;
    if (file.endsWith('.md')) continue;
    if (/^src\/tests\/.*\.(test|spec)\.ts$/.test(file)) {
      if (existsSync(file)) {
        tests.add(file);
        reasons.add('changed test files');
      } else shared = true;
      continue;
    }
    const match = checks.find(([rule]) => rule.test(file));
    if (match) include(match);
    else shared = true;
    if (!/^(src\/tests\/|scripts\/(?!generate)|\.github\/)/.test(file)) consumer = true;
  }
  if ([...tests].some(file => !existsSync(file))) shared = true;
  if (shared) include(broad);
  return { tests: [...tests].filter(existsSync).sort(), reasons: [...reasons], comparisons: [...comparisons.values()], shared, consumer, packaging };
}

function quote(path) {
  return /^[\w./-]+$/.test(path) ? path : "'" + path.replaceAll("'", "'\\''") + "'";
}

function printPlan(base) {
  const { files, fork } = changes(base);
  const { tests, reasons, comparisons, shared, consumer, packaging } = selectTests(files, !fork);
  console.log('Advisory only. No tests or builds run. Costs are rough local estimates.');
  if (!fork) {
    console.log('Cannot compare against the base. Fetch it or pass a valid --base and plan again.');
    process.exitCode = 1;
  }
  console.log('\nLocal feedback (' + files.size + ' changed paths)');
  const stale = staleBuild(files);
  if (stale) console.log('Warning: ' + stale + '. Use the build step below before CLI tests or comparisons.');
  if (shared) console.log('Impact is broad or uncertain. Follow the focused checks with the full PR sequence below.');
  const step = (reason, cost, command) => console.log('  ' + reason + ' (' + cost + ')\n    ' + command);
  if (tests.length) {
    const cost = tests.some(file => file.includes('cache') || file.includes('differential')) ? 'tens of seconds' : 'a few seconds per file';
    step(reasons.join(', '), cost, 'TZ=UTC NODE_OPTIONS=--max-old-space-size=16000 npx --no-install vitest --run ' +
      tests.map(quote).join(' ') + ' --minWorkers=1 --maxWorkers=2 --silent --reporter=verbose');
  } else if (files.size && !shared) {
    step('Documentation only. Check tracked whitespace and review links and new files manually', '<1 s', 'git diff --check ' + fork + ' --');
  } else if (!files.size && fork) console.log('No edits found. No focused run needed.');
  if (comparisons.length) console.log('Optional follow-up from a clean, built checkout. Use a new report directory for each run.');
  for (const { selector, reason, cost } of comparisons) {
    const [[option, value]] = Object.entries(selector);
    step(reason, cost, 'node scripts/differential/run.mjs --golden --candidate . --' + option + ' ' + value + ' --report ../report-' + value);
  }
  console.log('\nPR requirements (in order, in addition to local review and all CI checks on the PR head)');
  step('Lint', 'seconds', 'npm run lint');
  step('Type check', 'seconds', 'npm run type-check');
  step('Build CLI', '~3 s', 'npm run build');
  step('Sanity checks', 'tens of seconds', 'npm run test:sanity');
  if (consumer) step('For compiler changes, check a linked Roku consumer and inspect BrightScript and decoded maps. Adapt example paths', 'app dependent',
    'npm run install-local-hsc -- ../client1 && (cd ../client1 && npx --no-install hsc --project platforms/hsconfig-roku.dev.json)');
  if (packaging) {
    step('For packaging changes, run distribution tests', 'seconds', 'npm run test:npm');
    step('For packaging changes, inspect packages with all four binaries', 'depends on binaries',
      'npm run package:npm -- --version "$(node -p \'require("./package.json").version\')" --binaries dist/bin --output artifacts/npm');
  }
  step('Verify build, Full regression and all other applicable checks on the ready PR', 'CI queue dependent', 'gh pr checks');
  console.log('Only run the full local suite with an explicit request.');
  console.log('\nRelease checks (fresh clean builds, pinned fixtures in ../fixtures, new report directories)');
  step('Check approved outputs and runtime independently', '30+ min', 'node scripts/differential/run.mjs --golden --candidate . --suite full --upstream ../fixtures --jobs 4 --report ../release-golden');
  step('Compare both compilers, including clean and incremental controls', 'tens of minutes', 'node scripts/differential/run.mjs --reference ../reference --candidate . --suite full --upstream ../fixtures --jobs 4 --report ../release-paired');
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { base: { type: 'string', default: 'origin/main' } } });
  printPlan(values.base);
}
