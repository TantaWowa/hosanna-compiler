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
const cacheTests = ['build-cache', 'sanity/build-cache', 'sanity/emission-cache'];
const diagnosticTests = ['diagnostics/typescript-validation-diagnostics', 'diagnostics/diagnostic-filters'];
const expressionTests = ['brs/hs_type-check-helpers', 'operators/runtime-fast-paths'];
const recovery = { selector: { case: 'recovery-edit-annotation-direct-bundle' }, cost: '~4 s for 7 builds' };
const regressions = { selector: { suite: 'regressions' }, cost: '~6 s for 20 cases' };
const suppression = { selector: { case: 'suppression-next-method-bounded' }, cost: '~1 s' };
const suppressionGroup = { selector: { group: 'suppression' }, cost: 'about a minute for 192 cases' };
const runtime = { selector: { group: 'runtime' }, cost: '~26 s for 96 cases' };
const test262 = { selector: { suite: 'upstream', group: 'test262', upstream: '../fixtures' }, cost: 'tens of seconds for 120 cases with pinned fixtures' };
const order = { selector: { group: 'ts-order' }, cost: 'about a minute for 192 cases' };
const hsOrder = { selector: { group: 'hs-order' }, cost: 'about a minute for 192 cases' };
const severity = { selector: { group: 'severity' }, cost: 'about a minute for 192 cases' };
const narrowing = { selector: { group: 'narrowing' }, cost: 'about a minute for 192 cases' };
const syntax = { selector: { suite: 'legacy', group: 'syntax' }, cost: 'tens of seconds for 96 cases' };
const checks = [
  [/^src\/diagnostic-path\.ts$/, 'diagnostic paths', ['diagnostics/diagnostic-path', 'diagnostics/diagnostic-exclude-paths']],
  [/^src\/(DiagnosticMessages|emitter\/UnsafeAnyOperation)/,
    'diagnostic messages and unsafe operations', diagnosticTests, suppression,
    { selector: { group: 'unsafe' }, cost: 'about a minute for 192 cases' }],
  [/^src\/(diagnostic|cli-error|eslintMappings|emitter\/validation)/i,
    'diagnostic order, ranges and filtering', diagnosticTests, suppression, order, severity],
  [/^src\/cli\.ts$/, 'CLI output and exit status', ['sanity/cli-diagnostics'], runtime, order],
  [/^src\/(emitter\/EmitVisitor|typescript\/TSProgram)\.ts$/, 'expression statements and guards',
    ['sanity/unsafe-any-operation', 'member-expressions/unused-access'], suppressionGroup, narrowing],
  [/^src\/emitter\/(FunctionManager|FunctionDeclaration-utils|LiveClosureBindings)/,
    'closures and parameters', ['closures/closure-arrow-sanity', 'sanity/closure-mechanics'],
    { selector: { suite: 'focused', group: 'closures' }, cost: 'about a minute for 256 cases' }],
  [/^src\/emitter\/(ModuleManager|Identifier-utils)/, 'imports and module resolution', ['sanity/modules-imports', 'modules/module-codegen-regressions'],
    { selector: { suite: 'focused', group: 'modules' }, cost: '~13 s for 48 cases' }],
  [/^src\/emitter\/(ClassManager|Class-utils|class-builder)/, 'class names and declarations', ['sanity/classes-oop'],
    { selector: { suite: 'focused', group: 'syntax' }, cost: 'tens of seconds for 128 cases' }],
  [/^src\/(TypeUtils|emitter\/(MemberExpression|Assginment-utils))/, 'union narrowing and indexed access',
    ['member-expressions/general-member-expressions', 'operators/union-primitive-equality'],
    { selector: { group: 'union' }, cost: 'tens of seconds for 60 cases' }],
  [/^src\/emitter\/(BinaryExpression|UnaryExpression)/, 'operator semantics', [...expressionTests, 'operators/operator', 'operators/unary'], runtime, test262],
  [/^src\/emitter\/TypeofExpression\.ts$/, 'typeof and object guards', ['operators/typeof-null-void', 'operators/typeof-object-guards'], test262],
  [/^src\/emitter\/(CallExpression|Object-utils)/, 'calls and unsupported APIs', [...expressionTests, 'call-expression/call-expressions-object'],
    runtime, syntax, hsOrder],
  [/^src\/(hs_bridge_.*\.brs|emitter\/LogicalExpression)/, 'runtime helpers and expressions', expressionTests, runtime],
  [/^src\/(Roku)?SourceGenerator\.ts$/, 'generated code and XML', ['sanity/brightscript-writer'], runtime],
  [/^src\/(HsFile|SourceMapUtil|lib\/(MappedSourceNode|SourceIndentationUtil)|emitter\/(BundleWriter|HsSourceNode))/,
    'generated positions and bundles', ['source-map-paths', 'sanity/brightscript-writer'], runtime,
    { selector: { group: 'maps' }, cost: 'about a minute for 192 cases' }],
  [/^src\/((module|declaration)-cache|tests\/sanity\/module-cache-project)/,
    'module cache and importers', moduleTests, recovery],
  [/^src\/build-outputs\.ts$/, 'output cleanup on success and failure', cacheTests, recovery, runtime, order],
  [/^(src\/(build-cache|emission-cache|lib\/span-cache)|scripts\/verify-incremental)/,
    'incremental output and recovery', cacheTests, recovery],
  [/^scripts\/differential\//, 'comparison harness', ['sanity/differential', 'sanity/differential-coverage'], regressions],
  [/^scripts\/test-plan\.mjs$/, 'planner behavior', ['scripts/test-plan']],
];

function sources(...names) {
  const files = new Set(names.map(name => 'src/' + name + '.ts'));
  return file => files.has(file);
}

const numberTests = ['member-expressions/member-expression-Number-constants'];
const relatedChecks = [
  [sources('typescript/TSProgram', 'typescript/decorator-diagnostics'), 'parser recovery and type checking',
    ['diagnostics/typescript-validation-diagnostics', 'sanity/typed-ir', 'sanity/differential'], regressions],
  [file => /^src\/(hs_bridge_core\.brs|emitter\/CallExpression)/.test(file), 'array method return values',
    ['call-expression/call-expressions-array-method'], narrowing],
  [sources('emitter/MemberExpressionHandler', 'DiagnosticMessages'), 'numeric constants', numberTests, syntax],
  [sources('emitter/FunctionManager', 'emitter/Identifier-utils', 'typescript/TSProgram'), 'captured numeric constants', numberTests],
  [sources('emitter/MemberExpressionHandler'), 'indexed union reads', ['member-expressions/string-array-index']],
  [sources('emitter/ArrowDefaultArguments', 'emitter/CallExpression-utils', 'emitter/NullishValue'),
    'arrow default diagnostics', ['diagnostics/function-restrictions']],
  [sources('emitter/InlineArrayCallbackLowering', 'emitter/LocalIdentifierBindings', 'emitter/NullishCoalescing-utils', 'ir/bindings'),
    'arrow bindings', ['closures/closure-arrow-sanity']],
  [sources('ir/bindings'), 'async arrows', ['async/async-arrow-calls']],
  [sources('emitter/NullishValue', 'emitter/NullishCoalescing-utils'), 'null and void checks', ['operators/typeof-null-void']],
  [sources('emitter/EmitUtils', 'emitter/MemberExpression-utils', 'emitter/ModuleManager'), 'runtime imports', ['modules/import-runtime']],
  [sources('typescript/im-memory-compiler-host'), 'virtual imports', ['sanity/modules-imports']],
  [sources('Program', 'emitter/class-builder', 'emitter/EmitUtils', 'emitter/MemberExpression-utils', 'emitter/ModuleManager'),
    'class name collisions', ['classes/class-name-collisions']],
  [sources('node-library/NodeLibraryGenerator'), 'node library generation', ['node-library/node-library-generation']],
  [sources('emitter/ObjectIs'), 'object identity', ['call-expression/call-expressions-object', 'diagnostics/api-restrictions'], syntax, hsOrder],
  [sources('emitter/CallExpressionExpressionHandler', 'typescript/TSProgram'), 'identity diagnostics', ['diagnostics/api-restrictions']],
  [sources('emitter/FunctionManager', 'typescript/TSProgram'), 'captured object methods', ['call-expression/call-expressions-object']],
  [sources('emitter/EmitVisitor', 'emitter/brs-utils', 'emitter/module-const-inline'), 'literal powers', ['operators/operator']],
  [sources('emitter/CallExpressionExpressionHandler', 'emitter/EmitVisitor', 'emitter/FunctionManager', 'emitter/InverseTrig',
    'emitter/MemberExpression-utils', 'emitter/brs-utils', 'emitter/enumMap', 'emitter/module-const-inline', 'typescript/TSProgram'),
    'math calls and precision', ['call-expression/call-expressions-math']],
];
const broad = [null, 'shared or unknown impact', ['sanity/typed-ir', 'sanity/diagnostics', 'sanity/core-operations'], regressions];
const packageInputs = /^(package(-lock)?\.json|\.nvmrc|distribution\/|\.github\/workflows\/npm-release|tsconfig-distro|LICENS)/;
const packageScripts = /^scripts\/.*(npm|distro|Distro|generateBuildInfo|generateEmbeddedBrsFiles|release\.sh)/;
const isFile = file => statSync(file, { throwIfNoEntry: false })?.isFile();

export function selectTests(files, incomplete = false) {
  const tests = new Set();
  const reasons = new Set();
  const comparisons = new Map();
  let shared = incomplete;
  let consumer = incomplete;
  let packaging = incomplete;
  function include([, reason, names, ...selections]) {
    reasons.add(reason);
    for (const name of names) tests.add('src/tests/' + name + '.test.ts');
    for (const comparison of selections) comparisons.set(comparison, { ...comparison, reason });
  }
  for (const file of files) {
    if (packageInputs.test(file) || packageScripts.test(file)) packaging = true;
    if (file.endsWith('.md')) continue;
    if (/^src\/tests\/.*\.(test|spec)\.ts$/.test(file)) {
      if (isFile(file)) {
        tests.add(file);
        reasons.add('changed test files');
      } else shared = true;
      continue;
    }
    const match = checks.find(([rule]) => rule.test(file));
    if (match) include(match);
    else shared = true;
    for (const check of relatedChecks) if (check[0](file)) include(check);
    if (!/^(src\/tests\/|scripts\/(?!generate)|\.github\/)/.test(file)) consumer = true;
  }
  if ([...tests].some(file => !isFile(file))) shared = true;
  if (shared) include(broad);
  if (comparisons.has(suppressionGroup)) comparisons.delete(suppression);
  return { tests: [...tests].filter(isFile).sort(), reasons: [...reasons], comparisons: [...comparisons.values()], shared, consumer, packaging };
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
  } else if (shared) {
    console.log('No local tests available. Check the checkout and plan again.');
    process.exitCode = 1;
  } else if (files.size) {
    step('Documentation only. Check tracked whitespace and review links and new files manually', '<1 s', 'git diff --check ' + fork + ' --');
  } else console.log('No edits found. No focused run needed.');
  if (comparisons.length) console.log('Optional follow-up from a clean, built checkout. Use a new report directory for each run.');
  for (const { selector, reason, cost } of comparisons) {
    const options = Object.entries(selector).map(([key, value]) => '--' + key + ' ' + quote(value)).join(' ');
    const name = [selector.suite, selector.group, selector.case].filter(Boolean).join('-');
    step(reason, cost, 'node scripts/differential/run.mjs --golden --candidate . ' + options + ' --report ../report-' + name);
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
