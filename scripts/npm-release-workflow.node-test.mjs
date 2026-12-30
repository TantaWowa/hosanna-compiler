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
  assert.doesNotMatch(workflow, /--visibility|gh release create|--binaries/);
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
      github: {
        event_name: 'workflow_dispatch', ref: 'refs/heads/main', repository: 'TantaWowa/hosanna-compiler',
        event: { repository: { visibility: 'public' } }, actor_id: '359271984', actor: 'ops316', triggering_actor: 'ops316',
      },
      inputs: { publish: job === 'publish', check_trust: job === 'check-trust' },
      needs: { route: { result: 'skipped' }, prepare: { result: 'success' }, packages: { result: 'success' } },
      cancelled: () => false,
    };
    assert.equal(runInNewContext(gate, request), true);
    for (const change of [
      { actor_id: '1' }, { triggering_actor: 'outsider' }, { event_name: 'pull_request' },
      { event: { repository: { visibility: 'private' } } }, { repository: 'fork/hosanna-compiler' },
      { ref: 'refs/heads/topic' },
    ]) {
      assert.equal(runInNewContext(gate, { ...request, github: { ...request.github, ...change } }), false);
    }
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

test('CI validates one clean CLI installation before uploading the archive and receipt', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const packages = workflow.split('\n  packages:\n')[1].split('\n  publish:\n')[0];
  assert.match(packages, /npm run package:npm .*--output artifacts\/npm/);
  assert.match(packages, /node scripts\/smoke-npm-package\.mjs "artifacts\/npm\/tantawowa-hsc-\$RELEASE_VERSION\.tgz"/);
  assert.match(packages, /artifacts\/npm\/\*\.tgz\s+artifacts\/npm\/manifest\.json/);
  assert.doesNotMatch(workflow, /PKG_TARGET|hscx-|linux-ci|binaries:|\.\/scripts\/build-npm-binary/);
  for (const [, action] of workflow.matchAll(/uses: (actions\/[^\s]+)/g)) assert.match(action, /@[a-f\d]{40}$/);
});

test('PR packages validate locally while manual release previews retain registry preflight', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const packages = workflow.split('\n  packages:\n')[1].split('\n  publish:\n')[0];
  const localValidation = packages.match(/- name: Verify packed artifact integrity\n([\s\S]*?)(?=\n      -|$)/)?.[1];
  assert.ok(localValidation, 'Every build must verify the packed artifacts before uploading them.');
  assert.doesNotMatch(localValidation, /\bif:/);
  assert.match(localValidation, /require\("\.\/scripts\/npm-distribution\.cjs"\)\.validateArtifacts\("artifacts\/npm", process\.env\.RELEASE_VERSION, \{ sourceSha: process\.env\.RELEASE_SOURCE_SHA \}\)/);

  const registryPreview = packages.match(/- name: Preview publication without registry writes\n([\s\S]*?)(?=\n      -|$)/)?.[1];
  assert.ok(registryPreview, 'Manual release previews must still check the registry.');
  assert.match(registryPreview, /^        if: github\.event_name == 'workflow_dispatch'$/m);
  assert.match(registryPreview, /npm run publish:npm -- --version "\$RELEASE_VERSION" --directory artifacts\/npm/);
  assert.doesNotMatch(registryPreview, /--publish/);
  assert.equal((packages.match(/npm run publish:npm/g) || []).length, 1, 'PR builds must not contain another registry publication preview.');
});

test('publication always checks anonymous public source, trust, visibility and main before uploading', () => {
  const workflow = readFileSync(new URL('../.github/workflows/npm-release.yml', import.meta.url), 'utf8');
  const [buildJobs, publishJob] = workflow.split('\n  publish:\n');
  assert.doesNotMatch(buildJobs, /raw\.githubusercontent/);
  const [beforeUpload] = publishJob.split('npm run publish:npm');
  assert.match(beforeUpload, /RELEASE_SOURCE_SHA: \$\{\{ needs.prepare.outputs.source_sha \}\}/);
  assert.doesNotMatch(beforeUpload, /if: env\.RELEASE_VISIBILITY/);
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
