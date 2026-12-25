import { SourceNode } from 'source-map';
import { expect, it } from 'vitest';
import { HsFile, HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { writeBundle, writeIndividual } from '../../emitter/BundleWriter.js';
import { HsSourceNode } from '../../emitter/HsSourceNode.js';
import { HsIndent, HsOutdent, type Chunks } from '../../emitter/EmitUtils.js';
import type { ReturnStatement, ObjectProperty } from '../../ir/index.js';
import { Op, renderToken } from '../../ir/instructions.js';
import { MappedSourceNode } from '../../lib/MappedSourceNode.js';
import { applyIndentation, emitStatement } from '../../lib/SourceIndentationUtil.js';

it('sanity: writes resolved tokens with the same UTF-16 positions as the reference map', () => {
  const tokens: [Op, string, string][] = [
    [Op.Text, '👋\n', '👋\n'],
    [Op.QuotedString, 'a"\r\n😀\\n', '"a""" + chr(13) + chr(10) + "😀" + chr(10) + ""'],
    [Op.QuotedString, '\ud800\t\udc00', '"\ud800\t\udc00"'],
    [Op.Receiver, '', 'm'],
    [Op.Invalid, '', 'invalid'],
    [Op.True, '', 'true'],
    [Op.False, '', 'false'],
    [Op.Assign, '', ' = '],
    [Op.Member, '', '.'],
    [Op.OptionalMember, '', '?.'],
    [Op.Key, 'name', '["name"]'],
    [Op.OptionalKey, 'name', '?["name"]'],
    [Op.Call, '', '('],
    [Op.OptionalCall, '', '?('],
    [Op.Infix, '<>', ' <> '],
    [Op.BinaryCall, '%', 'hs_remainder('],
    [Op.BinaryCall, '<<', 'hs_left_shift('],
    [Op.BinaryCall, '>>', 'hs_right_shift('],
    [Op.BinaryCall, '>>>', 'hs_unsigned_right_shift('],
    [Op.BinaryCall, '&', 'hs_bitwise_and('],
    [Op.BinaryCall, '|', 'hs_bitwise_or('],
    [Op.BinaryCall, '^', 'hs_bitwise_xor('],
    [Op.BinaryCall, '===', 'hs_equal('],
    [Op.BinaryCall, '!==', 'not hs_equal('],
    [Op.StrictComparison, '===', 'hs_strict_equal('],
    [Op.StrictComparison, '!==', 'not hs_strict_equal('],
    [Op.ReadField, '', '.getField("'],
    [Op.ReadField, '?', '?.getField?("'],
    [Op.WriteField, '', '.setField("'],
    [Op.WriteField, '?', '?.setField("'],
    [Op.WriteObservable, '', '.setObservableStateField("'],
    [Op.WriteObservable, '?', '?.setObservableStateField("'],
    [Op.WriteLayout, '', '.setLayoutField("'],
    [Op.WriteLayout, '?', '?.setLayoutField?("'],
    [Op.Argument, '', ', '],
    [Op.EndCall, '', ')'],
    [Op.Return, '', 'return '],
    [Op.Newline, '', '\n'],
    [Op.Long, 'id', 'id&'],
    [Op.ModuleReference, 'client1.read', '__hs_m_client1().read'],
  ];
  const items: Chunks[] = [];
  const expected = new SourceNode();
  for (const [i, [op, operand, result]] of tokens.entries()) {
    expect(renderToken(op, operand)).toBe(result);
    items.push(new HsSourceNode(i + 1, i, 'main.ts', undefined, op, operand));
    expected.add(new SourceNode(i + 1, i, 'main.ts', result));
  }
  const built = applyIndentation(items, 'main.ts').toStringWithSourceMap();
  const control = expected.toStringWithSourceMap();
  expect(built.code).toBe(control.code);
  expect(built.map.toJSON()).toEqual(control.map.toJSON());
});

it('sanity: preserves repeated indentation, omitted source names, and shared chunks at different depths', () => {
  for (const width of [0, 2, 4]) {
    const shared = ['\\INDENT\\', 'x'];
    const indented = new HsSourceNode(1, 2, 'main.ts', [shared]);
    indented.isIndentedNode = true;
    const synthetic = new HsSourceNode(4, 1, undefined, [shared]);
    const code = applyIndentation(
      [HsOutdent, HsIndent, indented, HsIndent, synthetic, indented, HsOutdent, indented],
      'main.ts',
      width
    );
    const pad = ' '.repeat(width);
    const expected = new SourceNode();
    expected.add(new SourceNode(1, 2, 'main.ts', pad + 'x'));
    expected.add(pad + 'x');
    expected.add(new SourceNode(1, 2, 'main.ts', pad + pad + 'x' + pad + 'x'));
    expect(code.toString()).toBe(expected.toString());
    expect(code.toStringWithSourceMap().map.toJSON()).toEqual(expected.toStringWithSourceMap().map.toJSON());
  }
});

it('sanity: shares an individual map until the caller requests the editable generator', async () => {
  const input = new HsTestFile('source/labels.ts', 'export function label() { return "📺"; }');
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles([input]);
    const file = input.hsFile;
    const original = file.sourceNode.toStringWithSourceMap({ file: file.resolvedSourcePath });
    const raw = file.rawSourceMap;
    expect(file.transpiledCode).toBe(original.code);
    expect(JSON.stringify(raw)).toEqual(JSON.stringify(original.map.toJSON()));
    expect(file.rawSourceMap).toBe(raw);
    const editable = file.sourceMap;
    expect(editable.toJSON()).toEqual(raw);
    editable.setSourceContent(raw.sources[0], input.contents);
    expect(file.rawSourceMap.sourcesContent).toContain(input.contents);
    expect(file.sourceMap).toBe(editable);
  } finally {
    builder.program?.cleanup();
  }
});

