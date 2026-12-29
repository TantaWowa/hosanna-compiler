/* global require, module, __dirname, Buffer */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const registry = 'https://registry.npmjs.org';
const platforms = ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64'];
const packageNames = [...platforms.map(platform => `@tantawowa/hsc-${platform}`), '@tantawowa/hsc'];
const licenseFiles = ['LICENSE', 'LICENSE-0BSD', 'LICENSING.md'];
function validateVisibility(visibility) {
  if (!['public', 'private'].includes(visibility)) throw new Error('Expected public or private repository visibility.');
}

function releaseContext(env) {
  const repository = 'TantaWowa/hosanna-compiler';
  const workflow = `${repository}/.github/workflows/npm-release.yml@refs/heads/main`;
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== repository || env.GITHUB_EVENT_NAME !== 'workflow_dispatch'
    || env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_WORKFLOW_REF !== workflow || env.RUNNER_ENVIRONMENT !== 'github-hosted') {
    throw new Error('Release requires the compiler npm workflow on main on a GitHub-hosted runner.');
  }
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) || env.RELEASE_SOURCE_SHA !== env.GITHUB_SHA) {
    throw new Error('Release requires the approved main revision.');
  }
  validateVisibility(env.RELEASE_VISIBILITY);
  return { sourceSha: env.RELEASE_SOURCE_SHA, visibility: env.RELEASE_VISIBILITY };
}

function distribution(visibility) {
  validateVisibility(visibility);
  const files = ['LICENSE', 'LICENSE-0BSD', 'README.md', 'THIRD_PARTY_NOTICES.txt'];
  if (visibility === 'private') {
    return {
      files: [...files, 'source-licenses'],
      contents: [...files, ...licenseFiles.map(file => `source-licenses/${file}`)],
      license: () => 'SEE LICENSE IN LICENSE',
      write(directory, name, version, sourceUrl) {
        const template = path.join(root, 'distribution/npm/private');
        fs.copyFileSync(path.join(template, 'LICENSE'), path.join(directory, 'LICENSE'));
        fs.copyFileSync(path.join(root, 'LICENSE-0BSD'), path.join(directory, 'LICENSE-0BSD'));
        fs.mkdirSync(path.join(directory, 'source-licenses'));
        for (const file of licenseFiles) fs.copyFileSync(path.join(root, file), path.join(directory, 'source-licenses', file));
        const readme = fs.readFileSync(path.join(template, 'README.md'), 'utf8');
        fs.writeFileSync(path.join(directory, 'README.md'), readme.replace('{name}', name).replaceAll('{version}', version).replace('{sourceUrl}', sourceUrl));
      },
    };
  }
  return {
    files: [...files, 'LICENSING.md'],
    contents: [...files, 'LICENSING.md'],
    license: name => name === '@tantawowa/hsc' ? 'MPL-2.0' : '(MPL-2.0 AND 0BSD)',
    write: writePublicTerms,
  };
}

function stableVersion(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version || '')) {
    throw new Error('An exact stable version is required, for example 1.54.1.');
  }
  return version;
}

function argumentsFor(argv, flags) {
  const options = {};
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--publish') options.publish = true;
    else if (flags.includes(flag) && argv[index + 1] && !argv[index + 1].startsWith('--')) {
      options[flag.slice(2)] = argv[++index];
    } else throw new Error(`Unknown or incomplete argument: ${flag}`);
  }
  stableVersion(options.version);
  return options;
}

