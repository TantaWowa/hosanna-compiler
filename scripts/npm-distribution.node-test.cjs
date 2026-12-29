/* global require, __dirname, process, Buffer */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync, execFileSync } = require('node:child_process');
const { platforms, preparePackages, stableVersion, validateArtifacts } = require('./npm-distribution.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hsc-npm-contract-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const binaries = path.join(directory, 'binaries');
  fs.mkdirSync(binaries);
  for (const platform of platforms) {
    fs.writeFileSync(path.join(binaries, `hscx-${platform.replace('darwin', 'macos')}`), Buffer.from(platform.startsWith('linux') ? '7f454c4600000000' : 'cffaedfe00000000', 'hex'));
  }
  fs.writeFileSync(path.join(binaries, 'THIRD_PARTY_NOTICES.txt'), 'Fixture notices\n');
  return { version: '1.54.1', sourceSha: 'a'.repeat(40), binaries, output: path.join(directory, 'packages') };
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

test('packs the exact licenses, matching source link and reviewed files for every platform and launcher', t => {
  const options = fixture(t);
  // Neither a source file nor a credential dropped beside the binary is packed.
  fs.writeFileSync(path.join(options.binaries, 'secret.key'), 'must-not-publish');
  fs.writeFileSync(path.join(options.binaries, 'compiler.js'), 'private implementation');
  const result = preparePackages(options);
  assert.equal(result.packages.length, 5);
  for (const entry of result.packages) {
    const archive = path.join(options.output, entry.filename);
    const packedFile = file => execFileSync('tar', ['-xOf', archive, `package/${file}`], { encoding: 'utf8' });
    const listing = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' });
    assert.doesNotMatch(listing, /secret|compiler\.js|\.map/);
    assert.match(listing, /package\/LICENSE/);
    const manifest = JSON.parse(packedFile('package.json'));
    assert.equal(manifest.version, options.version);
    assert.equal(manifest.license, entry.name === '@tantawowa/hsc' ? 'MPL-2.0' : '(MPL-2.0 AND 0BSD)');
    for (const file of ['LICENSE', 'LICENSE-0BSD', 'LICENSING.md']) {
      assert.equal(packedFile(file), fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
    }
    assert.match(packedFile('LICENSE'), /^Mozilla Public License Version 2.0/);
    assert.match(packedFile('LICENSE-0BSD'), /Permission to use, copy, modify/);
    const readme = packedFile('README.md');
    assert.match(readme, /MPL-2.0/);
    assert.match(readme, /0BSD/);
    assert.ok(readme.includes(`https://github.com/TantaWowa/hosanna-compiler/tree/${options.sourceSha}`));
    assert.doesNotMatch(readme, /proprietary|Hosanna Compiler Binary License/);
    assert.equal(packedFile('THIRD_PARTY_NOTICES.txt'), 'Fixture notices\n');
    assert.equal(manifest.scripts, undefined);
    if (entry.name === '@tantawowa/hsc') {
      assert.match(packedFile('bin/hsc.cjs'), /SPDX-License-Identifier: MPL-2.0/);
      assert.equal(Object.keys(manifest.optionalDependencies).length, 4);
      assert.deepEqual([...new Set(Object.values(manifest.optionalDependencies))], [options.version]);
    } else {
      assert.equal(manifest.cpu.length, 1);
      assert.equal(manifest.os.length, 1);
    }
  }
  assert.equal(validateArtifacts(options.output, options.version).packages.length, 5);
  fs.appendFileSync(path.join(options.output, result.packages[0].filename), 'tamper');
  assert.throws(() => validateArtifacts(options.output, options.version), /integrity mismatch/);
});

test('rejects missing binaries and JavaScript disguised as an executable before packing', t => {
  const options = fixture(t);
  fs.writeFileSync(path.join(options.binaries, 'hscx-macos-arm64'), '#!/usr/bin/env node\nprivate code');
  assert.throws(() => preparePackages(options), /native executable/);
  assert.equal(fs.existsSync(options.output), false);
  for (const version of ['latest', '../other', '1.2.3-next', '01.2.3', '']) assert.throws(() => stableVersion(version), /stable version/);
});

test('launcher forwards arguments and exit code and explains missing optional packages', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hsc-launcher-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.mkdirSync(path.join(directory, 'bin'));
  fs.copyFileSync(path.join(__dirname, '../distribution/npm/hsc.cjs'), path.join(directory, 'bin/hsc.cjs'));
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ version: '1.54.1' }));
  const run = (...args) => spawnSync(process.execPath, [path.join(directory, 'bin/hsc.cjs'), ...args], { encoding: 'utf8' });
  const absent = run('--help');
  assert.equal(absent.status, 1);
  assert.match(absent.stderr, /npm install --include=optional/);
  const platformDirectory = path.join(directory, `node_modules/@tantawowa/hsc-${process.platform}-${process.arch}`);
  fs.mkdirSync(path.join(platformDirectory, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(platformDirectory, 'package.json'), JSON.stringify({ version: '1.54.1' }));
  fs.writeFileSync(path.join(platformDirectory, 'bin/hsc'), '#!/bin/sh\nprintf "%s\\n" "$@"\nexit 7\n', { mode: 0o755 });
  const executed = run('--project', 'path with spaces/config.json');
  assert.equal(executed.status, 7);
  assert.equal(executed.stdout, '--project\npath with spaces/config.json\n');
  fs.writeFileSync(path.join(platformDirectory, 'package.json'), JSON.stringify({ version: '1.54.0' }));
  assert.match(run('--help').stderr, /Expected 1.54.1, found 1.54.0/);
});

