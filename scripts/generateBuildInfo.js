/* eslint-disable no-undef */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');

const output = path.join(__dirname, '../dist', process.argv.includes('--distro') ? 'distro' : '');
fs.chmodSync(path.join(output, 'cli.js'), 0o755);

const buildInfo = {
  buildDate: new Date().toISOString()
};

const outputInfoPath = path.join(output, 'build-info.json');
fs.writeFileSync(outputInfoPath, JSON.stringify(buildInfo, null, 2));
console.log(`✅ Build info written to ${outputInfoPath}`);

// The package version and build date invalidate caches after installs or local rebuilds.
const buildFlagsPath = path.join(output, 'build-flags.js');
const flagContent = [
  `exports.BUILD_DATE = ${JSON.stringify(buildInfo.buildDate)};`,
  "exports.VERSION = require('../package.json').version;",
  ''
].join('\n');
fs.writeFileSync(buildFlagsPath, flagContent);
console.log(`✅ Build metadata written to ${buildFlagsPath}`);
