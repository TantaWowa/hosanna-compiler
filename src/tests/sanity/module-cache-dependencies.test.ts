import { expect, it } from 'vitest';
import { createModuleCacheProject } from './module-cache-project.js';

it('sanity: reuses an unchanged module across CLI processes when an explicitly typed body changes', () => {
  const { write, read, run } = createModuleCacheProject();
  expect(run().status).toBe(0);
  write('main.ts', 'export function count(): number {\n  return 200 + 3;\n}');
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(edited.output).toContain('Reused 1 of 2 BrightScript modules');
  const code = read('output/source/source-0.brs');
  const map = read('output/source/source-0.brs.map');
  expect(code).toContain('return 200');
  expect(code).toContain('module.other = function');
  const forced = run('dist/cli.js', '--forceRebuild');
  expect(forced.status, forced.output).toBe(0);
  expect(forced.output).not.toContain('Reused 1 of');
  expect(read('output/source/source-0.brs')).toEqual(code);
  expect(read('output/source/source-0.brs.map')).toEqual(map);
}, 30000);

it.each(['base', 'derived'])('sanity: keeps inherited constructor parameters and positions after a %s edit', edited => {
  const { write, read, run } = createModuleCacheProject();
  const base = (value: string) => `export class Base {
    size(): number { return ${value}; }
    constructor(public n: number = 10) {}
  }`;
  const derived = (value: string) => `import { Base } from './main';
    export class Derived extends Base { width(): number { return ${value}; } }`;
  write('main.ts', base('1'));
  write('other.ts', derived('2'));
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  if (edited === 'base') write('main.ts', base('12 +\n 13'));
  else write('other.ts', derived('25'));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(read('output/source/source-0.brs')).not.toContain('REPLACE ME');
}, 30000);