it('sanity: preserves map bytes for a multi-source bundle with unmapped gaps and CRLF boundaries', () => {
  const bundle = new HsFile('bundle.brs');
  for (const name of ['first.ts', 'second.ts']) {
    const file = new HsFile(name, 'export const x = "📺";');
    const mapped = new MappedSourceNode();
    mapped.appendText('📺\r\n\n🌊', { source: name, line: 6, column: 17 });
    mapped.appendText(' = ', { source: null, line: null, column: null });
    mapped.appendText('invalid\n', { source: 'first.ts', line: 2, column: 0 });
    file.sourceNode = mapped;
    bundle.addSubFile(file);
  }
  const expected = bundle.sourceNode.toStringWithSourceMap();
  expect(writeBundle(bundle)).toBe(true);
  expect(bundle.transpiledCode).toBe(expected.code);
  expect(JSON.stringify(bundle.bundleMap)).toBe(JSON.stringify(expected.map.toJSON()));
  expect(bundle.sourceMap.toJSON()).toEqual(expected.map.toJSON());
  const extra = new HsFile('named.ts', 'const x = 1;');
  extra.sourceNode = MappedSourceNode.from(new SourceNode(1, 6, 'named.ts', 'x', 'x'));
  bundle.addSubFile(extra);
  expect(writeBundle(bundle)).toBe(false);
});
it('sanity: preserves every pair of quoting and line-ending boundaries across a large module', () => {
  const units = ['\ud800', '\udfff', '🦎', '\0', '\r', '\n', '\r\n', '\\', 'n', '\\n', '"', 'x', '\u2028'];
  const items: Chunks[] = [];
  const expected = new SourceNode();
  for (const a of units) {
    for (const b of units) {
      const value = a + b;
      const line = items.length + 1;
      const token = new HsSourceNode(line, 4, 'text.ts', undefined, Op.QuotedString, value);
      items.push(token);
      expected.add(new SourceNode(line, 4, 'text.ts', renderToken(Op.QuotedString, value)));
    }
  }
  const large = new Array(14000).fill('x');
  expected.add(large.join(''));
  items.push(large);
  const output = applyIndentation(items, 'text.ts').toStringWithSourceMap();
  const reference = expected.toStringWithSourceMap();
  expect(output.code).toBe(reference.code);
  expect(output.map.toJSON()).toEqual(reference.map.toJSON());
});
it('sanity: keeps call punctuation, receiver, key and argument source locations distinct', () => {
  function call() {
    const receiver = new HsSourceNode(1, 8, 'a.ts', undefined, Op.Receiver);
    const record = new HsSourceNode(1, 6, 'a.ts', undefined);
    record.instruction = { op: Op.OptionalKey, receiver: [receiver], key: 'user' };
    const member = new HsSourceNode(1, 4, 'a.ts', undefined);
    const name = new HsSourceNode(1, 21, 'a.ts', ['show']);
    member.instruction = { op: Op.OptionalMember, receiver: [record], property: [name] };
    const invocation = new HsSourceNode(1, 0, 'a.ts', undefined);
    invocation.instruction = {
      op: Op.OptionalCall,
      callee: [member],
      args: [
        [new HsSourceNode(1, 27, 'a.ts', undefined, Op.QuotedString, '📺')],
        ['hs_truthy(', [new HsSourceNode(2, 7, 'b.ts', ['value'])], ')'],
      ],
    };
    return invocation;
  }
  const expected = new SourceNode(1, 0, 'a.ts', [
    new SourceNode(1, 8, 'a.ts', 'm'),
    new SourceNode(1, 6, 'a.ts', '?["user"]'),
    new SourceNode(1, 4, 'a.ts', '?.'),
    new SourceNode(1, 21, 'a.ts', 'show'),
    '?(',
    new SourceNode(1, 27, 'a.ts', '"📺"'),
    ', hs_truthy(',
    new SourceNode(2, 7, 'b.ts', 'value'),
    '))',
  ]).toStringWithSourceMap();
  expect(call().getText()).toBe(expected.code);
  const output = applyIndentation([call()], 'a.ts').toStringWithSourceMap();
  expect(output.code).toBe(expected.code);
  expect(output.map.toJSON()).toEqual(expected.map.toJSON());
});
it('sanity: maps an optional Roku field read to its receiver and property', () => {
  const field = new HsSourceNode(3, 2, 'main.ts', undefined);
  field.instruction = {
    op: Op.ReadField,
    receiver: [new HsSourceNode(3, 3, 'main.ts', ['item'])],
    optional: true,
    property: [new HsSourceNode(3, 9, 'main.ts', ['count'])],
  };
  const output = applyIndentation([field], 'main.ts').toStringWithSourceMap();
  const expected = new SourceNode(3, 2, 'main.ts', [
    new SourceNode(3, 3, 'main.ts', 'item'),
    '?.getField?("',
    new SourceNode(3, 9, 'main.ts', 'count'),
    '")',
  ]).toStringWithSourceMap();
  expect(field.getText()).toBe(expected.code);
  expect(output.code).toBe(expected.code);
  expect(output.map.toJSON()).toEqual(expected.map.toJSON());
});

