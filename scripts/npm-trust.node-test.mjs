import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyTrust } from './npm-trust.mjs';
import distribution from './npm-distribution.cjs';

const env = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: 'TantaWowa/hosanna-compiler',
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main', RUNNER_ENVIRONMENT: 'github-hosted',
  GITHUB_WORKFLOW_REF: 'TantaWowa/hosanna-compiler/.github/workflows/npm-release.yml@refs/heads/main',
  GITHUB_SHA: 'a'.repeat(40), RELEASE_SOURCE_SHA: 'a'.repeat(40), RELEASE_VISIBILITY: 'private',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.actions.githubusercontent.com/id?foo=bar',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'secret-request',
};

test('checks all five package identities without persisting or printing any credentials', async () => {
  const logs = [];
  const packages = [];
  await verifyTrust({
    env,
    log: message => logs.push(message),
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      if (options.method === 'GET') {
        assert.equal(url.searchParams.get('audience'), 'npm:registry.npmjs.org');
        assert.equal(options.headers.Authorization, 'Bearer secret-request');
        return { status: 200, json: async () => ({ value: 'secret-identity' }) };
      }
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer secret-identity');
      assert.ok(url.startsWith('https://registry.npmjs.org/-/npm/v1/oidc/token/exchange/package/'));
      packages.push(decodeURIComponent(url.split('/').pop()));
      return { status: 201, json: async () => ({ token: 'secret-registry' }) };
    },
  });
  assert.deepEqual(packages, distribution.packageNames);
  assert.equal(logs.length, 5);
  assert.doesNotMatch(logs.join('\n'), /secret/);
});

test('rejects untrusted workflow contexts and token endpoints before making requests', async () => {
  let count = 0;
  for (const override of [
    { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REF: 'refs/heads/topic' },
    { RELEASE_VISIBILITY: undefined }, { ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' },
    ...['http://runner.actions.githubusercontent.com/', 'https://fakeactions.githubusercontent.com/', 'https://runner.actions.githubusercontent.com@invalid.test/'].map(ACTIONS_ID_TOKEN_REQUEST_URL => ({ ACTIONS_ID_TOKEN_REQUEST_URL })),
  ]) {
    await assert.rejects(verifyTrust({ env: { ...env, ...override }, fetchImpl: () => { count++; } }));
  }
  assert.equal(count, 0);
});

test('reports every missing publisher, rejects malformed success and never logs response details', async () => {
  let calls = 0;
  await assert.rejects(verifyTrust({
    env, log: () => assert.fail('No exchange succeeded'),
    fetchImpl: async (_, { method }) => {
      if (method === 'GET') return { status: 200, json: async () => ({ value: 'secret' }) };
      calls++;
      if (calls === 1) throw new Error('secret network address');
      if (calls === 2) return { status: 201, json: async () => ({ value: 'secret' }) };
      return { status: 404, json: async () => ({ message: 'secret failure' }) };
    },
  }), error => {
    assert.doesNotMatch(error.message, /secret/);
    assert.match(error.message, /HTTP 404/);
    assert.match(error.message, /Missing npm exchange token/);
    assert.equal(error.message.split('\n').length, 5);
    return true;
  });
  assert.equal(calls, 5);
});
