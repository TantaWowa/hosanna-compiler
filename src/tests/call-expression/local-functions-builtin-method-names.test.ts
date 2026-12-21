import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('local functions sharing names with built-in methods', () => {
  it('compiles plain calls to local entries and shift functions without HS-1000', async () => {
    const entriesTs = (value: any) => value;
    const contentTs = (payload: any) => entriesTs(payload?.content);
    const moveTs = (n: number) => {
      const shift = (x: number) => x + 1;
      return shift(n);
    };

    const expectedPresent = contentTs({ content: 'hello' });
    const expectedMissingProp = contentTs({});
    const expectedMissingInput = contentTs(undefined);
    const expectedMove4 = moveTs(4);
    const expectedMove0 = moveTs(0);

    expect(expectedPresent).toBe('hello');
    expect(expectedMissingProp).toBeUndefined();
    expect(expectedMissingInput).toBeUndefined();
    expect(expectedMove4).toBe(5);
    expect(expectedMove0).toBe(1);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/helpers.ts',
        `function entries(value: any) { return value; }
// hs:disable-next-line HS-1163
export function content(payload: any) { return entries(payload?.content); }

export function move(n: number) {
  const shift = (x: number) => x + 1;
  return shift(n);
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { content, move } from './helpers';

function _main() {
  ht_return([
    ht_testResult(content({ content: 'hello' }), '${expectedPresent}', 'content returns content property'),
    ht_testResult(content({}), undefined, 'content returns undefined for missing property'),
    ht_testResult(content(undefined), undefined, 'content returns undefined for missing input'),
    ht_testResult(move(4), ${expectedMove4}, 'move(4) returns 5'),
    ht_testResult(move(0), ${expectedMove0}, 'move(0) returns 1'),
  ]);
}
`
      ),
    ]);

    const helpersBrs = getBrsFile(suite.files, 'source/helpers.brs');
    expect(helpersBrs).not.toContain('hs_array_entries');
    expect(helpersBrs).not.toContain('hs_object_entries');
    expect(helpersBrs).toContain('hs_closure_call(shift, invalid, [n])');
  });

  it('keeps object, array, Map, and Set method calls working in the same file as local functions', async () => {
    const runTs = () => {
      function entries(value: any) {
        return value;
      }
      const shift = (x: number) => x + 1;

      const localContent = entries(({ content: 'ok' } as any)?.content);
      const localMoved = shift(4);

      const objEntries = Object.entries({ a: 1, b: 2 })
        .map(([k, v]) => `${k}:${v}`)
        .join(',');

      const items = [10, 20, 30];
      const shifted = items.shift();
      const doubled = items.map((n) => n * 2);

      const indexed: string[] = [];
      for (const [idx, val] of doubled.entries()) {
        indexed.push(`${idx}=${val}`);
      }

      const map = new Map<string, number>();
      map.set('k', 9);
      const mapEntries: string[] = [];
      for (const [k, v] of map.entries()) {
        mapEntries.push(`${k}:${v}`);
      }

      const set = new Set<string>(['s']);
      const setEntries: string[] = [];
      for (const [k, v] of set.entries()) {
        setEntries.push(`${k}:${v}`);
      }

      return [
        localContent,
        localMoved,
        objEntries,
        shifted,
        doubled.join(','),
        indexed.join(';'),
        mapEntries.join(','),
        setEntries.join(','),
      ].join('|');
    };

    const expectedFromTs = runTs();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/mixed.ts',
        `function entries(value: any) {
  return value;
}

export function runMixed(): string {
  const shift = (x: number) => x + 1;

  // hs:disable-next-line HS-1163
  const localContent = entries(({ content: 'ok' } as any)?.content);
  const localMoved = shift(4);

  const objEntries = Object.entries({ a: 1, b: 2 })
    .map(([k, v]) => \`\${k}:\${v}\`)
    .join(',');

  const items = [10, 20, 30];
  const shifted = items.shift();
  const doubled = items.map((n) => n * 2);

  const indexed: string[] = [];
  for (const [idx, val] of doubled.entries()) {
    indexed.push(\`\${idx}=\${val}\`);
  }

  const map = new Map<string, number>();
  map.set('k', 9);
  const mapEntries: string[] = [];
  for (const [k, v] of map.entries()) {
    mapEntries.push(\`\${k}:\${v}\`);
  }

  const set = new Set<string>(['s']);
  const setEntries: string[] = [];
  for (const [k, v] of set.entries()) {
    setEntries.push(\`\${k}:\${v}\`);
  }

  return [
    localContent,
    localMoved,
    objEntries,
    shifted,
    doubled.join(','),
    indexed.join(';'),
    mapEntries.join(','),
    setEntries.join(','),
  ].join('|');
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runMixed } from './mixed';

function _main() {
  ht_return([
    ht_testResult(runMixed(), '${expectedFromTs}', 'local functions and built-in collection methods coexist'),
  ]);
}
`
      ),
    ]);

    const mixedBrs = getBrsFile(suite.files, 'source/mixed.brs');
    expect(mixedBrs).toContain('hs_object_entries');
    expect(mixedBrs).toContain('items.shift()');
  });

  it('compiles local functions sharing names with array, string, and typed-array instance methods', async () => {
    const runTs = () => {
      function map(x: number) {
        return x * 3;
      }
      function set(k: string, v: number) {
        return `${k}=${v}`;
      }
      function subarray(n: number) {
        return n + 10;
      }
      function split(v: string) {
        return `[${v}]`;
      }
      function trim(v: string) {
        return `<${v}>`;
      }
      function includes(v: number) {
        return v > 0;
      }
      const slice = (v: number) => v - 1;
      const fill = (v: string) => `${v}!`;

      const arr = [1, 2, 3];
      const str = ' a,b ';
      const u8 = new Uint8Array([4, 5, 6]);

      return [
        map(2),
        set('x', 7),
        subarray(5),
        split('raw'),
        trim('raw'),
        includes(1),
        slice(9),
        fill('hi'),
        arr.map((n) => n + 1).join(','),
        arr.includes(2),
        str.trim().split(',').join('+'),
        u8.subarray(1).length,
      ].join('|');
    };

    const expectedFromTs = runTs();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/methods.ts',
        `function map(x: number) {
  return x * 3;
}
function set(k: string, v: number) {
  return \`\${k}=\${v}\`;
}
function subarray(n: number) {
  return n + 10;
}
function split(v: string) {
  return \`[\${v}]\`;
}
function trim(v: string) {
  return \`<\${v}>\`;
}
function includes(v: number) {
  return v > 0;
}

export function runAll(): string {
  const slice = (v: number) => v - 1;
  const fill = (v: string) => \`\${v}!\`;

  const arr = [1, 2, 3];
  const str = ' a,b ';
  const u8 = new Uint8Array([4, 5, 6]);

  return [
    map(2),
    set('x', 7),
    subarray(5),
    split('raw'),
    trim('raw'),
    includes(1),
    slice(9),
    fill('hi'),
    arr.map((n) => n + 1).join(','),
    arr.includes(2),
    str.trim().split(',').join('+'),
    u8.subarray(1).length,
  ].join('|');
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runAll } from './methods';

function _main() {
  ht_return([
    ht_testResult(runAll(), '${expectedFromTs}', 'local functions and array/string/Uint8Array methods agree with TS'),
  ]);
}
`
      ),
    ]);
  });

  it('supports imported, parameter, and optional calls to functions named entries and shift', async () => {
    const runTs = () => {
      const entries = (value: any) => value;
      const shift = (n: number) => n + 1;
      const invokeCallback = (
        cb: ((x: number) => number) | undefined,
        n: number
      ) => cb?.(n);
      const viaParam = (entriesParam: (v: any) => any, payload: any) =>
        entriesParam(payload?.content);

      return [
        entries({ content: 'imp' }?.content),
        shift(4),
        invokeCallback(shift, 9),
        invokeCallback(undefined, 9) === undefined ? 'none' : 'some',
        viaParam(entries, { content: 'param' }),
      ].join('|');
    };

    const expectedFromTs = runTs();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/lib.ts',
        `export function entries(value: any) {
  return value;
}

export function shift(n: number) {
  return n + 1;
}
`
      ),
      new HsTestFile(
        'source/caller.ts',
        `import { entries, shift } from './lib';

function invokeCallback(
  shift: ((x: number) => number) | undefined,
  n: number
) {
  return shift?.(n);
}

function viaParam(entries: (v: any) => any, payload: any) {
  // hs:disable-next-line HS-1163
  return entries(payload?.content);
}

export function runImportedAndParams(): string {
  const missing = invokeCallback(undefined, 9);
  return [
    // hs:disable-next-line HS-1163
    entries(({ content: 'imp' } as any)?.content),
    shift(4),
    invokeCallback(shift, 9),
    missing === undefined ? 'none' : 'some',
    viaParam(entries, { content: 'param' }),
  ].join('|');
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runImportedAndParams } from './caller';

function _main() {
  ht_return([
    ht_testResult(runImportedAndParams(), '${expectedFromTs}', 'imported, parameter, and optional calls match TS'),
  ]);
}
`
      ),
    ]);
  });
});
