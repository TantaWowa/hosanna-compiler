import { SourceMapConsumer } from 'source-map';
import { expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

const sequence = Array.from({ length: 64 }, (_, index) => index + 1);

function longestLine(text: string) {
  return Math.max(...text.split('\n').map(line => line.length));
}

it('sanity: wraps spread arrays and objects without reordering calls or splitting quoted delimiters', async () => {
  const properties = sequence.map(i => `field${i}: read(log, ${i})`);
  const elements = sequence.map(i => `read(log, ${i + 64})`);
  const source = `// hs:no-module
function read(log: number[], value: number) {
  log.push(value);
  return value;
}
function _main() {
  const log: number[] = [];
  const base = { field1: 0, field64: -1 };
  const seed = [0];
  const result = {
    data: { ...base, ${properties.join(',\n    ')}, ...{ marker: "a, ' ], b" } },
    rows: [[...seed, ${elements.join(', ')}]]
  };
  ht_return([
    ht_testResult(log, ${JSON.stringify([...sequence, ...sequence.map(i => i + 64)])}, "order"),
    ht_testResult([result.data.field1, result.data.field64, base.field1], [1, 64, 0], "spread"),
    ht_testResult(result.data.marker, "a, ' ], b", "punctuation"),
    ht_testResult(result.rows[0], ${JSON.stringify([0, ...sequence.map(i => i + 64)])}, "array")
  ]);
}`;
  const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', source)]);
  const code = result.files.find(file => file.path === 'source/main.brs').contents;
  expect(code).toContain('hs_ordered_spread_object([');
  expect(code).toContain('hs_append_array(');
  expect(longestLine(code)).toBeLessThanOrEqual(1000);
});

it('sanity: keeps compact records short and routes wide static pairs through a case-sensitive array', async () => {
  const key = 'x'.repeat(240);
  const source = `// hs:no-module
function note(log: number[], value: number) {
  log.push(value);
  return value;
}
function _main() {
  const log: number[] = [];
  const small: Record<string, number> = { a: 1, A: 2 };
  const list: Record<string, number>[] = [
    ...[small], ${Array.from({ length: 28 }, (_, i) => `{ child: ${i}, Child: ${i + 1} }`).join(', ')}
  ];
  const wide: Record<string, number | undefined> = {
    "${key}a": note(log, 1), "${key}A": note(log, 2), "${key}b": note(log, 3),
    "${key}c": note(log, 4), missing: undefined, last: note(log, 5)
  };
  ht_return([
    ht_testResult([list[28].child, list[28].Child], [27, 28], "nested"),
    ht_testResult(log, [1, 2, 3, 4, 5], "order"),
    ht_testResult([wide["${key}a"], wide["${key}A"], wide.last], [1, 2, 5], "case"),
    ht_testResult(Object.keys(wide).length === 6 && wide.missing === undefined, true, "invalid slot")
  ]);
}`;
  const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', source)]);
  const code = result.files.find(file => file.path === 'source/main.brs').contents;
  expect(code).toContain('small = hs_create_small_record("a", 1, "A", 2)');
  expect(code.match(/hs_create_small_record\(/g)).toHaveLength(29);
  expect(code).toContain('wide = hs_create_static_record([');
  expect(longestLine(code)).toBeLessThanOrEqual(1000);
});

function positionOf(code: string, token: string) {
  const lines = code.split(/\r?\n/);
  const row = lines.findIndex(line => line.includes(token));
  expect(row, token).toBeGreaterThanOrEqual(0);
  return { line: row + 1, column: lines[row].indexOf(token) };
}

it('sanity: maps both sides of each wrap and subsequent statements in individual and bundled output', async () => {
  const fields = sequence.map(i => `"field🍏${i}": ${70000 + i}`);
  const pairs = sequence.slice(0, 6).map(i => `"${'x'.repeat(170)}${i}": ${72000 + i}`);
  const first = new HsTestFile('source/first.ts', [
    'export function makeRecord() {',
    '  const before = 71001;',
    `  const values: Record<string, number> = { ${fields.join(',\r\n    ')} };`,
    `  const medium: Record<string, number> = { ${pairs.join(', ')} };`,
    '  return before + values.field + medium.field + 71002;',
    '}'
  ].join('\r\n'));
  const later = new HsTestFile('source/later.ts', 'export function later() { return 71003; }');
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles([first, later], false, {
      sourceGenerationOptions: { sourceMode: 'bundle' },
      transpileOptions: { generateIndividualSourceWhenBundling: true, indent: false }
    });
    expect(builder.program.getDiagnostics()).toHaveLength(0);
    const bundle = first.hsFile.parentFile;
    expect(bundle).toBe(later.hsFile.parentFile);
    for (const file of [first.hsFile, bundle]) {
      const code = file.transpiledCode;
      expect(longestLine(code)).toBeLessThanOrEqual(1000);
      expect(positionOf(code, '70064').line).toBeGreaterThan(positionOf(code, '70001').line);
      expect(positionOf(code, '72006').line).toBeGreaterThan(positionOf(code, '72001').line);
      await SourceMapConsumer.with(file.sourceMap.toJSON(), null, map => {
        const check = (source: HsTestFile, token: string) => {
          expect(map.originalPositionFor(positionOf(code, token))).toMatchObject({
            source: source.path, ...positionOf(source.contents, token)
          });
        };
        for (const n of [71001, ...sequence.map(i => 70000 + i), ...pairs.map((_, i) => 72001 + i), 71002]) check(first, String(n));
        if (file === bundle) {
          expect(positionOf(code, '71003').line).toBeGreaterThan(positionOf(code, '71002').line);
          check(later, '71003');
        }
      });
    }
  } finally {
    builder.program?.cleanup();
  }
});

it('sanity: measures the complete physical line and preserves strings and short lines in a wrapped file', async () => {
  const prefix = 'exact = hs_append_array(hs_copy_array(seed), ["';
  const suffix = '", "tail"])';
  const text = 'x'.repeat(1000 - prefix.length - suffix.length);
  const untouched = "a, ' ] " + 'y'.repeat(1001);
  const file = new HsTestFile('source/boundary.ts', `export function values(seed: string[]) {
    const exact = [...seed, "${text}", "tail"];
    const wider = [...seed, "${text}z", "tail"];
    const other = "${untouched}";
    return exact.length + wider.length + other.length;
  }`);
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles([file], false, { transpileOptions: { indent: false } });
    expect(builder.program.getDiagnostics()).toHaveLength(0);
    const lines = file.hsFile.transpiledCode.split('\n');
    expect(lines).toContain(prefix + text + suffix);
    expect(lines).toContain(prefix.replace('exact', 'wider') + text + 'z",');
    expect(lines).toContain('"tail"])');
    expect(lines).toContain(`other = "${untouched}"`);
  } finally {
    builder.program?.cleanup();
  }
});
