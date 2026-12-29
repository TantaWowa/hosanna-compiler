/* global require, AbortSignal, AbortController */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { packageNames, registry } = require('./npm-distribution.cjs');
const { main, verifyPublication } = require('./publish-npm.cjs');

const entry = { name: '@tantawowa/hsc-darwin-arm64', version: '1.54.1', integrity: 'sha512-expected' };
const response = (status, integrity) => ({
  ok: status === 200,
  status,
  json: async () => ({ dist: { integrity } }),
  body: { cancel: async () => {} },
});

function polling(fetchNext) {
  let elapsed = 0;
  const requests = [];
  const sleeps = [];
  return {
    requests,
    sleeps,
    elapsed: () => elapsed,
    dependencies: {
      now: () => elapsed,
      sleep: async milliseconds => { sleeps.push(milliseconds); elapsed += milliseconds; },
      fetchRegistry: async (url, options) => {
        requests.push({ url, options });
        return fetchNext(requests.length, milliseconds => { elapsed += milliseconds; });
      },
    },
  };
}

test('verifies matching integrity when npm exposes an accepted package after the old twenty-second window', async () => {
  const clock = polling(attempt => attempt <= 9 ? response(404) : response(200, entry.integrity));
  await verifyPublication(entry, clock.dependencies);
  assert.equal(clock.elapsed(), 45000);
  assert.equal(clock.requests.length, 10);
  assert.ok(clock.sleeps.every(milliseconds => milliseconds === 5000));
  assert.ok(clock.requests.every(({ url, options }) => url === `${registry}/${encodeURIComponent(entry.name)}/${entry.version}` && options.signal instanceof AbortSignal));
});

test('retries transient registry, network and response-body failures before matching integrity', async () => {
  const clock = polling(attempt => {
    if (attempt <= 4) return response([404, 408, 429, 503][attempt - 1]);
    if (attempt === 5) throw new Error('network connection reset');
    if (attempt === 6) return { ...response(200), json: async () => { throw new Error('response body timed out'); } };
    return response(200, entry.integrity);
  });
  await verifyPublication(entry, clock.dependencies);
  assert.equal(clock.elapsed(), 30000);
  assert.equal(clock.requests.length, 7);
});

test('stops immediately when published metadata has missing or different integrity', async () => {
  for (const integrity of [undefined, 'sha512-different']) {
    const clock = polling(() => response(200, integrity));
    await assert.rejects(verifyPublication(entry, clock.dependencies), /available with different bytes/);
    assert.equal(clock.requests.length, 1);
    assert.equal(clock.elapsed(), 0);
  }
});

test('stops immediately on permanent registry rejection', async () => {
  for (const status of [400, 401, 403]) {
    const clock = polling(() => response(status));
    await assert.rejects(verifyPublication(entry, clock.dependencies), new RegExp(`HTTP ${status}`));
    assert.equal(clock.requests.length, 1);
    assert.equal(clock.elapsed(), 0);
  }
});

test('stops after ten minutes of unavailable metadata or persistent registry failures', async () => {
  for (const status of [404, 503]) {
    const clock = polling(() => response(status));
    await assert.rejects(verifyPublication(entry, clock.dependencies), /within 10 minutes.*Stop and inspect/);
    assert.equal(clock.elapsed(), 600000);
    assert.equal(clock.requests.length, 120);
  }
});

test('slow requests and polling sleeps share the same deadline', async t => {
  const requestTimeouts = [];
  t.mock.method(AbortSignal, 'timeout', milliseconds => {
    requestTimeouts.push(milliseconds);
    return new AbortController().signal;
  });
  const clock = polling((attempt, advance) => {
    advance(attempt === 1 ? 589000 : 6000);
    return response(503);
  });
  await assert.rejects(verifyPublication(entry, clock.dependencies), /within 10 minutes/);
  assert.deepEqual(requestTimeouts, [15000, 6000]);
  assert.deepEqual(clock.sleeps, [5000]);
  assert.equal(clock.elapsed(), 600000);
  assert.equal(clock.requests.length, 2);
});

