import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function compile(source: string, enabled?: boolean) {
  const cwd = mkdtempSync(join(tmpdir(), 'hsc-async-'));
  try {
    writeFileSync(join(cwd, 'main.ts'), source);
    writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { skipLibCheck: true, target: 'ES2020' }, files: ['main.ts']
    }));
    writeFileSync(join(cwd, 'hsconfig.json'), JSON.stringify({
      cwd: '.', rootDir: '.', outDir: 'out', files: ['main.ts'], tsConfig: './tsconfig.json',
      transpileOptions: { enableAsyncAwait: enabled }
    }));
    const result = spawnSync(process.execPath, [resolve('dist/cli.js'), '--project', 'hsconfig.json', '--forceRebuild'], {
      cwd, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' }
    });
    return { status: result.status, output: result.stdout + result.stderr };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function expectError(output: string, source: string, token: string, code: string, advice: string) {
  const offset = source.indexOf(token);
  expect(offset).toBeGreaterThanOrEqual(0);
  const line = source.slice(0, offset).split('\n').length;
  const col = offset - source.lastIndexOf('\n', offset) - 1;
  const width = token.split(/\W/)[0].length || token.length;
  const location = `lines ${line}-${line}, cols ${col}-${col + width}`;
  // The CLI groups three or more identical errors on one line.
  const diagnostic = output.split('\n').find(row => row.includes('main.ts') && row.includes(location) && row.includes(` - error ${code}:`));
  expect(diagnostic, output).toContain(advice);
}

