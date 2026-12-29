import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';
import { createModuleCacheProject } from './module-cache-project.js';

describe.each([false, true])('optional primitive equality with strictNullChecks=%s', strictNullChecks => {
  it('sanity: specializes optional string fields and boolean flags without repeating reads', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Cell {
        active?: boolean;
        highlighted?: boolean;
      }
      class StyleCache {
        private newest?: string;
        set(key: string) { this.newest = key; }
        matches(key: string) { return key === this.newest; }
        differs(key: string) { return this.newest !== key; }
      }
      function flags(cell: Cell) {
        return [cell.active === true, true !== cell.highlighted, cell.active === false, false !== cell.active];
      }
      function read(cell: Cell, log: number[]) {
        log.push(1);
        return cell;
      }
      function _main() {
        const cache = new StyleCache();
        const log: number[] = [];
        const missing: Cell = {};
        const active: Cell = { active: true, highlighted: false };
        const malformed = { active: 1, highlighted: 'true' } as unknown as Cell;
        const inconsistent = new StyleCache();
        inconsistent.set({id: 'key'} as unknown as string);
        const empty = cache.matches('key');
        const absent = cache.matches(undefined as unknown as string);
        cache.set('key');
        ht_return([
          ht_testResult(empty, false, 'unset field'),
          ht_testResult(absent, true, 'two invalid values'),
          ht_testResult(cache.matches('key'), true, 'same string'),
          ht_testResult(cache.differs('Key'), true, 'case-sensitive'),
          ht_testResult(inconsistent.matches({id: 'key'} as unknown as string), true, 'structural fallback'),
          ht_testResult(flags(missing), [false, true, false, true], 'missing flags'),
          ht_testResult(flags({active: false, highlighted: true}), [false, false, true, false], 'explicit false'),
          ht_testResult(flags(active), [true, true, false, true], 'boolean flags'),
          ht_testResult(flags(malformed), [false, true, false, true], 'unexpected types'),
          ht_testResult(read(active, log).active === true, true, 'one receiver read'),
          ht_testResult(false !== read(active, log).active, true, 'reversed literal'),
          ht_testResult(log, [1, 1], 'one read per expression')
        ]);
      }
    `);
    await transpileAndRunBrs([file], undefined, true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('hs_equalOptionalString(key, m.newest)');
    expect(code).toContain('not hs_equalOptionalString(m.newest, key)');
    expect(code).toContain('hs_equalBooleanLiteral(cell.active, true)');
    expect(code).toContain('not hs_equalBooleanLiteral(cell.highlighted, true)');
    expect(code).toContain('hs_equalBooleanLiteral(cell.active, false)');
  });

  it('sanity: preserves general equality for assertions, mixed fields and unknown values', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Input { flag?: boolean | number; key?: string | number; }
      interface Flag { active?: boolean; }
      function asserted(input: unknown) {
        return (input as Flag).active === true;
      }
      function check(input: Input, key: string) {
        return [input.flag === true, key === input.key, (input.flag as boolean) === true];
      }
      function _main() {
        ht_return([ht_testResult(check({flag: 1, key: 1}, '1'), [false, false, false]), ht_testResult(asserted({active: 1}), false)]);
      }
    `);
    await transpileAndRunBrs([file], undefined, true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('hs_equal(input.flag, true)');
    expect(code).toContain('hs_equal(input.active, true)');
    expect(code).toContain('hs_equal(key, input.key)');
    expect(code).not.toContain('hs_equalOptionalString(');
    expect(code).not.toContain('hs_equalBooleanLiteral(');
  });

  it('sanity: keeps mixed receiver unions, optional chains and shadowed helpers on general equality', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Row { flag?: boolean; key?: string; }
      interface Other { flag?: number; key?: number; }
      function mixed(row: Row | Other, key: string) {
        return [row.flag === true, key === row.key];
      }
      function chained(row: Row | undefined, key: string) {
        return [row?.flag === true, key !== row?.key];
      }
      function flag(row: Row, HS_EQUALBOOLEANLITERAL: number) {
        return [row.flag === false, HS_EQUALBOOLEANLITERAL];
      }
      function matches(row: Row, key: string) {
        const hs_EqualOptionalString = 7;
        return [key === row.key, hs_EqualOptionalString];
      }
      function native(row: Row, key: string) {
        hs_native_roku("hs_equalBooleanLiteral = 42");
        return [row.flag === true, key === row.key];
      }
      function _main() {
        ht_return([
          ht_testResult(mixed({flag: 1, key: 0}, '0'), [false, false]),
          ht_testResult(chained(undefined, ''), [false, true]),
          ht_testResult(flag({flag: false}, 5), [true, 5]),
          ht_testResult(matches({key: ''}, ''), [true, 7]),
          ht_testResult(native({}, ''), [false, false]),
        ]);
      }
    `);
    await transpileAndRunBrs([file], undefined, true, undefined, false, { tsCompilerOptions: { strictNullChecks } });
    const code = file.hsFile.transpiledCode;
    expect(code).not.toContain('hs_equalOptionalString(');
    expect(code).not.toContain('hs_equalBooleanLiteral(');
    expect(code).toContain('hs_equal(row.flag, false)');
    expect(code).toContain('hs_equal(key, row.key)');
  });

  it('sanity: respects strict object equality when optional declarations hide objects', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      interface Row { flag?: boolean; key?: string; }
      function compare(row: Row, key: string) {
        return [true !== row.flag, key === row.key];
      }
      function _main() {
        const key = { id: 1 } as unknown as string;
        ht_return([
          ht_testResult(compare({ flag: true, key }, key), [false, true]),
          ht_testResult(compare({ key: { id: 1 } as unknown as string }, key), [true, false]),
        ]);
      }
    `);
    await transpileAndRunBrs([file], undefined, true, undefined, false, {
      tsCompilerOptions: { strictNullChecks }, transpileOptions: { strictObjectEquality: true },
    });
    const code = file.hsFile.transpiledCode;
    expect(code).toContain('not hs_strict_equal(true, row.flag)');
    expect(code).toContain('hs_strict_equal(key, row.key)');
  });
});

