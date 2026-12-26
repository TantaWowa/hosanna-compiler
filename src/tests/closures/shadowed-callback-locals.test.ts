import { runInNewContext } from 'node:vm';
import { SourceMapConsumer } from 'source-map';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

async function check(source: string, call: string, expected: string) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const result = runInNewContext(js + '\n' + call);
  expect(result).toBe(expected);
  const file = new HsTestFile('source/main.ts', `${source}\nfunction _main() { ht_return([${call}]); }`);
  await transpileAndRunBrs([file], [result]);
  return file.hsFile;
}

describe('shadowed callback locals', () => {
  it('iterates over response headers declared in the try block', async () => {
    const source = `// hs:no-module
function readHeaders(headers: Record<string, string>): string {
  const read = (response: Record<string, string>) => {
    try {
      const headers = response;
      for (const key in headers) {
        return headers[key];
      }
    } catch {
      return 'failed';
    }
    return 'missing';
  };
  return headers.request + ':' + read({ result: 'response' });
}
`;
    const file = await check(source, "readHeaders({ request: 'request' })", 'request:response');
    expect(file.transpiledCode).not.toContain('__hsScope.vars["headers"]');
    const lines = file.transpiledCode.split('\n');
    const original = source.split('\n');
    await SourceMapConsumer.with(file.sourceMap.toJSON(), null, map => {
      for (const [token, line] of [['headers =', 5], ['hs_for_in_rhs(headers)', 6], ['headers[key]', 7]] as const) {
        const row = lines.findIndex(text => text.includes(token));
        expect(row).toBeGreaterThan(-1);
        const generated = { line: row + 1, column: lines[row].indexOf('headers') };
        expect(map.originalPositionFor(generated)).toMatchObject({ line, column: original[line - 1].indexOf('headers') });
      }
    });
  });

  it('keeps genuine captures before and after a block and reads the local inside a loop', async () => {
    const source = `// hs:no-module
function collect(label: string) {
  const separator = ':';
  const read = (items: string[]) => {
    let value = label;
    if (items.length) {
      const label = 'inner';
      for (const item of items) {
        value += separator + label + item;
      }
    }
    return value + separator + label;
  };
  return read(['1', '2']);
}`;
    const file = await check(source, "collect('outer')", 'outer:inner1:inner2:outer');
    expect(file.transpiledCode).toContain('__hsScope.vars["label"]');
    expect(file.transpiledCode).toContain('__hsScope.vars["separator"]');
  });

  it('lets nested closures capture the shadowing loop binding on each iteration', async () => {
    const source = `// hs:no-module
function collect(item: string) {
  const read = () => {
    const callbacks: Array<() => string> = [];
    for (const item of ['one', 'two']) {
      callbacks.push(() => item);
    }
    return callbacks[0]() + ':' + callbacks[1]();
  };
  return item + ':' + read();
}`;
    await check(source, "collect('outer')", 'outer:one:two');
  });
});