function npm(args, cwd) {
  return execFileSync('npm', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function sha512(file) {
  return `sha512-${createHash('sha512').update(fs.readFileSync(file)).digest('base64')}`;
}

function writePublicTerms(directory, name, version, sourceUrl) {
  for (const file of licenseFiles) {
    fs.copyFileSync(path.join(root, file), path.join(directory, file));
  }
  fs.writeFileSync(path.join(directory, 'README.md'), `# ${name}

Hosanna compiles TypeScript to BrightScript for Roku. No license key is required.

Install the launcher, which selects the executable for your host.

\`\`\`sh
npm install --save-dev --save-exact @tantawowa/hsc@${version}
npx hsc --help
\`\`\`

Supports macOS and Linux with glibc on x64 and arm64. Keep npm optional dependencies enabled.

## Source and licensing

Get the [corresponding source for version ${version}](${sourceUrl}) under MPL-2.0.
The compiler and launcher use MPL-2.0 (LICENSE). Hosanna runtime code and snippets
embedded in generated apps use 0BSD (LICENSE-0BSD). You can ship closed-source apps.
See LICENSING.md and THIRD_PARTY_NOTICES.txt for details.
`);
}

function preparePackages({ version, binaries, output, sourceSha, visibility = 'public' }) {
  const terms = distribution(visibility);
  stableVersion(version);
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('A full Git source revision is required.');
  const sourceUrl = `https://github.com/TantaWowa/hosanna-compiler/tree/${sourceSha}`;
  binaries = path.resolve(binaries);
  output = path.resolve(output);
  if (fs.existsSync(output) && fs.readdirSync(output).length > 0) {
    throw new Error(`Output must be empty: ${output}`);
  }
  // Validate every input before creating any publishable package.
  const notices = fs.readFileSync(path.join(binaries, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
  if (!notices.trim()) throw new Error('Third-party notices are required.');
  for (const platform of platforms) {
    const binary = path.join(binaries, `hscx-${platform.replace('darwin', 'macos')}`);
    const stat = fs.lstatSync(binary);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Expected a regular executable: ${binary}`);
    const fd = fs.openSync(binary, 'r');
    const header = Buffer.alloc(8);
    try { fs.readSync(fd, header, 0, 8, 0); } finally { fs.closeSync(fd); }
    const magic = header.subarray(0, 4).toString('hex');
    const valid = platform.startsWith('linux') ? magic === '7f454c46' : ['cffaedfe', 'feedfacf', 'cafebabe'].includes(magic);
    if (!valid) throw new Error(`Expected a native executable, not JavaScript: ${binary}`);
  }
  fs.mkdirSync(output, { recursive: true });
  const entries = [];
  for (const name of packageNames) {
    const shortName = name.split('/')[1];
    const directory = path.join(output, shortName);
    fs.mkdirSync(path.join(directory, 'bin'), { recursive: true });
    const manifest = {
      name, version,
      description: 'Hosanna TypeScript to BrightScript compiler for Roku',
      license: terms.license(name),
      repository: { type: 'git', url: 'git+https://github.com/TantaWowa/hosanna-compiler.git' },
      publishConfig: { access: 'public', registry },
      files: ['bin', ...terms.files],
    };
    if (name === '@tantawowa/hsc') {
      manifest.bin = { hsc: 'bin/hsc.cjs' };
      manifest.engines = { node: '>=18' };
      manifest.optionalDependencies = Object.fromEntries(packageNames.slice(0, -1).map(dependency => [dependency, version]));
      const launcher = fs.readFileSync(path.join(root, 'distribution/npm/hsc.cjs'), 'utf8');
      const contents = visibility === 'private' ? launcher.replace(/^\/\/ SPDX-License-Identifier: MPL-2\.0\n/m, '') : launcher;
      fs.writeFileSync(path.join(directory, 'bin/hsc.cjs'), contents, { mode: 0o755 });
    } else {
      const platform = shortName.slice('hsc-'.length);
      const [os, cpu] = platform.split('-');
      manifest.os = [os];
      manifest.cpu = [cpu];
      if (os === 'linux') manifest.libc = ['glibc'];
      fs.copyFileSync(path.join(binaries, `hscx-${platform.replace('darwin', 'macos')}`), path.join(directory, 'bin/hsc'));
      fs.chmodSync(path.join(directory, 'bin/hsc'), 0o755);
    }
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    terms.write(directory, name, version, sourceUrl);
    fs.writeFileSync(path.join(directory, 'THIRD_PARTY_NOTICES.txt'), notices);
    const [pack] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', output], directory));
    const expected = [...terms.contents, 'package.json', name === '@tantawowa/hsc' ? 'bin/hsc.cjs' : 'bin/hsc'].sort();
    if (JSON.stringify(pack.files.map(file => file.path).sort()) !== JSON.stringify(expected)) {
      throw new Error(`Unexpected contents in ${name}; refusing publication.`);
    }
    entries.push({ name, version, filename: pack.filename, integrity: sha512(path.join(output, pack.filename)) });
  }
  const receipt = { version, sourceSha, visibility, packages: entries };
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

function validateArtifacts(directory, version, { sourceSha, visibility } = {}) {
  stableVersion(version);
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  validateVisibility(manifest.visibility);
  if (visibility !== undefined && visibility !== manifest.visibility) throw new Error('Artifact visibility differs from the release repository.');
  if (!/^[a-f0-9]{40}$/.test(manifest.sourceSha) || (sourceSha !== undefined && sourceSha !== manifest.sourceSha)) {
    throw new Error('Artifacts do not match the approved source revision.');
  }
  if (manifest.version !== version || JSON.stringify(manifest.packages.map(entry => entry.name)) !== JSON.stringify(packageNames)) {
    throw new Error('Release must contain all platform packages followed by the launcher at the requested version.');
  }
  for (const entry of manifest.packages) {
    const filename = `${entry.name.replace('@', '').replace('/', '-')}-${version}.tgz`;
    if (entry.version !== version || entry.filename !== filename || sha512(path.join(directory, filename)) !== entry.integrity) {
      throw new Error(`Artifact version, filename or integrity mismatch: ${entry.name}`);
    }
  }
  return manifest;
}

module.exports = { argumentsFor, npm, packageNames, platforms, preparePackages, registry, releaseContext, stableVersion, validateArtifacts };
