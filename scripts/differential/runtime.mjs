import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

import { entryPoint } from './probes.mjs';

const load = createRequire(process.argv[2]);
load('./test-utils/canvas-fallback.js').installCanvasFallback();
const engine = load(join(dirname(load.resolve('brs-engine/package.json')), 'bin/brs.node.js'));
const messages = [];
engine.registerCallback(value => {
  if (typeof value === 'string' && /^(warning|error|end|print),/.test(value)) messages.push(value);
});
const entry = join(process.cwd(), 'entry.brs');
const scripts = readdirSync('output', { recursive: true }).filter(name => name.endsWith('.brs')).sort();
const paths = scripts.map(name => join(process.cwd(), 'output', name));
const source = paths.map(path => readFileSync(path, 'utf8')).join('\n');
writeFileSync(entry, entryPoint(JSON.parse(process.argv[3]), source));
await engine.executeFile(engine.createPayloadFromFiles([entry, ...paths], {}));
writeFileSync(3, JSON.stringify(messages));
