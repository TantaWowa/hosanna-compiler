import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { validateReleaseRequest } from './npm-release-preflight.mjs';

const sha = 'a'.repeat(40);
const request = {
  version: '1.54.1',
  manifestVersion: '1.54.0-next',
  publish: true,
  ref: 'refs/heads/main',
  sha,
  approvedSha: sha,
};

test('publication binds an exact stable version to the approved main commit', () => {
  assert.deepEqual(validateReleaseRequest(request), { version: '1.54.1', sourceSha: sha });
  assert.throws(() => validateReleaseRequest({ ...request, ref: 'refs/heads/feature' }), /only allowed from main/);
  assert.throws(() => validateReleaseRequest({ ...request, approvedSha: '' }), /exactly match/);
  assert.throws(() => validateReleaseRequest({ ...request, approvedSha: 'b'.repeat(40) }), /exactly match/);
  assert.throws(() => validateReleaseRequest({ ...request, version: '' }), /explicit release version/);
});

test('release requests reject ranges, prereleases, shell fragments and malformed commit ids', () => {
  for (const version of ['latest', '^1.54.1', '1.54.1-next', '01.54.1', '1.54.1\npublish=true', '1.54.1; id']) {
    assert.throws(() => validateReleaseRequest({ ...request, version }), /exact stable version/);
  }
  assert.throws(() => validateReleaseRequest({ ...request, sha: 'abc123' }), /full Git commit SHA/);
});

test('preview can build a feature branch without granting publication', () => {
  assert.deepEqual(validateReleaseRequest({ ...request, publish: false, ref: 'refs/heads/feature', approvedSha: '', version: '' }), {
    version: '1.54.0',
    sourceSha: sha,
  });
  assert.throws(() => validateReleaseRequest({ ...request, publish: false, approvedSha: 'b'.repeat(40) }), /preview source commit/);
});

test('CI grants publishing identity only to protected publication and authentication on main', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const [buildJobs, protectedJobs] = workflow.split('\n  publish:\n');
  const [publishJob, checkJob] = protectedJobs.split('\n  check-trust:\n');
  assert.ok(publishJob, 'A separate publication job is required.');
  assert.doesNotMatch(buildJobs, /id-token: write|contents: write|--publish\s*$/m);
  assert.match(publishJob, /if: github\.event_name == 'workflow_dispatch' && inputs\.publish && github\.ref == 'refs\/heads\/main'/);
  assert.match(publishJob, /environment: compiler-release/);
  assert.match(checkJob, /if: github\.event_name == 'workflow_dispatch' && inputs\.check_trust && !inputs\.publish && github\.ref == 'refs\/heads\/main'/);
  assert.match(checkJob, /environment: compiler-release/);
  assert.match(checkJob, /contents: read\s+id-token: write/);
  assert.doesNotMatch(checkJob, /contents: write|publish:npm|--publish|git push|npm publish/);
  assert.match(checkJob, /node scripts\/npm-trust\.mjs/);
  assert.match(workflow, /RELEASE_VISIBILITY: \$\{\{ github\.event\.repository\.visibility \}\}/);
  assert.match(workflow, /--visibility "\$RELEASE_VISIBILITY"/);
  assert.match(publishJob, /id-token: write/);
  assert.match(publishJob, /needs: \[prepare, packages\]/);
  assert.match(publishJob, /timeout-minutes: 60/);
  assert.doesNotMatch(workflow, /NODE_AUTH_TOKEN:|NPM_TOKEN|KEYGEN_|--provenance/);
});

test('manual publishing and authentication require successful prerequisites when the PR router is skipped', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  for (const job of ['publish', 'check-trust']) {
    const gate = workflow.split('\n  ' + job + ':\n    if: ')[1].split('\n')[0];
    assert.match(gate, /!cancelled\(\)/);
    const request = {
      github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main' },
      inputs: { publish: job === 'publish', check_trust: job === 'check-trust' },
      needs: { route: { result: 'skipped' }, prepare: { result: 'success' }, packages: { result: 'success' } },
      cancelled: () => false,
    };
    assert.equal(runInNewContext(gate, request), true);
    assert.equal(runInNewContext(gate, { ...request, cancelled: () => true }), false);
    for (const result of ['skipped', 'failure', 'cancelled']) {
      request.needs.prepare.result = result;
      assert.equal(runInNewContext(gate, request), false);
      request.needs.prepare.result = 'success';
      request.needs.packages.result = result;
      assert.equal(runInNewContext(gate, request), job === 'check-trust');
    }
  }
});

