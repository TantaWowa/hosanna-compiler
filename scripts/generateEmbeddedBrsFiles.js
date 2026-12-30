/* eslint-disable no-undef */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const path = require('node:path');

const output = path.join(__dirname, '../dist', process.argv.includes('--distro') ? 'distro' : '');
const sources = ['hs_bridge_core.brs', 'hs_bridge_data.brs', 'hs_bridge_reflection.brs'];
const entries = sources.map(name => [name, fs.readFileSync(path.join(__dirname, '../src', name), 'utf8')]);
fs.writeFileSync(path.join(output, 'embedded-brs-files-map.js'), `const files = new Map(${JSON.stringify(entries, undefined, 2)});
exports.getEmbeddedBrsFiles = () => new Map(files);
exports.getEmbeddedBrsFile = filePath => files.get(filePath) || '';
`);
