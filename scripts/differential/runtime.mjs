import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { readdirSync, writeFileSync } from 'node:fs';

const load = createRequire(process.argv[2]);
load('./test-utils/canvas-fallback.js').installCanvasFallback();
const engine = load(join(dirname(load.resolve('brs-engine/package.json')), 'bin/brs.node.js'));
const messages = [];
engine.registerCallback(value => {
  if (typeof value === 'string' && /^(warning|error|end|print),/.test(value)) messages.push(value);
});
const entry = join(process.cwd(), 'entry.brs');
writeFileSync(entry, [
  'function main()',
  '  hs_createTypeMap()',
  '  hs_core_init()',
  `  print "RESULT:"; FormatJson([__hs_m_main_1().${process.argv[3]}])`,
  'end function',
  '',
].join('\n'));
const scripts = readdirSync('output', { recursive: true }).filter(name => name.endsWith('.brs')).sort();
const paths = scripts.map(name => join(process.cwd(), 'output', name));
await engine.executeFile(engine.createPayloadFromFiles([entry, ...paths], {}));
writeFileSync(3, JSON.stringify(messages));
