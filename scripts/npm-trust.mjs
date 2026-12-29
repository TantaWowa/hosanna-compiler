import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import distribution from './npm-distribution.cjs';

async function request(fetchImpl, url, method, token, status, stage) {
  let result;
  try {
    result = await fetchImpl(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    if (result.status === status) return await result.json();
  } catch {
    throw new Error(`${stage} failed. Response and credentials withheld.`);
  }
  throw new Error(`${stage} refused (HTTP ${result.status}).`);
}

export async function verifyTrust({ env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  distribution.releaseContext(env);
  let tokenUrl;
  try {
    tokenUrl = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
    if (tokenUrl.protocol !== 'https:' || !tokenUrl.hostname.endsWith('.actions.githubusercontent.com')
      || tokenUrl.username || tokenUrl.password || tokenUrl.port || tokenUrl.hash || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) throw new Error();
    tokenUrl.searchParams.set('audience', 'npm:registry.npmjs.org');
  } catch {
    throw new Error('A GitHub-hosted runner with id-token write permission is required.');
  }

  const failures = [];
  for (const name of distribution.packageNames) {
    const identity = await request(fetchImpl, tokenUrl, 'GET', env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, 200, 'GitHub identity');
    if (typeof identity?.value !== 'string' || !identity.value.trim()) throw new Error('Missing GitHub identity token.');
    const url = `${distribution.registry}/-/npm/v1/oidc/token/exchange/package/${encodeURIComponent(name)}`;
    try {
      const result = await request(fetchImpl, url, 'POST', identity.value, 201, name);
      if (typeof result?.token !== 'string' || !result.token.trim()) throw new Error(`Missing npm exchange token for ${name}.`);
      log(`Verified npm trusted publisher authentication for ${name}.`);
    } catch (error) {
      failures.push(error.message);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifyTrust().catch(error => { console.error(error.message); process.exitCode = 1; });
}
