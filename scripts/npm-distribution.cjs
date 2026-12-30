/* global require, module, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const registry = 'https://registry.npmjs.org';
const packageNames = ['@tantawowa/hsc'];
const licenseFiles = ['LICENSE', 'LICENSE-0BSD', 'LICENSING.md'];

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
  if (env.RELEASE_VISIBILITY !== 'public') throw new Error('Publication requires public source.');
  return { sourceSha: env.RELEASE_SOURCE_SHA };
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

Install the Node.js CLI. Use Node.js 24.17 or later in the 24.x series.

\`\`\`sh
npm install --save-dev --save-exact @tantawowa/hsc@${version}
npx hsc --help
\`\`\`

Run \`npm exec -- hsc --project hsconfig.json\` in your project.

## Source and licensing

Get the [corresponding source for version ${version}](${sourceUrl}) under MPL-2.0.
The compiler and launcher use MPL-2.0 (LICENSE). Hosanna runtime code and snippets
embedded in generated apps use 0BSD (LICENSE-0BSD). You can ship closed-source apps.
See LICENSING.md and THIRD_PARTY_NOTICES.txt for details.
`);
}

function preparePackages({ version, output, sourceSha }) {
  stableVersion(version);
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('A full Git source revision is required.');
  output = path.resolve(output);
  if (fs.existsSync(output) && fs.readdirSync(output).length > 0) throw new Error(`Output must be empty: ${output}`);
  const name = packageNames[0];
  const sourceUrl = `https://github.com/TantaWowa/hosanna-compiler/tree/${sourceSha}`;
  const manifest = require('../package.json');
  const lock = require('../package-lock.json');
  const dependencies = Object.fromEntries(Object.keys(manifest.dependencies).map(id => [id, lock.packages[`node_modules/${id}`].version]));
  const directory = path.join(output, 'hsc');
  const compiled = path.join(root, 'dist/distro');
  const expected = ['package.json', 'README.md', 'THIRD_PARTY_NOTICES.txt', 'bin/hsc.cjs', ...licenseFiles];
  const generated = new Set(['build-info.json', 'embedded-brs-files-map.js']);
  for (const file of fs.readdirSync(compiled, { recursive: true, withFileTypes: true })) {
    if (file.isDirectory()) continue;
    const relative = path.relative(compiled, path.join(file.parentPath, file.name)).split(path.sep).join('/');
    if (!file.isFile() || (!generated.has(relative) && (!relative.endsWith('.js') ||
      !fs.existsSync(path.join(root, 'src', relative.slice(0, -3) + '.ts'))))) {
      throw new Error(`Unexpected distribution file: ${relative}`);
    }
    expected.push('dist/' + relative);
  }
  for (const file of [...generated, 'cli.js', 'build-flags.js', 'ProgramBuilder.js']) {
    if (!expected.includes('dist/' + file)) throw new Error(`Missing distribution file: ${file}`);
  }
  fs.mkdirSync(path.join(directory, 'bin'), { recursive: true });
  fs.cpSync(compiled, path.join(directory, 'dist'), { recursive: true });
  const launcher = path.join(directory, 'bin/hsc.cjs');
  fs.copyFileSync(path.join(root, 'distribution/npm/hsc.cjs'), launcher);
  fs.chmodSync(launcher, 0o755);
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({
    name, version, description: manifest.description, license: manifest.license,
    repository: { type: 'git', url: 'git+https://github.com/TantaWowa/hosanna-compiler.git' },
    publishConfig: { access: 'public', registry },
    bin: { hsc: 'bin/hsc.cjs' }, type: 'commonjs', engines: manifest.engines, dependencies,
    files: ['bin', 'dist', ...licenseFiles, 'README.md', 'THIRD_PARTY_NOTICES.txt'],
  }, null, 2) + '\n');
  writePublicTerms(directory, name, version, sourceUrl);
  const notice = fs.readFileSync(path.join(root, 'distribution/npm/vscode-LICENSE'), 'utf8');
  fs.writeFileSync(path.join(directory, 'THIRD_PARTY_NOTICES.txt'), `Visual Studio Code (range helper adapted in src/utils.ts)\n${notice}\n`);
  const [pack] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', output], directory));
  if (JSON.stringify(pack.files.map(file => file.path).sort()) !== JSON.stringify(expected.sort())) {
    throw new Error(`Unexpected contents in ${name}. Refusing publication.`);
  }
  const entry = { name, version, filename: pack.filename, integrity: sha512(path.join(output, pack.filename)) };
  const receipt = { version, sourceSha, packages: [entry] };
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}

function validateArtifacts(directory, version, { sourceSha } = {}) {
  stableVersion(version);
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  if (!/^[a-f0-9]{40}$/.test(manifest.sourceSha) || (sourceSha !== undefined && sourceSha !== manifest.sourceSha)) {
    throw new Error('Artifacts do not match the approved source revision.');
  }
  if (manifest.version !== version || JSON.stringify(manifest.packages.map(entry => entry.name)) !== JSON.stringify(packageNames)) {
    throw new Error('Release must contain only @tantawowa/hsc at the requested version.');
  }
  for (const entry of manifest.packages) {
    const filename = `${entry.name.replace('@', '').replace('/', '-')}-${version}.tgz`;
    if (entry.version !== version || entry.filename !== filename || sha512(path.join(directory, filename)) !== entry.integrity) {
      throw new Error(`Artifact version, filename or integrity mismatch: ${entry.name}`);
    }
  }
  return manifest;
}

module.exports = { argumentsFor, npm, packageNames, preparePackages, registry, releaseContext, stableVersion, validateArtifacts };
