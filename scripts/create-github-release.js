#!/usr/bin/env node
/* eslint-disable no-undef */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const version = process.argv[2];
if (!version) {
  console.error('Usage: create-github-release.js <version>');
  process.exit(1);
}

const repo = process.env.HOSANNA_GITHUB_REPO || process.env.GITHUB_REPOSITORY || 'TantaWowa/hosanna-compiler';
const tag = `v${version}`;
const title = `Hosanna Transpiler ${tag}`;
const rootDir = path.resolve(__dirname, '..');
const changelogPath = path.join(rootDir, 'CHANGELOG.md');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });

  if (result.status !== 0) {
    const detail = options.capture ? `\n${result.stdout || ''}${result.stderr || ''}` : '';
    throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}${detail}`);
  }

  return result.stdout || '';
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getReleaseNotes() {
  if (!fs.existsSync(changelogPath)) {
    return `Release ${tag}`;
  }

  const changelog = fs.readFileSync(changelogPath, 'utf8');
  const heading = new RegExp(`^#{1,2} .*${escapeRegExp(version)}.*$`, 'm');
  const match = changelog.match(heading);
  if (!match || match.index === undefined) {
    return `Release ${tag}`;
  }

  const bodyStart = match.index;
  const nextHeading = changelog.slice(bodyStart + match[0].length).match(/^#{1,2} \[?\d+\.\d+\.\d+/m);
  const bodyEnd = nextHeading?.index === undefined
    ? changelog.length
    : bodyStart + match[0].length + nextHeading.index;

  return changelog.slice(bodyStart, bodyEnd).trim();
}

function releaseExists() {
  const result = spawnSync('gh', ['release', 'view', tag, '--repo', repo], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: 'ignore',
  });
  return result.status === 0;
}

const notesFile = path.join(os.tmpdir(), `hosanna-github-release-${tag}-${process.pid}.md`);
fs.writeFileSync(notesFile, getReleaseNotes());

try {
  if (releaseExists()) {
    console.log(`==> GitHub release ${tag} already exists on ${repo}; updating notes`);
    run('gh', ['release', 'edit', tag, '--repo', repo, '--title', title, '--notes-file', notesFile]);
  } else {
    console.log(`==> Creating GitHub release ${tag} on ${repo}`);
    run('gh', ['release', 'create', tag, '--repo', repo, '--title', title, '--notes-file', notesFile]);
  }
} finally {
  fs.rmSync(notesFile, { force: true });
}