test('private builds ship only the binary license, source terms, notices and approved executable or launcher', t => {
  const options = { ...fixture(t), visibility: 'private' };
  fs.writeFileSync(path.join(options.binaries, 'other.js'), 'not part of the package');
  const { packages } = preparePackages(options);
  const root = path.join(__dirname, '..');
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  assert.equal(packages.length, 5);
  for (const { name, filename } of packages) {
    const archive = path.join(options.output, filename);
    const packed = file => execFileSync('tar', ['-xOf', archive, `package/${file}`], { encoding: 'utf8' });
    const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
    assert.deepEqual(list.sort(), [
      'LICENSE', 'LICENSE-0BSD', 'README.md', 'THIRD_PARTY_NOTICES.txt', 'package.json',
      'source-licenses/LICENSE', 'source-licenses/LICENSE-0BSD', 'source-licenses/LICENSING.md',
      name === '@tantawowa/hsc' ? 'bin/hsc.cjs' : 'bin/hsc',
    ].map(file => `package/${file}`).sort());
    const manifest = JSON.parse(packed('package.json'));
    if (name === '@tantawowa/hsc') assert.doesNotMatch(packed('bin/hsc.cjs'), /SPDX-License-Identifier: MPL-2.0/);
    assert.equal(manifest.license, 'SEE LICENSE IN LICENSE');
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, options.version);
    assert.equal(manifest.scripts, undefined);
    assert.equal(packed('LICENSE'), read('distribution/npm/private/LICENSE'));
    assert.match(packed('LICENSE'), /^Hosanna Compiler Binary License/);
    assert.equal(packed('LICENSE-0BSD'), read('LICENSE-0BSD'));
    for (const file of ['LICENSE', 'LICENSE-0BSD', 'LICENSING.md']) assert.equal(packed(`source-licenses/${file}`), read(file));
    assert.equal(packed('THIRD_PARTY_NOTICES.txt'), 'Fixture notices\n');
    const readme = packed('README.md');
    assert.ok(readme.includes(`https://github.com/TantaWowa/hosanna-compiler/tree/${options.sourceSha}`));
    assert.ok(readme.includes(`@tantawowa/hsc@${options.version}`));
    assert.match(readme, /Repository access is required/);
  }
  const verify = overrides => validateArtifacts(options.output, options.version, { ...options, ...overrides });
  assert.equal(verify({}).sourceSha, options.sourceSha);
  assert.throws(() => verify({ visibility: 'public' }), /visibility/);
  assert.throws(() => verify({ sourceSha: 'b'.repeat(40) }), /revision/);
});

test('unrecognised visibility never selects binary terms', t => {
  assert.throws(() => preparePackages({ ...fixture(t), visibility: 'internal' }), /visibility/);
});
