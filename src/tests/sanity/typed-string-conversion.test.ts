import { expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';
import { createModuleCacheProject } from './module-cache-project.js';

it('sanity: code libraries only call conversion functions available on the host', async () => {
  const file = new HsTestFile('source/main.ts', `// hs:no-module
    function convert(n: number, s: string) { return [String(n), s.toString()]; }
    function _main() { ht_return(convert(12, '03')); }
  `);
  await transpileAndRunBrs([file], ['12', '03'], true, undefined, false, { libraryMode: 'code', libraryName: 'Keys' });
  expect(file.hsFile.transpiledCode).toContain('hs_toString(hs_coalesce(n, "undefined"))');
  expect(file.hsFile.transpiledCode).toContain('hs_toString(s)');
});

it('sanity: guards identifiers even when the original const initializer was a literal', async () => {
  const file = new HsTestFile('source/main.ts', `// hs:no-module
    function change() {
      const key = 'abc';
      const size = 4;
      (key as unknown) = 12;
      (size as unknown) = undefined;
      return [String(key), String(size)];
    }
    function update(dict: Record<string, number>) {
      for (const k in dict) {
        (k as unknown) = 9;
        return String(k);
      }
      return '';
    }
    function _main() { ht_return([change(), update({abc: 1})]); }
  `);
  await transpileAndRunBrs([file], [['12', 'undefined'], '9']);
});

it('sanity: keeps discarded string conversions valid as BrightScript statements', async () => {
  const file = new HsTestFile('source/main.ts', `// hs:no-module
    function _main() {
      const key = 'abc';
      String('abc');
      String(key);
      void key.toString();
      ht_return([key]);
    }
  `);
  await transpileAndRunBrs([file], ['abc']);
});

it('sanity: includes only used conversion helpers across cached and changed modules', () => {
  const { write, read, run } = createModuleCacheProject();
  const bridge = () => read('output/components/hs_bridge_core.brs');
  write('main.ts', 'export function text(s: string) { return String(s) + s.toString(); }');
  write('other.ts', 'export function decimal(n: number) { return n.toString(); }');
  const first = run();
  expect(first.status, first.output).toBe(0);
  expect(bridge()).toContain('function hs_toStringText(');
  expect(bridge()).toContain('function hs_jsString(');
  expect(bridge()).toContain('function hs_toStringNumeric(');
  write('other.ts', 'export function decimal(n: number) { return n.toString() + "!"; }');
  const cached = run();
  expect(cached.status, cached.output).toBe(0);
  expect(cached.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(bridge()).toContain('function hs_jsString(');
  expect(read('output/source/source-0.brs')).toContain('hs_jsString(s)');
  write('main.ts', 'export function text(s: string) { return s; }');
  const edit = run();
  expect(edit.status, edit.output).toBe(0);
  expect(edit.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(bridge()).not.toContain('function hs_toStringText(');
  expect(bridge()).not.toContain('function hs_jsString(');
  expect(bridge()).toContain('function hs_toStringNumeric(');
  expect(read('output/source/source-0.brs')).toContain('hs_toStringNumeric(n)');
}, 30000);
