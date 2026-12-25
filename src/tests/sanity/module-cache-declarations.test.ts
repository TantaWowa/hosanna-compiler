import { expect, it, vi } from 'vitest';
import { createModuleCacheProject } from './module-cache-project.js';

it('sanity: distinguishes modules with the same normalized name across edits', () => {
  const { write, read, run } = createModuleCacheProject();
  const config = JSON.parse(read('hsconfig.json'));
  config.sourceGenerationOptions.sourceMode = 'individual';
  write('hsconfig.json', JSON.stringify(config));
  write('hs-date.ts', 'export class FirstDate { stamp(): number { return 11; } }');
  write('hs_date.ts', 'export class SecondDate { stamp(): number { return 22; } }');
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  const unchanged = read('output/components/hs_date.brs');
  write('hs-date.ts', 'export class FirstDate { stamp(): number { return 33; } }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 3 of 4 BrightScript modules');
  expect(read('output/components/hs-date.brs')).toContain('return 33');
  expect(read('output/components/hs_date.brs')).toBe(unchanged);
}, 30000);

it('sanity: reuses importers for stable inferred primitives and invalidates when the return type changes', () => {
  const { write, read, run } = createModuleCacheProject();
  write('main.ts', 'export function count() { return 10; }');
  write('other.ts', "import { count } from './main'; export function other() { return 'value=' + count(); }");
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', 'export function count() { return 12 + 1; }');
  const local = run('scripts/verify-incremental.mjs');
  expect(local.status, local.output).toBe(0);
  expect(local.output).toContain('Reused 1 of 2 BrightScript modules');
  const before = read('output/source/source-0.brs');
  write('main.ts', "export function count() { return 'new'; }");
  const changed = run('scripts/verify-incremental.mjs');
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).not.toContain('Reused 1 of 2 BrightScript modules');
  expect(read('output/source/source-0.brs')).not.toBe(before);
}, 30000);

it('sanity: restores declaration metadata across edits to an importer of constants, classes and callbacks', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', `export const width = 17;
    export interface Sized { size(): number }
    export class Dimensions implements Sized { size(): number { return width; } }
    export function measure(item: Sized): number { return item.size(); }
    export const callback = measure;`);
  write('barrel.ts', "export * from './other';");
  const main = (value: number) => `import { Dimensions, callback, width } from './barrel';
    export function count(): number { return callback(new Dimensions()) + width + ${value}; }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const second = run();
  expect(second.status, second.output).toBe(0);
  write('main.ts', main(3));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(second.output).toMatch(/Restored declaration metadata for [1-9]/);
  expect(verified.output).toMatch(/Restored declaration metadata for [1-9]/);
  expect(read('output/source/source-0.brs')).toContain(' + 17 + 3');
}, 30000);

it('sanity: prepares a restored class again when an earlier edit shifts its switch numbering', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', `export class Last {
    value(n: number): number { switch (n) { case 1: return 13; } return 15; }
  }`);
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', 'export function count(): number { let n = 3; switch (n) { case 0: return 5; } return 1; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 1 module');
  expect(verified.output).toContain('Reused 0 of 2 BrightScript modules');
  expect(verified.output).not.toContain('TS NODE already exists');
  expect(read('output/source/source-0.brs')).toContain('return 13');
}, 30000);

it('sanity: preserves static dispatch when the class lives in a cached module', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', 'export class Helper { static scale(n: number): number { return 2 * n; } }');
  const main = (value: number) => `import { Helper } from './other';
    export function count(): number { return Helper.scale(${value}); }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 1 module');
  expect(read('output/source/source-0.brs')).toContain('__hs_getStaticMember("Helper", "scale")(2)');
}, 30000);

it('sanity: reuses the parent module when its inherited constructor needs no parameters', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', 'export class Parent { constructor() {} }');
  const main = (value: number) => `import { Parent } from './other';
    export class Child extends Parent { count(): number { return ${value}; } }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 1 of 2 BrightScript modules');
  expect(read('output/source/source-0.brs')).not.toContain('REPLACE ME');
}, 30000);

it('sanity: restores enum values for an excluded platform declaration without emitting it', () => {
  const { write, read, run } = createModuleCacheProject();
  write('platform.ts', '// hs:exclude-from-platform roku\nexport enum Mode { Fast = 7 }');
  const main = (value: number) => `import { Mode } from './platform';
    export function count(): number { return Mode.Fast + ${value}; }`;
  write('main.ts', main(1));
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 2 modules');
  expect(read('output/source/source-0.brs')).toContain('7 + 2');
}, 30000);

it('sanity: invalidates cached literals when the constant inlining override changes', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', 'export const width = 42;');
  const main = (n: number) => `import { width } from './other';
    export function count(): number { return width + ${n}; }`;
  write('main.ts', main(1));
  vi.stubEnv('HS_DISABLE_CONST_INLINE', '1');
  const first = run();
  expect(first.status, first.output).toBe(0);
  expect(read('output/source/source-0.brs')).not.toContain('return 42 + 1');
  vi.stubEnv('HS_DISABLE_CONST_INLINE', '0');
  write('main.ts', main(2));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('return 42 + 2');
}, 30000);

it('sanity: refreshes dependent inferred signatures before reusing them on the next edit', () => {
  const { write, run } = createModuleCacheProject();
  write('middle.ts', "import { count } from './main'; export function display() { return count(); }");
  write('other.ts', "import { display } from './middle'; export function label() { return 'item=' + display(); }");
  write('main.ts', 'export function count() { return 1; }');
  const first = run();
  expect(first.status, first.output).toBe(0);
  write('main.ts', "export function count() { return 'text'; }");
  const changed = run();
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).toContain('Restored declaration metadata for 0 modules');
  write('middle.ts', "import { count } from './main'; export function display() { return count() + '!'; }");
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 2 of 3 BrightScript modules');
}, 30000);

it('sanity: restores local interfaces and type aliases in an unchanged module before emitting a dependent', () => {
  const { write, read, run } = createModuleCacheProject();
  write('main.ts', `export interface Sized { width: number }
    export class Size { get width(): number { return 42; } }
    export function area(n: number): number {
      type Unit = number;
      interface Dimensions { width: Unit }
      const box: Dimensions = { width: n };
      return box.width * n;
    }`);
  const use = (n: number) => `import { area, Sized } from './main';
    export function other(item: Sized): number { return item.width + area(${n}); }`;
  write('other.ts', use(2));
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  write('other.ts', use(3));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Restored declaration metadata for 1 module');
  expect(read('output/source/source-0.brs')).toContain('hs_read_interface_field(item, "width")');
}, 30000);
