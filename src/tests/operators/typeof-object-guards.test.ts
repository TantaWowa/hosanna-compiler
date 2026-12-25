import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const declaration = 'type Value = string | number | unknown[] | null | undefined | { v: number };';

function evaluate(source: string, call: string) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return runInNewContext(js + '\n' + call, {});
}

describe.each([false, true])('typeof object guards with strictNullChecks=%s', strictNullChecks => {
  const config = { tsCompilerOptions: { strictNullChecks } };

  async function checkDiagnostics(source: string, errorLines: number[], warningLine: number, ternaryLine?: number) {
    const lines = source.split('\n');
    const errors = errorLines.map(line => {
      const character = lines[line - 1].indexOf('typeof x');
      return {
        code: 'HS-1070', severity: 1, message: expect.stringContaining('typeof cannot distinguish null from undefined'),
        range: { start: { line, character }, end: { line, character: character + 8 } },
      };
    });
    const warning = (code: string, message: string, line: number) => {
      const statement = lines[line - 1];
      return {
        code, severity: 2, message: expect.stringContaining(message),
        range: {
          start: { line, character: statement.indexOf('return ') + 7 },
          end: { line, character: statement.lastIndexOf(';') },
        },
      };
    };
    const warnings = [warning('HS-1037', 'RecursionPossibleInLogicalExpression', warningLine)];
    if (ternaryLine) warnings.push(warning('HS-1112', 'TernaryIifeSlowPath', ternaryLine));
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([new HsTestFile('source/main.ts', source)], false, config);
      expect(builder.program.getDiagnostics().map(({ code, severity, message, range }) => ({ code, severity, message, range })))
        .toEqual([...errors, ...warnings]);
    } finally {
      builder.program?.cleanup();
    }
  }

  it('matches JavaScript for either order, nesting, early returns and short-circuit effects', async () => {
    const source = `// hs:no-module
${declaration}
function touch(state: { seen: string }, label: string) { state.seen += label; return true; }
function early(x: Value) {
  if (x === null) return false;
  return typeof x === 'object';
}
function inverseEarly(x: Value) {
  if (null === x) { return true; }
  return typeof x !== 'object';
}
function excludeBoth(x: Value) {
  if (x == null) return 'empty';
  return typeof x;
}
function explicit(x: Value) {
  if (x === null || x === undefined) return 'empty';
  return typeof x;
}
function branches(x: Value) {
  if (x !== null) { return typeof x === 'object'; } else { return false; }
}
function fallthrough(x: Value) {
  if (typeof x === 'object') return x !== null;
  return false;
}
function afterWrite(x: Value, y: Value) {
  x = y;
  return typeof x === 'object' && x !== null;
}
function combined(x: Value, y: Value) {
  if (Array.isArray(y) || Array.isArray(x) || x === null || typeof x !== 'object') return false;
  else if (typeof y === 'object' && y !== null && typeof x === 'object') return true;
  return false;
}
function inspect(x: Value) {
  const state = { seen: '' };
  const positive = typeof x === 'object' && x !== null && touch(state, 'a');
  const inverse = typeof x !== 'object' || x === null || touch(state, 'b');
  const nested = touch(state, 'c') && typeof x === 'object' && x !== null && !Array.isArray(x);
  return [positive, inverse, nested, null !== x && 'object' === typeof x, early(x),
    x === null ? false : typeof x === 'object', typeof x === 'object' ? x !== null : false,
    x !== null ? typeof x === 'object' : false, x === undefined || typeof x === 'object',
    inverseEarly(x), excludeBoth(x), explicit(x), branches(x), fallthrough(x), afterWrite(undefined, x),
    combined(x, { v: 1 }), combined({ v: 1 }, x), state.seen];
}
function probe() { return [inspect(undefined), inspect(null), inspect('hi'), inspect(2), inspect([]), inspect({ v: 1 })]; }
function _main() { ht_return(probe()); }`;
    const expected = evaluate(source, 'probe()');
    await transpileAndRunBrs([new HsTestFile('source/main.ts', source)], expected, true, undefined, false, config);
  });

  it('keeps ambiguous comparisons, writes, different bindings and intervening effects visible at each typeof', async () => {
    const source = `${declaration}
function raw(x: Value) { return typeof x; }
function enabled(x: Value, y: object, on: boolean) { return on && typeof y === 'object' && typeof x === 'object'; }
function unrelated(x: Value, y: Value) { return typeof x === 'object' && y !== null; }
function assigned(x: Value, y: Value) {
  if (x === null) return false;
  x = y;
  return typeof x === 'object';
}
function shadow(x: Value, y: Value) {
  if (x !== null) {
    const x = y;
    return typeof x === 'object';
  }
  return false;
}
function record(calls: string[]) { calls.push('read'); return true; }
function effect(x: Value, calls: string[]) {
  return typeof x === 'object' && record(calls) && x !== null;
}
function suppressed(x: Value) {
  // hs:disable-next-line HS-1070
  const skipped = typeof x;
  return typeof x === 'undefined';
}`;
    expect(evaluate(source, `[null, undefined].map(x => {
      const calls = [];
      effect(x, calls);
      return [raw(x), enabled(x, {}, true), unrelated(x, {}), assigned({}, x), shadow({}, x), calls.length];
    })`)).toEqual([['object', true, true, true, true, 1], ['undefined', false, false, false, false, 0]]);
    await checkDiagnostics(source, [2, 3, 4, 8, 13, 19, 24], 19);
  });

  it('reports guards where narrowing changes the result or skips an observable call', async () => {
    const source = `${declaration}
function wrong(x: Value) { if (x === null) return true; return typeof x === 'object'; }
function opposite(x: Value) { return x !== null && typeof x !== 'object'; }
function record(calls: string[]) { calls.push('read'); return true; }
function interrupted(x: Value, calls: string[]) { return x !== null && record(calls) && typeof x === 'object'; }
function known(x: string | undefined) { if (x === null) return true; return typeof x === 'object'; }
function wrongBranch(x: Value) { return x !== null ? typeof x === 'object' : true; }
function otherNullish(x: Value) { if (x === undefined) return false; return typeof x === 'object'; }
function skipped(x: Value, calls: string[]) {
  if (x === null) return false;
  record(calls);
  return typeof x === 'object';
}`;
    expect(evaluate(source, `[null, undefined].map(x => {
      const calls = [];
      return [wrong(x), opposite(x), interrupted(x, calls), calls.length, wrongBranch(x), otherNullish(x),
        skipped(x, calls), calls.length];
    })`)).toEqual([[true, false, false, 0, true, true, false, 0], [false, true, false, 1, false, false, false, 2]]);
    await checkDiagnostics(source, [2, 3, 5, 7, 8, 12], 5, 7);
  });
});
