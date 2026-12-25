import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { upstreamCases } from './upstream.mjs';

assert(process.argv.length === 3, 'Usage: node scripts/differential/fetch-upstream.mjs NEW_DIR');
const root = resolve(process.argv[2]);
const suites = JSON.parse(readFileSync(new URL('upstream.json', import.meta.url), 'utf8'));
mkdirSync(root, { mode: 0o700 });
for (const [name, { repo, revision, directory, fixtures }] of Object.entries(suites)) {
  assert(/^[\w-]+$/.test(name) && /^[\w-]+\/[\w-]+$/.test(repo) && /^[a-f0-9]{40}$/.test(revision));
  const license = name === 'TypeScript' ? ['LICENSE.txt', 'ThirdPartyNoticeText.txt'] : ['LICENSE'];
  const files = [...license, ...fixtures.map(([, file]) => directory + '/' + file)];
  assert(files.every(file => /^[\w./-]+$/.test(file) && !file.split('/').includes('..')));
  const dest = join(root, name);
  const archive = join(root, name + '.tar.gz');
  mkdirSync(dest);
  console.log('Fetching', repo, revision);
  try {
    execFileSync('curl', ['-q', '--fail', '--silent', '--show-error', '--retry', '2', '--output', archive,
      'https://codeload.github.com/' + repo + '/tar.gz/' + revision]);
    execFileSync('tar', ['-xzf', archive, '-C', dest, '--strip-components=1', ...files.map(f => name + '-' + revision + '/' + f)]);
  } finally {
    rmSync(archive, { force: true });
  }
}
console.log('Verified', [...upstreamCases(root)].length, 'cases');
