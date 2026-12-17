/* global require, module, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function packageDirectory(input) {
  let directory = path.dirname(path.resolve(root, input));
  while (directory.startsWith(`${root}${path.sep}`)) {
    const filename = path.join(directory, 'package.json');
    if (fs.existsSync(filename)) {
      const manifest = JSON.parse(fs.readFileSync(filename, 'utf8'));
      // Some packages use nested manifests only to select ESM/CommonJS. Their
      // license belongs to the containing named package, not that module folder.
      if (manifest.name && manifest.version) return directory;
    }
    directory = path.dirname(directory);
  }
  throw new Error(`Cannot identify the bundled dependency owning ${input}`);
}

function readmeLicense(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => /^#{1,6}\s+licen[cs]e\s*#*\s*$/i.test(line));
  if (start === -1) return undefined;
  const level = lines[start].match(/^#+/)[0].length;
  let end = start + 1;
  for (; end < lines.length; end++) {
    const heading = lines[end].match(/^(#{1,6})\s/);
    if (heading && heading[1].length <= level) break;
  }
  const section = lines.slice(start + 1, end).join('\n').trim();
  return section || undefined;
}

function packageLicense(directory, manifest) {
  const files = fs.readdirSync(directory).filter(name => /^(licen[cs]e|copying|notice|third.*notic)/i.test(name) && fs.statSync(path.join(directory, name)).isFile());
  if (files.length) return files.sort().map(file => fs.readFileSync(path.join(directory, file), 'utf8')).join('\n');
  for (const filename of fs.readdirSync(directory).filter(name => /^readme(?:\.[^.]+)?$/i.test(name)).sort()) {
    const section = readmeLicense(fs.readFileSync(path.join(directory, filename), 'utf8'));
    if (section) {
      if (manifest.name === 'stream-length' && manifest.version === '1.0.2') {
        // This version's README explicitly links this license instead of
        // embedding its text. Preserve the declaration and its verbatim terms.
        return `${section}\n\nLicense text from https://www.wtfpl.net/txt/copying/:\n${fs.readFileSync(path.join(root, 'distribution/npm/stream-length-WTFPL.txt'), 'utf8')}`;
      }
      if (!/Permission is hereby granted|Redistribution and use|TERMS AND CONDITIONS/i.test(section)) {
        throw new Error(`README contains no full license text for ${manifest.name}@${manifest.version}`);
      }
      return section;
    }
  }
  throw new Error(`Missing third-party license text for ${manifest.name}@${manifest.version}`);
}

function collectNotices(metafile, outputDir) {
  const directories = new Set([path.join(root, 'node_modules/pkg')]);
  const copyrights = new Map();
  for (const input of Object.keys(metafile.inputs)) {
    if (!input.includes('node_modules/')) continue;
    const directory = packageDirectory(input);
    directories.add(directory);
    // Keep file-specific copyright notices that a package's main license may
    // not repeat. Only comment lines are copied, never executable source.
    const lines = fs.readFileSync(path.resolve(root, input), 'utf8').split(/\r?\n/)
      .filter(line => /^\s*(?:\/\/|\/\*+|\*)\s*Copyright\b/i.test(line))
      .map(line => line.replace(/^\s*(?:\/\/|\/\*+|\*)\s*/, '').replace(/\s*\*\/$/, '').trim());
    const notices = copyrights.get(directory) || new Set();
    for (const line of lines) notices.add(line);
    copyrights.set(directory, notices);
  }
  // Source adaptations are not node_modules inputs in the esbuild metafile.
  const vscodeLicense = fs.readFileSync(path.join(root, 'distribution/npm/vscode-LICENSE'), 'utf8');
  const sections = [`Visual Studio Code (range helper adapted in src/utils.ts)\n${vscodeLicense}`];
  for (const directory of [...directories].sort()) {
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    if (manifest.name === '@tantawowa/hosanna-supported-apis' && manifest.license === 'ISC') {
      sections.push(`${manifest.name}@${manifest.version}\n${fs.readFileSync(path.join(root, 'distribution/npm/hosanna-supported-apis-LICENSE'), 'utf8')}`);
      continue;
    }
    const notices = [...(copyrights.get(directory) || [])].sort();
    sections.push(`${manifest.name}@${manifest.version}\n${notices.join('\n')}\n${packageLicense(directory, manifest)}`);
  }
  // esbuild separates legal comment blocks from implementation code. Preserve
  // these additional file-level terms, including nested third-party notices.
  const legalComments = path.join(outputDir, 'cli.js.LEGAL.txt');
  if (fs.existsSync(legalComments)) sections.push(fs.readFileSync(legalComments, 'utf8'));
  // pkg's node18 target is pinned by pkg-fetch to this runtime. Keep its bundled
  // third-party licenses with the binary, independently of the build host's Node.
  const patches = require('pkg-fetch/patches/patches.json');
  if (!patches['v18.5.0']) throw new Error('Update NODE-LICENSE when changing the bundled Node runtime.');
  sections.push(`Node.js v18.5.0\n${fs.readFileSync(path.join(root, 'distribution/npm/NODE-LICENSE'), 'utf8')}`);
  fs.writeFileSync(path.join(outputDir, 'THIRD_PARTY_NOTICES.txt'), sections.join('\n\n========================================\n\n') + '\n');
}

module.exports = { collectNotices, packageDirectory, packageLicense, readmeLicense };
