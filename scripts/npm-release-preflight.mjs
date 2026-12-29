import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function validateReleaseRequest({ version, manifestVersion, publish, checkTrust = false, ref, sha, approvedSha }) {
  const releaseVersion = version || manifestVersion.replace(/-.*$/, '');
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(releaseVersion)) {
    throw new Error('Release version must be an exact stable version, for example 1.54.1.');
  }
  if (!/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error('The workflow source must be a full Git commit SHA.');
  }
  if (publish && checkTrust) throw new Error('Cannot publish during a trust check.');
  if (publish || checkTrust) {
    if (publish && !version) throw new Error('Publication requires an explicit release version.');
    if (ref !== 'refs/heads/main') throw new Error('Publication and trust checks are only allowed from main.');
    if (approvedSha !== sha) throw new Error('source_sha must exactly match the workflow source commit.');
  } else if (approvedSha && approvedSha !== sha) {
    throw new Error('source_sha does not match the preview source commit.');
  }
  return { version: releaseVersion, sourceSha: sha };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  try {
    const result = validateReleaseRequest({
      version: process.env.RELEASE_VERSION || '',
      manifestVersion: manifest.version,
      checkTrust: process.env.RELEASE_CHECK_TRUST === 'true',
      publish: process.env.RELEASE_PUBLISH === 'true',
      ref: process.env.GITHUB_REF,
      sha: process.env.GITHUB_SHA,
      approvedSha: process.env.RELEASE_SOURCE_SHA || '',
    });
    process.stdout.write(`version=${result.version}\nsource_sha=${result.sourceSha}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