const env = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'TantaWowa/hosanna-compiler', GITHUB_REF: 'refs/heads/main',
  GITHUB_EVENT_NAME: 'workflow_dispatch', RUNNER_ENVIRONMENT: 'github-hosted',
  GITHUB_WORKFLOW_REF: 'TantaWowa/hosanna-compiler/.github/workflows/npm-release.yml@refs/heads/main',
  GITHUB_SHA: 'a'.repeat(40), RELEASE_SOURCE_SHA: 'a'.repeat(40), RELEASE_VISIBILITY: 'private',
};

function artifacts(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hsc-publish-contract-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const packages = packageNames.map(name => {
    const filename = `${name.replace('@', '').replace('/', '-')}-${entry.version}.tgz`;
    // Archive-content validation belongs to the distribution tests. These bytes
    // exercise the publisher's integrity and resume contract without npm writes.
    fs.writeFileSync(path.join(directory, filename), name);
    const integrity = `sha512-${createHash('sha512').update(name).digest('base64')}`;
    return { name, version: entry.version, filename, integrity };
  });
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ version: entry.version, packages, sourceSha: env.GITHUB_SHA, visibility: 'private' }));
  return { directory, packages, args: ['--version', entry.version, '--directory', directory, '--publish'] };
}

test('resumes identical retained artifacts without republishing and keeps the launcher last', async t => {
  const fixture = artifacts(t);
  const visible = new Set([fixture.packages[0].name]);
  const uploads = [];
  const dependencies = {
    env,
    fetchRegistry: async url => {
      const artifact = fixture.packages.find(item => url === `${registry}/${encodeURIComponent(item.name)}/${item.version}`);
      assert.ok(artifact);
      return response(visible.has(artifact.name) ? 200 : 404, artifact.integrity);
    },
    publishNpm: (args, directory) => {
      const artifact = fixture.packages.find(item => args[1] === path.join(directory, item.filename));
      assert.ok(artifact);
      assert.equal(visible.has(artifact.name), false, 'No accepted upload may be published twice.');
      uploads.push(artifact.name);
      visible.add(artifact.name);
      return '';
    },
  };
  await main(fixture.args, dependencies);
  assert.deepEqual(uploads, packageNames.slice(1));
  assert.equal(uploads.at(-1), '@tantawowa/hsc');
  await main(fixture.args, dependencies);
  assert.deepEqual(uploads, packageNames.slice(1));
});

test('rejects conflicting existing artifacts before uploading any missing package', async t => {
  const fixture = artifacts(t);
  let requests = 0;
  let uploads = 0;
  await assert.rejects(main(fixture.args, {
    env,
    fetchRegistry: async () => ++requests === 1 ? response(404) : response(200, 'sha512-different'),
    publishNpm: () => { uploads++; return ''; },
  }), /already exists with different bytes/);
  assert.equal(uploads, 0);
});

test('direct publication fails before registry access outside the protected release context or with mismatched artifacts', async t => {
  const fixture = artifacts(t);
  let requests = 0;
  for (const overrides of [
    { GITHUB_ACTIONS: undefined }, { GITHUB_REF: 'refs/heads/topic' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_WORKFLOW_REF: 'other' }, { RUNNER_ENVIRONMENT: 'self-hosted' }, { GITHUB_REPOSITORY: 'fork/compiler' },
    { RELEASE_VISIBILITY: 'public' }, { RELEASE_SOURCE_SHA: 'b'.repeat(40) }, { GITHUB_SHA: 'b'.repeat(40), RELEASE_SOURCE_SHA: 'b'.repeat(40) },
  ]) {
    await assert.rejects(main(fixture.args, {
      env: { ...env, ...overrides }, fetchRegistry: () => { requests++; },
    }), /requires|visibility|revision/);
  }
  assert.equal(requests, 0);
});