it('sanity: code libraries use the existing host equality helper', async () => {
  const file = new HsTestFile('source/main.ts', `// hs:no-module
    function compare(row: { flag?: boolean; key?: string }, key: string) {
      return [row.flag === true, row.key !== key];
    }
    function _main() {
      ht_return(compare({flag: true}, ''));
    }
  `);
  await transpileAndRunBrs([file], [true, true], true, undefined, false, { libraryMode: 'code', libraryName: 'CellLib' });
  expect(file.hsFile.transpiledCode).toContain('hs_equal(row.flag, true)');
  expect(file.hsFile.transpiledCode).toContain('not hs_equal(row.key, key)');
});

it('sanity: keeps exactly the required equality helpers across incremental builds', () => {
  const { write, read, run } = createModuleCacheProject();
  const core = () => read('output/components/hs_bridge_core.brs');
  write('main.ts', 'export function check(row: {flag?: boolean}) { return row.flag === true; }');
  write('other.ts', 'export function matches(row: {key?: string}, key: string) { return row.key === key; }');
  const first = run();
  expect(first.status, first.output).toBe(0);
  expect(core()).toContain('function hs_equalBooleanLiteral(');
  expect(core()).toContain('function hs_equalOptionalString(');
  write('main.ts', 'export function check(row: {flag?: boolean}) { return row.flag !== undefined; }');
  const edit = run();
  expect(edit.status, edit.output).toBe(0);
  expect(edit.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(core()).not.toContain('function hs_equalBooleanLiteral(');
  expect(core()).toContain('function hs_equalOptionalString(');
  expect(read('output/source/source-0.brs')).toContain('hs_equalOptionalString(row.key, key)');
}, 30000);
