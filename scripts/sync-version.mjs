/* eslint-disable no-undef */
/**
 * Version Sync Script
 * Synchronizes package.json version with latest released version + -dev suffix
 */

import { readFileSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function getLatestReleasedVersion() {
  try {
    // Get the latest tag, excluding any -dev or pre-release tags
    const tags = execSync('git tag --sort=-version:refname', { encoding: 'utf8' })
      .split('\n')
      .filter(tag => tag.trim() && !tag.includes('-dev') && !tag.includes('-rc'))
      .map(tag => tag.replace('v', '').trim());

    if (tags.length === 0) {
      console.log('No release tags found, using 0.0.0 as base');
      return '0.0.0';
    }

    return tags[0];
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
  } catch (error) {
    console.log('No git tags found, using 0.0.0 as base');
    return '0.0.0';
  }
}

function calculateNextDevVersion(releasedVersion) {
  const [major, minor, patch] = releasedVersion.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}-dev`;
}

function main() {
  const isDryRun = process.argv.includes('--dry-run');

  // Get current version
  const packagePath = resolve(__dirname, '../package.json');
  const packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
  const currentVersion = packageJson.version;

  // Get latest released version
  const releasedVersion = getLatestReleasedVersion();
  const nextDevVersion = calculateNextDevVersion(releasedVersion);

  console.log(`📦 Latest released version: v${releasedVersion}`);
  console.log(`📦 Current version: ${currentVersion}`);
  console.log(`🎯 Target dev version: ${nextDevVersion}`);

  if (currentVersion === nextDevVersion) {
    console.log('✅ Version already in sync');
    return;
  }

  if (isDryRun) {
    console.log('🔍 DRY RUN: Would update to', nextDevVersion);
    return;
  }

  // Update package.json
  packageJson.version = nextDevVersion;
  writeFileSync(packagePath, JSON.stringify(packageJson, null, 2));

  console.log(`✅ Updated package.json to ${nextDevVersion}`);

  // Show next steps
  console.log('\n📋 Next steps:');
  console.log('git add package.json package-lock.json');
  console.log(`git commit -m "chore: sync version to ${nextDevVersion} for next development cycle"`);
  console.log('git push origin HEAD --force-with-lease');
  console.log('# Optional: Create PR instead of force push');
}

main();