it('sanity: maps indented statements and the returned value separately', () => {
  const loc = (line: number) => ({ start: { line, column: 3 }, end: { line, column: 20 }, filename: 'main.ts' });
  const field = emitStatement({ type: 'ObjectProperty', loc: loc(1) } as ObjectProperty, {
    op: Op.Property,
    key: 'title',
    value: [new HsSourceNode(1, 12, 'main.ts', ['"hi"'])],
  });
  const value = new HsSourceNode(2, 10, 'main.ts', ['v']);
  const result = emitStatement({ type: 'ReturnStatement', loc: loc(2) } as ReturnStatement, {
    op: Op.ReturnLine,
    value: [value],
  });
  const empty = emitStatement({ type: 'ReturnStatement', loc: loc(3) } as ReturnStatement, {
    op: Op.ReturnLine,
    value: undefined,
  });
  const output = applyIndentation(
    [HsIndent, field, '\n', result, HsOutdent, empty],
    'main.ts',
    3
  ).toStringWithSourceMap();
  const reference = new SourceNode(null, null, null, [
    new SourceNode(1, 3, 'main.ts', '   "title": '),
    new SourceNode(1, 12, 'main.ts', '"hi"'),
    '\n',
    new SourceNode(2, 3, 'main.ts', '   return '),
    new SourceNode(2, 10, 'main.ts', 'v'),
    new SourceNode(2, 3, 'main.ts', '\n'),
    new SourceNode(3, 3, 'main.ts', 'return invalid\n'),
  ]).toStringWithSourceMap();
  expect(output.code).toBe(reference.code);
  expect(output.map.toJSON()).toEqual(reference.map.toJSON());
});

it('sanity: preserves unmapped prefixes, embedded newlines, repeated positions and large deltas', () => {
  const expected = new SourceNode();
  expected.add('one\ntwo\n');
  for (let i = 0; i < 250; i++) {
    const path = i % 3 === 0 ? 'a.ts' : 'b.ts';
    expected.add(new SourceNode(i % 2 ? 1 : 98765, i % 3 ? 123456 : 0, path, i % 2 ? '📺\r\n\n🌊' : 'hi'));
    if (i % 5 === 0) expected.add(' '.repeat(i) + '\n');
  }
  const input = MappedSourceNode.from(expected);
  input.setSourceContent('a.ts', 'export const id = 1;');
  const reference = input.toStringWithSourceMap({ file: 'test.brs' });
  const result = writeIndividual(input, 'test.brs');
  expect(result.code).toBe(reference.code);
  expect(JSON.stringify(result.map)).toBe(JSON.stringify(reference.map.toJSON()));
});
