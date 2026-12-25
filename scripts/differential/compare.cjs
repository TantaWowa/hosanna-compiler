/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { lstatSync, readdirSync, readFileSync } = require('node:fs');
const { join, relative, sep } = require('node:path');
const { isDeepStrictEqual } = require('node:util');

const digest = value => createHash('sha256').update(value).digest('hex');

function capture({ output, exit, diagnostics, displayed, runtime, stderr, received }) {
  assert(Number.isInteger(exit) && exit >= 0, 'Missing process exit status');
  assert(Array.isArray(diagnostics) && Array.isArray(displayed), 'Missing diagnostic trace');
  const entries = [];
  const metadata = {};
  const root = lstatSync(output, { throwIfNoEntry: false });
  if (root) {
    assert(root.isDirectory(), 'Expected an output directory');
    for (const item of readdirSync(output, { recursive: true, withFileTypes: true })) {
      if (item.isDirectory()) continue;
      assert(item.isFile(), 'Cannot compare symlinks or special files');
      const file = join(item.parentPath, item.name);
      const name = relative(output, file).split(sep).join('/');
      const hash = digest(readFileSync(file));
      if (name === 'components/.hosanna-build-cache' || name === '.hosanna-build-cache') metadata[name] = hash;
      else entries.push([name, hash]);
    }
  }
  if (exit === 0) assert(entries.length, 'Successful build produced no files');
  return { exit, diagnostics, displayed, files: Object.fromEntries(entries.sort()), metadata, runtime, stderr, received };
}

function compare(reference, candidate) {
  const differences = [];
  for (const key of ['exit', 'diagnostics', 'displayed', 'received', 'stderr', 'runtime']) {
    if (!isDeepStrictEqual(reference[key], candidate[key])) differences.push(key);
  }
  const names = new Set([...Object.keys(reference.files), ...Object.keys(candidate.files)]);
  for (const name of names) {
    if (!Object.hasOwn(reference.files, name)) differences.push('extra: ' + name);
    else if (!Object.hasOwn(candidate.files, name)) differences.push('missing: ' + name);
    else if (reference.files[name] !== candidate.files[name]) differences.push('changed: ' + name);
  }
  return differences;
}

module.exports = { capture, compare, digest };
