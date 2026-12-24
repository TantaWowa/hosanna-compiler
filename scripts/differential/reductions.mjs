import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { SourceMapConsumer } from 'source-map';
import { build, project } from './build.mjs';

assert(process.argv.length === 3, 'Usage: node scripts/differential/reductions.mjs CANDIDATE');
const cli = resolve(process.argv[2], 'dist/cli.js');

async function compile(t, text, member) {
  const cwd = mkdtempSync(join(tmpdir(), 'hsc-reduction-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const files = typeof text === 'string' ? { 'main.ts': text } : text;
  const fixture = { files, config: {}, member, expected: member ? 1 : undefined };
  for (const [name, content] of Object.entries(project(fixture))) writeFileSync(join(cwd, name), content);
  const result = await build(cwd, cli, fixture);
  assert.deepEqual(result.received, result.displayed);
  assert.deepEqual(result.dropped, { stdout: 0, stderr: 0 });
  const read = name => readFileSync(join(cwd, 'output', name), 'utf8');
  return { result, read };
}

function error(code, message, column, { line = 1, file = 'main.ts', width = 1 } = {}) {
  const range = { start: { line, character: column }, end: { line, character: column + width } };
  const record = { file, code, message, range, severity: 1 };
  if (code.startsWith('TS')) record.source = 'typescript';
  return record;
}

function rejection(name, input, ...errors) {
  test(name, async t => {
    const { result } = await compile(t, input);
    assert.equal(result.exit, 1);
    assert.deepEqual(result.files, {});
    assert.deepEqual(result.diagnostics, errors);
    const headers = errors.map(({ file, range: { start, end }, code, message }) =>
      `${file} lines ${start.line}-${end.line}, cols ${start.character}-${end.character} - error ${code}: ${message}`);
    const printed = result.received.join('').split('\n').filter(line => line.includes(' - error '));
    assert.deepEqual(printed, [...headers, ...headers]);
  });
}

const expression = (column, line) => error('TS1109', 'Expression expected.', column, { line });
const missing = (token, column) => error('TS1005', `'${token}' expected.`, column);
const badType = file => error('TS2322', "Type 'string' is not assignable to type 'number'.", 7, { file });
const binding = column => error('TS1181', 'Array element destructuring pattern expected.', column);

rejection('initializer', 'const x = ;', expression(11));
rejection('end of input', 'const x =', expression(10));
rejection('literal', 'const s = "hi', error('TS1002', 'Unterminated string literal.', 14));
rejection('object', 'const r = {a:1 b:2};', missing(',', 16));
rejection('member', 'const a = {}; a.;', error('TS1003', 'Identifier expected.', 17));
rejection('argument', 'Math.floor(,1);', error('TS1135', 'Argument expression expected.', 12));
rejection('arrow', 'const f = () => ;', expression(17));
rejection('condition', 'if (1 > ) {}', expression(9));
rejection('type', 'let x: = 1;', error('TS1110', 'Type expected.', 8));
rejection('ternary', 'const x = 1 ? 2 : ;', expression(19));
rejection('tuple', 'const [a, = [1];', binding(11), binding(14), missing(';', 15));
rejection('index', 'const n = [1][0;', missing(']', 16));
rejection('group', 'const n = (1 + 2;', missing(')', 17));
rejection('formula', 'const n = 1 + ;', expression(15));
rejection('Unicode and CRLF', '// 📺\r\nconst x = ;', expression(11, 2));
rejection('unresolved identifier before invalid access', 'const r = x.;',
  error('TS2304', "Cannot find name 'x'.", 11), error('TS1003', 'Identifier expected.', 13));
rejection('earlier type error', 'const a: number = "x"; const x = ;', badType('main.ts'), expression(34));
rejection('type error in next file', { 'main.ts': 'const x = ;', 'other.ts': 'const y: number = "x";' },
  expression(11), badType('other.ts'));
rejection('BOM followed by unsupported type', '\uFEFFexport let when: Date;',
  error('HS-1083', "DateTypeNotSupported: Type 'Date' is not supported in BrightScript. Please use 'HsDate' instead.", 18, { width: 4 }));

for (const [member, source, fragment] of [
  ['f()', 'export function f(){return 1;}', 'return 1'],
  ['x', 'export const x = 1;', 'm["x"] = 1'],
]) {
  test(`BOM before ${member} preserves code, XML, source positions and runtime`, async t => {
    const plain = await compile(t, source, member);
    const bom = await compile(t, '\uFEFF' + source, member);
    for (const [input, { result, read }] of [[source, plain], ['\uFEFF' + source, bom]]) {
      assert.equal(result.exit, 0);
      assert.deepEqual(result.diagnostics, []);
      assert.deepEqual(result.displayed, []);
      assert.match(read('components/probe.xml'), /pkg:\/source\/source-0\.brs/);
      const generated = read('source/source-0.brs').split('\n');
      const index = generated.findIndex(line => line.includes(fragment));
      assert(index >= 0);
      const map = JSON.parse(read('source/source-0.brs.map'));
      assert.deepEqual(map.sources, ['main.ts']);
      assert.deepEqual(map.sourcesContent, [input]);
      await SourceMapConsumer.with(map, null, consumer => {
        const original = consumer.originalPositionFor({ line: index + 1, column: generated[index].lastIndexOf('1') });
        assert.equal(original.line, 1);
        assert.equal(original.column, input.lastIndexOf('1'));
      });
      assert.deepEqual(result.runtime.filter(line => line.startsWith('error,')), []);
      assert.deepEqual(result.runtime.filter(line => line.startsWith('print,RESULT:')), ['print,RESULT:[1]\r\n']);
      assert.equal(result.runtime.at(-1), 'end,EXIT_USER_NAV');
    }
    assert.deepEqual(bom.result.runtime, plain.result.runtime);
    assert.deepEqual(Object.keys(bom.result.files), Object.keys(plain.result.files));
    for (const [name, hash] of Object.entries(plain.result.files)) {
      if (!name.endsWith('.map')) assert.equal(bom.result.files[name], hash);
    }
  });
}
