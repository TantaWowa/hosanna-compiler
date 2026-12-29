import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('hs_toString', () => {
  it('matches JavaScript for an uninitialized string and explicit undefined', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          let extra: string | undefined;
          const missing = String(extra);
          ht_return([missing, String(undefined)]);
        }
      `)
    ], [String(undefined), String(undefined)]);
  });

  it.each([true, false])('preserves the origin of missing and null values with strictNullChecks=%s', async strictNullChecks => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function dynamic(value: unknown) { return String(value); }
        function nullable(value: number | null) { return String(value); }
        function choose(flag: boolean) { return String(flag ? null : undefined); }
        function optional(value?: string) { return String(value); }
        function _main() {
          const nil = null;
          const values: string[] = [];
          ht_return([
            String(null), String(nil), String(undefined), dynamic(undefined),
            nullable(null), nullable(0), choose(true), choose(false),
            optional(), optional(""), String(values[0]), String(false)
          ]);
        }
      `)
    ], ['null', 'null', 'undefined', 'undefined', 'null', '0', 'null', 'undefined',
      'undefined', '', 'undefined', 'false'], true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
  });

  it.each([false, true])('keeps known null in implicit conversions with strictNullChecks=%s', async strictNullChecks => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function formatNullable(value: number | null) {
        return [\`value=\${value}\`, 'value=' + value];
      }
      function _main() {
        ht_return([\`v=\${null}\`, formatNullable(null), formatNullable(1)]);
      }
    `)], ['v=null', ['value=null', 'value=null'], ['value=1', 'value=1']],
    true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
  });

  it.each([false, true])('allows early returns before conversion with strictNullChecks=%s', async strictNullChecks => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function parseOrientation(raw: string | null | undefined) {
        if (raw === null || raw === undefined || raw === '') return undefined;
        const result = String(raw).toLowerCase();
        return result;
      }
      function _main() {
        ht_return([parseOrientation('LANDSCAPE'), parseOrientation(null) === undefined,
          parseOrientation(undefined) === undefined, parseOrientation('') === undefined]);
      }
    `)], ['landscape', true, true, true], true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
  });

  it('evaluates only the selected arm and preserves void side effects once', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function mark(state: { count: number }) { state.count += 1; return 7; }
      function choose(test: boolean, state: { count: number }) {
        return String(test ? null : mark(state));
      }
      function _main() {
        const state = { count: 0 };
        const a = choose(true, state);
        const b = choose(false, state);
        const c = String(void mark(state));
        ht_return([a, b, c, String(void 0), String(), state.count]);
      }
    `)], ['null', '7', 'undefined', 'undefined', '', 2]);
  });

  it.each([false, true])('reports ambiguous stored values in order with strictNullChecks=%s', async strictNullChecks => {
    const file = new HsTestFile('source/main.ts', `type Input = string | null | undefined;
export function text(value: Input, row: { key?: number | null }) {
  const a = String(value);
  const b = String(row.key);
  return [a, b];
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file], false, { tsCompilerOptions: { strictNullChecks } });
      const error = (line: number, end: number) => ({
        code: 'HS-1167', severity: 1,
        message: expect.stringContaining('String() cannot distinguish null from undefined'),
        range: { start: { line, character: 19 }, end: { line, character: end } },
      });
      const errors = builder.program.getDiagnostics().map(({ code, severity, message, range }) => ({ code, severity, message, range }));
      expect(errors).toEqual([error(3, 24), error(4, 26)]);
    } finally {
      builder.program?.cleanup();
    }
  });

  it('keeps helper names local and evaluates missing inputs through the host bridge', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function display(HS_JSSTRING: string, value?: string) {
        return [HS_JSSTRING, String(value), String()];
      }
      function _main() { ht_return(display('local')); }
    `)], ['local', 'undefined', '']);
  });

  it.each([false, true])('accepts a negative truthiness guard with strictNullChecks=%s', async strictNullChecks => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function display(value: string | null | undefined) {
        if (!value) return 'empty';
        const result = String(value);
        return result;
      }
      function _main() { ht_return([display(null), display(undefined), display('ok')]); }
    `)], ['empty', 'empty', 'ok'], true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
  });

  it('maps the conversion, input and next statement to their original columns', async () => {
    const file = new HsTestFile('source/main.ts', `export function label() {
  let extra: string | undefined;
  const missing = String(extra);
  return missing;
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const lines = file.hsFile.transpiledCode.split('\n');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        const check = (fragment: string, token: string, line: number, column: number) => {
          const index = lines.findIndex(text => text.includes(fragment));
          expect(index).toBeGreaterThan(-1);
          const position = { line: index + 1, column: lines[index].indexOf(token) };
          expect(map.originalPositionFor(position)).toMatchObject({ line, column });
        };
        check('missing = hs_jsString(extra)', 'hs_jsString', 3, 18);
        check('missing = hs_jsString(extra)', 'extra', 3, 25);
        check('return missing', 'return', 4, 2);
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('formats typed values without losing whitespace, signs, fractions or integer width', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const label = ' tile ';
          const count = -23;
          const wide = 6000000000;
          ht_return([
            ht_testResult(String(''), '', 'empty'),
            ht_testResult(String(label), ' tile ', 'whitespace'),
            ht_testResult(\`\${label}:\${count}\`, ' tile :-23', 'template'),
            ht_testResult(String(0), '0', 'zero'),
            ht_testResult(String(1.25), '1.25', 'fraction'),
            ht_testResult(String(wide), '6000000000', 'wide integer'),
            ht_testResult(String(true), 'true', 'true'),
            ht_testResult(String(false), 'false', 'false')
          ]);
        }
      `)
    ]);
  });

  it('preserves boxed primitives, explicit radix and optional calls', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        declare function hs_toString(value: unknown, radix?: number): string;
        function _main() {
          let boxed: { label: string; count: number; ratio: number; visible: boolean };
          hs_native_roku(\`boxed = parseJson("{""label"":"" hi "",""count"":-9,""ratio"":2.5,""visible"":false}")\`);
          const row: { title?: string } = {};
          ht_return([
            ht_testResult(String(boxed.label), ' hi ', 'boxed string'),
            ht_testResult(String(boxed.count), '-9', 'boxed integer'),
            ht_testResult(String(boxed.ratio), '2.5', 'boxed fraction'),
            ht_testResult(String(boxed.visible), 'false', 'boxed boolean'),
            ht_testResult(hs_toString(255, 16), 'FF', 'explicit hex radix'),
            ht_testResult(hs_toString(255, 10), '255', 'explicit decimal radix'),
            ht_testResult(String(row.title), 'undefined', 'missing'),
            ht_testResult(row.title?.toString(), undefined, 'optional missing')
          ]);
        }
      `)
    ]);
  });

  it('tracks cycles only within the current array traversal', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const nested = [2, 3];
          const cycle: unknown[] = [];
          cycle.push(cycle);
          const circular = String(cycle);
          cycle.pop();
          ht_return([
            ht_testResult(circular, '[Circular]', 'self reference'),
            ht_testResult(String(cycle), '', 'subsequent conversion'),
            ht_testResult(String([1, nested, true, nested]), '1,[2, 3],true,[2, 3]', 'shared array'),
            ht_testResult(String({ id: 1 }), '[object Object]', 'object'),
            ht_testResult(String([{ id: 1 }]), '{ id : 1 }', 'nested object')
          ]);
        }
      `)
    ]);
  });
});