it('sanity: skips unchanged function bodies while preserving diagnostics and later temporary names', () => {
  const { write, read, run } = createModuleCacheProject();
  write('alpha.ts', 'export function firstValue(xs: number[]): number { return xs[0] ?? 0; }');
  write('other.ts', 'export function last(xs: number[]): number { return xs[1] ?? 1; }');
  write('warning.ts', 'export function get(value: any): string { return value.text; }');
  const config = JSON.parse(read('hsconfig.json'));
  config.diagnosticSeverityOverrides = { 'HS-1163': 'warn' };
  write('hsconfig.json', JSON.stringify(config));
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  write('main.ts', 'export function count(): number { let n = 0; switch (n) { case 0: return 2; } return 3; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toMatch(/Skipped body analysis for [1-9]/);
  expect(verified.output).toContain('HS-1163');
  expect(verified.output).toContain('Verified 6 outputs and 1 diagnostics');
}, 30000);

it('sanity: regenerates a private Map loop when a different module starts exposing the Map', () => {
  const { write, read, run } = createModuleCacheProject();
  write('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2020', noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  write('other.ts', `export class Store {
    private items = new Map<number, number>();
    read(): number {
      let sum = 0;
      for (const item of this.items.values()) sum += item;
      return sum;
    }
  }`);
  const user = (body: string) => `import { Store } from './other';
    export function read(store: Store): number { ${body} return store.read(); }`;
  write('main.ts', user(''));
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('valuesArray()');
  write('main.ts', user("const alias = store['items']; alias.values = alias.keys;"));
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('hs_iterable_toArray(');
  write('alpha.ts', 'export function offset(): number { return 1; }');
  expect(run().status).toBe(0);
  write('alpha.ts', 'export function offset(): number { return 2; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 1 of 3 BrightScript modules');
}, 30000);

it('sanity: reuses structural interface reads until a getter or its type changes', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', `export interface Size { width: number }
    export class Dimensions { get width(): number { return 3; } }`);
  const main = (scale: number) => `import { Size } from './other';
    export function measure(size: Size): number { return size.width * ${scale}; }`;
  write('main.ts', main(2));
  expect(run().status).toBe(0);
  write('main.ts', main(4));
  const edited = run();
  expect(edited.status, edited.output).toBe(0);
  expect(edited.output).toContain('Reused 1 structural interface read');
  expect(read('output/source/source-0.brs')).toContain('hs_read_interface_field(size, "width")');
  write('other.ts', `export interface Size { width: number }
    export class Dimensions { get width(): string { return 'a'; } }`);
  const changed = run('scripts/verify-incremental.mjs');
  expect(changed.status, changed.output).toBe(0);
  expect(changed.output).not.toContain('Reused 1 structural interface read');
  expect(read('output/source/source-0.brs')).not.toContain('hs_read_interface_field(size, "width")');
}, 30000);

it('sanity: distinguishes inherited, missing and incompatible fields when matching structural getters', () => {
  const { write, read, run } = createModuleCacheProject();
  write('other.ts', `export interface Bounds { origin?: [number, number]; width: number }
    export interface Labeled extends Bounds { label: string }
    export interface Named extends Bounds { name: string }
    export class Base { name = 'box'; }
    export class Panel extends Base {
      get width(): number { return 5; }
    }
    export class Label {
      label = 'label';
      origin: number[] = [1, 2];
      get width(): number { return 4; }
    }`);
  write('main.ts', `import { Labeled, Named } from './other';
    export function measure(a: Labeled, b: Named): number { return a.width + b.width; }`);
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  const code = () => read('output/source/source-0.brs');
  expect(code()).not.toContain('hs_read_interface_field(a, "width")');
  expect(code()).toContain('hs_read_interface_field(b, "width")');
  write('other.ts', read('other.ts').replace('origin: number[]', 'origin: [number, number]'));
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(code()).toContain('hs_read_interface_field(a, "width")');
  expect(code()).toContain('hs_read_interface_field(b, "width")');
}, 30000);

it('sanity: preserves shared Map escape information when one of two consumers stops exposing an instance', () => {
  const { write, read, run } = createModuleCacheProject();
  write('tsconfig.json', JSON.stringify({ compilerOptions: { target: 'ES2020', noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  write('store.ts', `export class Store {
    private items = new Map<number, number>();
    read(): number {
      let sum = 0;
      for (const item of this.items.values()) sum += item;
      return sum;
    }
  }`);
  const consumer = (exposed: boolean) => `import { Store } from './store';
    export function useStore(store: Store): number {
      ${exposed ? "const exposedItems = store['items'];" : ''}
      return store.read();
    }`;
  write('main.ts', consumer(true));
  write('other.ts', consumer(true));
  const clean = run();
  expect(clean.status, clean.output).toBe(0);
  write('main.ts', consumer(false));
  const edit = run('scripts/verify-incremental.mjs');
  expect(edit.status, edit.output).toBe(0);
  expect(edit.output).toContain('Reused 1 of 3 BrightScript modules');
  expect(read('output/source/source-0.brs')).toContain('hs_iterable_toArray(');
  write('other.ts', consumer(false));
  const last = run('scripts/verify-incremental.mjs');
  expect(last.status, last.output).toBe(0);
  expect(read('output/source/source-0.brs')).toContain('valuesArray()');
}, 30000);

it('sanity: invalidates shared closure assignments that can alter calls in another module', () => {
  const { write, run } = createModuleCacheProject();
  write('main.ts', 'export let callback: () => number; export function set(): void {}');
  write('other.ts', "import { callback } from './main'; export function call(): number { return callback(); }");
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  write('main.ts', 'export let callback: () => number; export function set(): void { callback = () => 100; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).not.toContain('Reused 1 of 2 BrightScript modules');
}, 30000);

it('sanity: reuses a parent constructor when the files inheriting it are unchanged', () => {
  const { write, read, run } = createModuleCacheProject();
  write('base.ts', 'export class Base { constructor(public value: number = 42) {} }');
  write('other.ts', "import { Base } from './base'; export class Derived extends Base {}");
  expect(run().status).toBe(0);
  write('main.ts', 'export function count(): number { return 7; }');
  const verified = run('scripts/verify-incremental.mjs');
  expect(verified.status, verified.output).toBe(0);
  expect(verified.output).toContain('Reused 2 of 3 BrightScript modules');
  expect(read('output/source/source-0.brs')).not.toContain('REPLACE ME');
}, 30000);