test('CI builds and smokes each target using its own OS and architecture and uploads only executable and license artifacts', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const binaries = workflow.split('\n  binaries:\n')[1].split('\n  packages:\n')[0];
  for (const platform of ['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64']) {
    assert.match(binaries, new RegExp(`platform: ${platform}\\n +runner:`));
  }
  assert.match(binaries, /runner: ubuntu-22\.04\s+target: node18-linux-x64/);
  assert.match(binaries, /runner: ubuntu-24\.04-arm\s+target: node18-linux-arm64/);
  assert.match(binaries, /runner: macos-15-intel\s+target: node18-macos-x64/);
  assert.match(binaries, /runner: macos-15\s+target: node18-macos-arm64/);
  assert.match(binaries, /bash scripts\/build-npm-binary\.sh/);
  assert.match(binaries, /architecture: .*'-x64'.*'x64'.*'arm64'/);
  const script = readFileSync(new URL('./build-npm-binary.sh', import.meta.url), 'utf8');
  assert.match(script, /node scripts\/smoke-npm-binary\.mjs/);
  assert.match(script, /platform=linux\/amd64/);
  assert.match(script, /platform=linux\/arm64/);
  assert.match(script, /git archive HEAD \| docker start/);
  assert.match(binaries, /HSC_LINUX_VM_ROOT: \$\{\{ vars\.HSC_LINUX_VM_ROOT \}\}/);
  assert.match(script, /cd -- "\$HSC_LINUX_VM_ROOT" && pwd -P/);
  assert.match(script, /df -P "\$vm_root".*!= \/Volumes\/x/);
  assert.doesNotMatch(script, /-w "\$vm_root"|HSC_LINUX_VM_ROOT:-/);
  assert.match(script, /mktemp -d "\$vm_root\/hsc\.XXXXXX"/);
  assert.match(script, /HOME="\$home" TMPDIR="\$home"/);
  assert.match(script, /--mount none/);
  assert.match(script, /--activate=false/);
  assert.match(script, /colima delete --force --data/);
  assert.match(script, /PKG_CACHE_PATH=\$\(mktemp -d "\$\{RUNNER_TEMP:\?\}\/hsc-pkg\.XXXXXX"\)\s+export PKG_CACHE_PATH/);
  assert.match(script, /lipo -verify_arch x86_64/);
  assert.doesNotMatch(script, /--no-bytecode|--public-packages|--privileged|--volume|GITHUB_TOKEN/);
  assert.match(binaries, /path: \|\s+dist\/bin\/\$\{\{ matrix\.binary \}\}\s+dist\/bin\/THIRD_PARTY_NOTICES\.txt/);
});

test('PR packages validate locally while manual release previews retain registry preflight', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const packages = workflow.split('\n  packages:\n')[1].split('\n  publish:\n')[0];
  const localValidation = packages.match(/- name: Verify packed artifact integrity\n([\s\S]*?)(?=\n      -|$)/)?.[1];
  assert.ok(localValidation, 'Every build must verify the packed artifacts before uploading them.');
  assert.doesNotMatch(localValidation, /\bif:/);
  assert.match(localValidation, /require\("\.\/scripts\/npm-distribution\.cjs"\)\.validateArtifacts\("artifacts\/npm", process\.env\.RELEASE_VERSION, \{ sourceSha: process\.env\.RELEASE_SOURCE_SHA, visibility: process\.env\.RELEASE_VISIBILITY \}\)/);

  const registryPreview = packages.match(/- name: Preview publication without registry writes\n([\s\S]*?)(?=\n      -|$)/)?.[1];
  assert.ok(registryPreview, 'Manual release previews must still check the registry.');
  assert.match(registryPreview, /^        if: github\.event_name == 'workflow_dispatch'$/m);
  assert.match(registryPreview, /npm run publish:npm -- --version "\$RELEASE_VERSION" --directory artifacts\/npm/);
  assert.doesNotMatch(registryPreview, /--publish/);
  assert.equal((packages.match(/npm run publish:npm/g) || []).length, 1, 'PR builds must not contain another registry publication preview.');
});

test('public release requires the exact public source and both modes recheck trust, visibility and main before the first upload', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const [buildJobs, publishJob] = workflow.split('\n  publish:\n');
  assert.doesNotMatch(buildJobs, /raw\.githubusercontent/);
  const [beforeUpload] = publishJob.split('npm run publish:npm');
  assert.match(beforeUpload, /RELEASE_SOURCE_SHA: \$\{\{ needs.prepare.outputs.source_sha \}\}/);
  assert.match(beforeUpload, /if: env\.RELEASE_VISIBILITY == 'public'/);
  assert.match(beforeUpload, /node scripts\/npm-trust\.mjs/);
  assert.ok(beforeUpload.includes('test "$(gh api "repos/$GITHUB_REPOSITORY" --jq .visibility)" = "$RELEASE_VISIBILITY"'));
  assert.ok(beforeUpload.includes('test "$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)" = "$RELEASE_SOURCE_SHA"'));
  assert.ok(beforeUpload.includes('https://raw.githubusercontent.com/TantaWowa/hosanna-compiler/$RELEASE_SOURCE_SHA'));
  assert.match(beforeUpload, /LICENSE LICENSE-0BSD LICENSING\.md src\/cli\.ts/);
  assert.match(beforeUpload, /curl --fail .*\| cmp - "\$file"/);
});

test('trust checks cannot publish, run from a branch, or omit the pinned main revision', () => {
  const check = { ...request, publish: false, checkTrust: true, version: '' };
  assert.equal(validateReleaseRequest(check).sourceSha, request.sha);
  assert.throws(() => validateReleaseRequest({ ...check, publish: true, version: '1.2.3' }), /Cannot publish/);
  assert.throws(() => validateReleaseRequest({ ...check, ref: 'refs/heads/feature' }), /only allowed from main/);
  assert.throws(() => validateReleaseRequest({ ...check, approvedSha: '' }), /exactly match/);
});