describe('hsc async diagnostics', () => {
  it.each([undefined, false])('rejects async functions without await with enableAsyncAwait=%s', enabled => {
    const source = `export async function getLabel() { return 'ok'; }
export class Labels { public async read() { return 'method'; } }
export const arrow = async () => 'arrow';
export const expression = async function () { return 'expression'; };`;
    const { status, output } = compile(source, enabled);
    expect(status, output).toBe(1);
    for (const token of ['async function getLabel', 'async read', 'async ()', 'async function ()']) {
      expectError(output, source, token, 'HS-1032', 'transpileOptions.enableAsyncAwait');
    }
    expect(output).toContain('Errors: 4');
  });

  it.each([undefined, false])('keeps every await opt-in with enableAsyncAwait=%s', enabled => {
    const source = `export async function load() { return await 1; }
export function register() { return async () => await 2; }
export async function iterate() { for await (const value of [1]) { use(value); } }
export async function finish() { try { return 1; } finally { await 3; } }
export async function poll(ready: boolean) { while (ready) { await 4; break; } }
export async function retry() { for (let i = 0; i < 2; i++) await 5; }
export async function readOnce() { for (;;) { await 6; break; } }
function use(value: number) {}`;
    const { status, output } = compile(source, enabled);
    expect(status).toBe(1);
    expectError(output, source, 'await 1', 'HS-1032', 'transpileOptions.enableAsyncAwait');
    expectError(output, source, 'await 2', 'HS-1032', '.then(');
    expectError(output, source, 'await (const', 'HS-1032', '.then(');
    expectError(output, source, 'await 3', 'HS-1032', 'transpileOptions.enableAsyncAwait');
    expectError(output, source, 'await 4', 'HS-1032', 'transpileOptions.enableAsyncAwait');
    expectError(output, source, 'await 5', 'HS-1032', 'transpileOptions.enableAsyncAwait');
    expectError(output, source, 'await 6', 'HS-1032', 'transpileOptions.enableAsyncAwait');
    expect(output).toContain('Errors: 7');
    expect(output).not.toMatch(/HS-1000|HS-1151|HS-1154/);
  });

  it('highlights the offending expression or captured identifier without cascading flag errors', () => {
    const source = `export async function load(ready: boolean, items: number[]) {
  while (await ready) { break; }
  for await (const item of items) { cleanup(); }
  switch (items.length) { case 1: await 11; break; }
  try { cleanup(); } finally { const value = 1 + await 12; }
  const incremented = 1 + await 13;
  if (ready && (await 14) > 0) { cleanup(); }
  const other = async function () { return await 16; };
  let count = 0;
  const task = async () => {
    await 17;
    return count;
  };
  count = 1;
  return task;
}
function cleanup() {}`;
    const { status, output } = compile(source, true);
    expect(status).toBe(1);
    expectError(output, source, 'await ready', 'HS-1151', 'loop body');
    expectError(output, source, 'await (const', 'HS-1151', 'promise chain');
    expectError(output, source, 'await 11', 'HS-1152', 'if/else');
    expectError(output, source, 'await 12', 'HS-1150', 'const value = await');
    expectError(output, source, 'await 13', 'HS-1150', 'const value = await');
    expectError(output, source, 'await 14', 'HS-1150', 'temporary');
    expectError(output, source, 'async function ()', 'HS-1154', 'named module function');
    expectError(output, source, 'count;', 'HS-1155', 'const object');
    expect(output).not.toMatch(/HS-1032|HS-1000|error TS/);
  });

  it('rejects suspending for headers and unsupported counter bindings at their source locations', () => {
    const source = `export async function check(ready: boolean) {
  for (let i = await 1; i < 2; i++) await i;
  for (let i = 0; await ready; i++) break;
  for (let i = 0; i < 2; i = await 2) await i;
  for (var index = 0; index < 2; index++) await index;
  for (let [n] = [0]; n < 2; n++) await n;
}`;
    const { status, output } = compile(source, true);
    expect(status, output).toBe(1);
    for (const token of ['await 1', 'await ready', 'await 2']) {
      expectError(output, source, token, 'HS-1151', 'loop body');
    }
    expectError(output, source, 'index =', 'HS-1155', 'let/const');
    expectError(output, source, '[n]', 'HS-1155', 'suspending loop headers');
    expect(output).toContain('Errors: 5');
  });

  it('highlights restrictions on parameters, closures, local declarations and unsupported calls', () => {
    const source = `export function register() {
  const rest = async (...items: number[]) => await items;
  const spread = async (items: number[]) => Math.max(...items, await 1);
  const spreadArray = async (items: number[]) => [...items, await 3];
  const destructured = async () => { const [first] = [1]; return await first; };
  const nested = async () => { if (true) { var localValue = 1; } return await localValue; };
  const optional = async (callback?: (value: number) => void) => callback?.(await 2);
  const syncCapture = async () => {
    let amount = 0;
    const getValue = () => amount;
    amount = 1;
    return await getValue();
  };
}`;
    const { status, output } = compile(source, true);
    expect(status).toBe(1);
    expect(output, output).toMatch(/error HS-1155: .*Pass an array/);
    expectError(output, source, 'await 1', 'HS-1150', 'temporary');
    expectError(output, source, 'await 3', 'HS-1150', 'temporary');
    expectError(output, source, '[first]', 'HS-1155', 'awaited initializer');
    expectError(output, source, 'localValue =', 'HS-1155', 'let/const');
    expectError(output, source, 'await 2', 'HS-1150', 'if/else');
    expectError(output, source, 'amount;', 'HS-1155', 'const object');
  });

  it('checks concise arrows without aborting traversal after an unsupported expression', () => {
    const source = `export function create(ready: boolean) {
  const load = async () => ready && await read();
  const select = async () => ready ? await 2 : 0;
  const compute = async () => 1 + await 3;
  const badCallback = async function () { return await 4; };
}
function read() { return Promise.resolve(1); }`;
    const { status, output } = compile(source, true);
    expect(status).toBe(1);
    expect(output, output).not.toMatch(/HS-1000|TypeError|error TS/);
    expect(output).toContain('Errors: 2');
    expectError(output, source, 'await 3', 'HS-1150', 'temporary');
    expectError(output, source, 'async function ()', 'HS-1154', 'named module function');
  });

  it('accepts awaited tests, guards and concise arrows only with the async flag enabled', () => {
    const source = `export async function choose(ready: boolean, cached?: number) {
  const load = async () => ready && await 1;
  const select = async () => ready ? await 2 : 0;
  let value = cached ?? await 3;
  if (await load()) { value = (await ready) ? await select() : 4; }
  else if (ready || await false) { value = await 5; }
  return value;
}`;
    const enabled = compile(source, true);
    expect(enabled.status, enabled.output).toBe(0);
    const disabled = compile(source, false);
    expect(disabled.status).toBe(1);
    for (const token of ['await 1', 'await 2', 'await 3', 'await load', 'await ready', 'await select', 'await false', 'await 5']) {
      expectError(disabled.output, source, token, 'HS-1032', 'transpileOptions.enableAsyncAwait');
    }
    expect(disabled.output).toContain('Errors: 8');
    expect(disabled.output).not.toContain('HS-1150');
  });

  it('compiles the suggested named function, temporary, branches, promise chain and cleanup', () => {
    const { status, output } = compile(`
      function read() { return Promise.resolve(1); }
      function use(value: number) { return value; }
      function loadItem(value: number) { return Promise.resolve(value); }
      function cleanup() { return Promise.resolve(0); }
      function onMount(callback: () => void) { callback(); }
      async function load() { return await read(); }
      export async function example(ready: boolean, items: number[]) {
        onMount(load);
        const state = { value: 1 };
        const send = async () => use(await read());
        const readState = async () => { await 0; return state.value; };
        state.value = 2;
        const value = await read();
        const cached = ready ? 42 : await read();
        const collected = [1, await read(), 3];
        if (ready) { use(await send()); }
        if (cached === 42 && value === 1 && collected[1] === 1) { use(await readState()); }
        let chain = Promise.resolve(0);
        for (const item of items) { chain = chain.then(() => loadItem(item)); }
        await chain;
        try { return await load(); } finally { await cleanup(); }
      }
    `, true);
    expect(status, output).toBe(0);
    expect(output).toContain('Build succeeded');
  });

  it.each([undefined, false])('compiles synchronous code and .then with enableAsyncAwait=%s', enabled => {
    const result = compile(`export class Labels { async() { return 'ok'; } }
export function load(source: Promise<number>) { return source.then(value => value + 1); }`, enabled);
    expect(result.status, result.output).toBe(0);
  });

  it.each([undefined, false])('keeps destructured async callbacks opt-in with enableAsyncAwait=%s', enabled => {
    const source = `export const refresh = async (source: number, { value }: { value: number }) => {
  return await (source + value);
};`;
    const { status, output } = compile(source, enabled);
    expect(status).toBe(1);
    expectError(output, source, 'await (source', 'HS-1032', 'transpileOptions.enableAsyncAwait');
    expect(output).not.toMatch(/HS-1154|HS-1155/);
  });

  it('accepts flat awaited locals only when async is enabled', () => {
    const source = `export async function read(source: Promise<{ data: number; error?: string }>) {
  const { data: value, error = 'ok' } = (await source)!;
  let [first, , third = value] = await Promise.all([value, 0, 1]);
  first += third;
  return error + first;
}`;
    const enabled = compile(source, true);
    expect(enabled.status, enabled.output).toBe(0);
    for (const flag of [undefined, false]) {
      const disabled = compile(source, flag);
      expect(disabled.status).toBe(1);
      expectError(disabled.output, source, 'await source', 'HS-1032', 'transpileOptions.enableAsyncAwait');
      expectError(disabled.output, source, 'await Promise', 'HS-1032', 'transpileOptions.enableAsyncAwait');
      expect(disabled.output).toContain('Errors: 2');
    }
  });

  it('points to unsupported binding patterns and suspension sites without duplicate diagnostics', () => {
    const source = `export async function read(key: string, values: number[], data: Record<string, number>) {
  const { inner: { nested } } = await { inner: { nested: 1 } };
  const [[item]] = await [values];
  const { ...rest } = await data;
  const [...tail] = await values;
  const { [key]: selected } = await data;
  const [first = await 9] = await values;
  const { value = await 8 } = await data;
  const [second] = await Promise.resolve(values), other = 1;
  const [third] = key ? await values : values;
}`;
    const { status, output } = compile(source, true);
    expect(status, output).toBe(1);
    for (const token of ['{ nested }', '[item]', '...rest', '...tail', '[key]: selected']) {
      expectError(output, source, token, 'HS-1155', 'temporary');
    }
    for (const token of ['await 9', 'await 8']) {
      expectError(output, source, token, 'HS-1150', 'if (value === undefined)');
    }
    expectError(output, source, 'await Promise', 'HS-1150', 'temporary');
    expectError(output, source, '[third]', 'HS-1155', 'awaited initializer');
    expect(output).toContain('Errors: 9');
  });

  it('compiles flat object destructured async callbacks and diagnoses unsupported patterns at the parameter', () => {
    const validSource = `export const refresh = async (source: number, { value }: { value: number }) => {
  return await (source + value);
};
export async function refreshNamed(source: number, { value }: { value: number }) {
  return await (source + value);
}`;
    const valid = compile(validSource, true);
    expect(valid.status, valid.output).toBe(0);
    expect(valid.output).toContain('Build succeeded');

    const invalidSource = `const key = 'value';
export const arr = async ([first]: number[]) => await first;
export const nested = async ({ inner: { value } }: { inner: { value: number } }) => await value;
export const restProp = async ({ value, ...rest }: { value: number; extra: number }) => await (value + rest.extra);
export const computedProp = async ({ [key]: value }: Record<string, number>) => await value;`;
    const invalid = compile(invalidSource, true);
    expect(invalid.status).toBe(1);
    expect(invalid.output, invalid.output).not.toMatch(/HS-1032|HS-1040|HS-1041|HS-1079|HS-1000|error TS/);
    expect(invalid.output).toMatch(/main\.ts lines 2-2, cols 26-43 - error HS-1155: .*flat object destructured/);
    expect(invalid.output).toMatch(/main\.ts lines 3-3, cols 38-47 - error HS-1155: .*nested destructured/);
    expect(invalid.output).toMatch(/main\.ts lines 4-4, cols 40-47 - error HS-1155: .*object rest properties/);
    expect(invalid.output).toMatch(/main\.ts lines 5-5, cols 37-49 - error HS-1155: .*computed property keys/);
  });
});
