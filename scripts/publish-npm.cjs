#!/usr/bin/env node
/* global require, module, process, console, fetch, setTimeout, AbortSignal */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { argumentsFor, npm, registry, releaseContext, validateArtifacts } = require('./npm-distribution.cjs');

async function verifyPublication(entry, {
  fetchRegistry = fetch,
  now = () => performance.now(),
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
} = {}) {
  const deadline = now() + 10 * 60 * 1000;
  let lastFailure = 'Package was not available.';
  let remaining;
  while ((remaining = deadline - now()) > 0) {
    // npm may accept an upload several minutes before the version is readable.
    // Bound each request, including its body, by the overall visibility deadline.
    const result = await fetchRegistry(`${registry}/${encodeURIComponent(entry.name)}/${entry.version}`, {
      signal: AbortSignal.timeout(Math.max(1, Math.ceil(Math.min(15000, remaining)))),
    }).then(async response => {
      const metadata = response.ok ? await response.json() : undefined;
      if (!response.ok) await response.body?.cancel();
      return { ok: response.ok, status: response.status, metadata };
    }).catch(error => ({ error: error.message }));

    if (result.ok) {
      if (result.metadata?.dist?.integrity !== entry.integrity) {
        throw new Error(`${entry.name}@${entry.version} is available with different bytes. Stop and inspect before retrying.`);
      }
      return;
    }
    if (result.error) lastFailure = result.error;
    else {
      lastFailure = `Registry returned HTTP ${result.status}.`;
      if (![404, 408, 429].includes(result.status) && !(result.status >= 500 && result.status < 600)) {
        throw new Error(`Cannot verify published ${entry.name}@${entry.version}: ${lastFailure} Stop and inspect before retrying.`);
      }
    }
    const wait = Math.min(5000, deadline - now());
    if (wait > 0) await sleep(wait);
  }
  throw new Error(`Published ${entry.name}@${entry.version} but could not verify registry integrity within 10 minutes. ${lastFailure} Stop and inspect before retrying.`);
}

async function main(argv = process.argv.slice(2), { fetchRegistry = fetch, publishNpm = npm, env = process.env } = {}) {
  const options = argumentsFor(argv, ['--version', '--directory']);
  if (!options.directory) throw new Error('--directory is required.');
  const directory = path.resolve(options.directory);
  const context = options.publish ? releaseContext(env) : { sourceSha: env.RELEASE_SOURCE_SHA, visibility: env.RELEASE_VISIBILITY };
  const manifest = validateArtifacts(directory, options.version, context);
  // Preflight the whole release before mutating the registry. Identical previously
  // published artifacts may be resumed; a different artifact can never replace one.
  const published = new Set();
  for (const entry of manifest.packages) {
    const response = await fetchRegistry(`${registry}/${encodeURIComponent(entry.name)}/${entry.version}`);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`Registry preflight failed for ${entry.name}: ${response.status}`);
    const metadata = await response.json();
    if (metadata.dist?.integrity !== entry.integrity) throw new Error(`${entry.name}@${entry.version} already exists with different bytes.`);
    published.add(entry.name);
  }
  for (const entry of manifest.packages) {
    if (published.has(entry.name)) {
      console.log(`Verified existing ${entry.name}@${entry.version}.`);
      continue;
    }
    if (!options.publish) {
      console.log(`Ready to publish ${entry.name}@${entry.version}.`);
      continue;
    }
    process.stdout.write(publishNpm(['publish', path.join(directory, entry.filename), '--access=public', '--ignore-scripts', '--tag=latest', `--registry=${registry}`], directory));
    await verifyPublication(entry, { fetchRegistry });
    console.log(`Verified publication of ${entry.name}@${entry.version}.`);
  }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { main, verifyPublication };
