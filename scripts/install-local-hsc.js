#!/usr/bin/env node
/* eslint-disable no-undef */
/* eslint-disable @typescript-eslint/no-require-imports */
/** Link this compiler into a sibling project without changing its manifest. */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const transpilerRoot = path.resolve(__dirname, '..');
const targetRoot = path.resolve(transpilerRoot, process.argv[2] || '../hosanna-ui');
if (!fs.existsSync(path.join(targetRoot, 'package.json'))) {
  console.error(`No package.json found in target project: ${targetRoot}`);
  process.exit(1);
}

// Invoke npm through Node so linking also works with npm's Windows command shim.
const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error('Run this helper through npm run install-local-hsc -- ../project.');
  process.exit(1);
}
const result = spawnSync(process.execPath, [npmCli, 'link', transpilerRoot, '--no-save'], {
  cwd: targetRoot,
  stdio: 'inherit'
});
if (result.error) {
  console.error(result.error.message);
}
process.exit(result.status ?? 1);
