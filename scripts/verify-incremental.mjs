import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

async function build(project, forceRebuild) {
  const { normalizeAndResolveConfig } = await import('../dist/config-utils.js');
  const { Program } = await import('../dist/Program.js');
  const config = normalizeAndResolveConfig({ project, forceRebuild });
  if (config.isVirtualBuild || !config.isWritingFiles) throw new Error('Verification requires a project that writes files.');
  const program = new Program(config);
  program.throwErroWhenErrorDetected = true;
  const start = performance.now();
  let error;
  try {
    await program.run({ skipUnchanged: false });
  } catch (e) {
    error = e.message;
  }

  const ms = Math.round(performance.now() - start);
  const outputs = Object.create(null);
  function record(file) {
    outputs[relative(config.cwd, file)] ??= createHash('sha256').update(readFileSync(file)).digest('hex');
  }
  if (!error) {
    for (const entry of readdirSync(config.outDir, { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && entry.name !== '.hosanna-build-cache') record(join(entry.parentPath, entry.name));
    }
    const { outputFilesByPath, nonTranspiledFilesByPath } = program.sourceGenerator;
    for (const file of Object.values(outputFilesByPath)) {
      if (file.isExcludedFromPlatform || file.isNotWriting) continue;
      record(file.outPath);
      if (config.sourceMap && file.isTextFile) record(file.sourceMapPath);
    }
    for (const file of Object.values(nonTranspiledFilesByPath)) record(file.outPath);
  }
  const diagnostics = program.getDiagnostics().map(({ file, ...rest }) => ({ ...rest, file: file?.srcPath }));
  return { error, outputs, diagnostics, ms };
}

function run(project, forceRebuild) {
  return new Promise((resolve, reject) => {
    const child = fork(new URL(import.meta.url), ['--project', project, ...(forceRebuild ? ['--clean'] : [])]);
    let report;
    child.once('message', message => { report = message; });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0 && report) resolve(report);
      else reject(new Error('Verification process failed'));
    });
  });
}

const { values } = parseArgs({ options: { project: { type: 'string', default: 'hsconfig.json' }, clean: { type: 'boolean' } } });
if (!statSync(values.project, { throwIfNoEntry: false })?.isFile()) {
  throw new Error(`Project file not found at ${values.project}`);
}
if (process.send) {
  process.send(await build(values.project, !!values.clean));
} else {
  const incremental = await run(values.project, false);
  const clean = await run(values.project, true);
  console.log(`Incremental ${incremental.ms} ms, clean ${clean.ms} ms`);
  const paths = new Set([...Object.keys(incremental.outputs), ...Object.keys(clean.outputs)]);
  const differences = [...paths].filter(file => incremental.outputs[file] !== clean.outputs[file]);
  for (let i = 0; i < Math.max(incremental.diagnostics.length, clean.diagnostics.length); i++) {
    const a = incremental.diagnostics[i];
    const b = clean.diagnostics[i];
    if (!isDeepStrictEqual(a, b)) {
      differences.push(`diagnostics at #${i + 1} (incremental ${JSON.stringify(a) ?? 'missing'}, clean ${JSON.stringify(b) ?? 'missing'})`);
      break;
    }
  }
  if (incremental.error !== clean.error) differences.push('build result');
  if (differences.length) throw new Error(`Incremental build differs from clean build in ${differences.join(', ')}`);
  if (clean.error) throw new Error(clean.error);
  console.log(`Verified ${paths.size} outputs and ${clean.diagnostics.length} diagnostics against a clean build`);
}
