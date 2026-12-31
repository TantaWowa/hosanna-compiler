/* global require, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { preparePackages, stableVersion, validateArtifacts } = require('./npm-distribution.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hsc-npm-contract-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return { version: '2.5.0', sourceSha: 'a'.repeat(40), output: path.join(directory, 'packages') };
}

test('keeps the root package unpublished and declares both component licenses', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '../package-lock.json'), 'utf8'));
  assert.equal(manifest.private, true);
  assert.equal(manifest.license, '(MPL-2.0 AND 0BSD)');
  assert.equal(lock.packages[''].license, manifest.license);
  const terms = fs.readFileSync(path.join(__dirname, '../LICENSING.md'), 'utf8');
  for (const file of fs.readdirSync(path.join(__dirname, '../src')).filter(name => name.endsWith('.brs'))) {
    assert.ok(terms.includes(`src/${file}`), `Document the license of ${file}`);
    assert.match(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), /^' SPDX-License-Identifier: 0BSD\n/);
  }
});

test('requires an immutable source revision before packing', t => {
  const options = fixture(t);
  for (const sourceSha of ['', 'main', '1234567', 'a'.repeat(39) + '/']) {
    assert.throws(() => preparePackages({ ...options, sourceSha }), /source revision/);
  }
  assert.equal(fs.existsSync(options.output), false);
});

test('rejects non-release versions', () => {
  for (const version of ['next', '01.2.3', '2.5.0-rc.1', '2.0', '../file']) {
    assert.throws(() => stableVersion(version), /exact stable/);
  }
});

test('packs only the portable CLI, its runtime modules, source reference and notices', t => {
  const options = fixture(t);
  execFileSync('npm', ['run', 'build:distro'], { cwd: path.resolve(__dirname, '..') });
  const receipt = preparePackages(options);
  assert.equal(receipt.packages.length, 1);
  assert.deepEqual(validateArtifacts(options.output, options.version, options), receipt);
  const [entry] = receipt.packages;
  assert.equal(entry.name, '@tantawowa/hsc');
  const archive = path.join(options.output, entry.filename);
  const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
  const read = file => execFileSync('tar', ['-xOzf', archive, 'package/' + file], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  const manifest = JSON.parse(read('package.json'));
  assert.equal(manifest.name, entry.name);
  assert.equal(manifest.version, options.version);
  assert.equal(manifest.license, '(MPL-2.0 AND 0BSD)');
  assert.deepEqual(manifest.bin, { hsc: 'bin/hsc.cjs' });
  for (const property of ['scripts', 'devDependencies', 'optionalDependencies', 'os', 'cpu', 'libc', 'private']) {
    assert.equal(manifest[property], undefined, property);
  }
  const lock = require('../package-lock.json');
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    assert.equal(version, lock.packages['node_modules/' + name].version);
  }
  assert.ok(manifest.dependencies.typescript);
  assert.equal(manifest.dependencies.pkg, undefined);
  assert.match(read('bin/hsc.cjs'), /SPDX-License-Identifier: MPL-2.0/);
  assert.match(read('bin/hsc.cjs'), /require\('\.\.\/dist\/cli\.js'\)/);
  assert.match(read('dist/cli.js'), /ProgramBuilder/);
  assert.match(read('dist/build-flags.js'), /package\.json/);
  assert.match(read('dist/embedded-brs-files-map.js'), /hs_bridge_core\.brs/);
  assert.doesNotMatch(read('dist/embedded-brs-files-map.js'), /hs_core_brs_tests/);
  assert.doesNotMatch(list.join('\n'), /node_modules|hscx-|\.map\b|\/tests?\/|\/benchmarks\/|\.ts\b|\.node\b|pkg\.config/);
  for (const file of ['LICENSE', 'LICENSE-0BSD', 'LICENSING.md']) {
    assert.equal(read(file), fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
  }
  assert.match(read('THIRD_PARTY_NOTICES.txt'), /Microsoft/);
  assert.ok(read('README.md').includes('https://github.com/TantaWowa/hosanna-compiler/tree/' + options.sourceSha));
  assert.throws(() => preparePackages(options), /must be empty/);
  assert.throws(() => validateArtifacts(options.output, options.version, { sourceSha: 'b'.repeat(40) }), /revision/);
  fs.appendFileSync(archive, 'changed');
  assert.throws(() => validateArtifacts(options.output, options.version), /integrity/);
});
