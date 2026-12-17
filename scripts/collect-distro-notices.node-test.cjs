/* global require, __dirname */
/* eslint-disable @typescript-eslint/no-require-imports */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { packageDirectory, packageLicense, readmeLicense } = require('./collect-distro-notices.cjs');
const root = path.resolve(__dirname, '..');

test('keeps the license section without copying README examples or unrelated sections', () => {
  assert.equal(readmeLicense('# Example\nprivate example\n\n## License\n\nTerms\n### More terms\nRetain this.\n\n## Bugs\nDo not copy this.'), 'Terms\n### More terms\nRetain this.');
  assert.equal(readmeLicense('# Usage\nSome usage.'), undefined);
});

test('module-only nested manifests resolve to the containing package license', () => {
  assert.equal(packageDirectory('node_modules/yargs/helpers/index.js'), path.join(root, 'node_modules/yargs'));
});

test('retains exact published README license terms when a standalone license is absent', () => {
  for (const relative of ['assert-plus', 'jszip/node_modules/isarray', 'stream-length']) {
    const directory = path.join(root, 'node_modules', relative);
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    const terms = packageLicense(directory, manifest);
    const publishedTerms = readmeLicense(fs.readFileSync(path.join(directory, 'README.md'), 'utf8'));
    assert.ok(terms.includes(publishedTerms));
    assert.doesNotMatch(terms, /## Bugs|## Donate|## Contributing|## Usage/);
    if (manifest.name === 'stream-length') {
      assert.match(terms, /Version 2, December 2004/);
      assert.match(terms, /Copyright \(C\) 2004 Sam Hocevar/);
    } else {
      assert.match(terms, /Permission is hereby granted/);
    }
  }
});
