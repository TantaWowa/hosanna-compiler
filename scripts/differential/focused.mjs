import { closureCases, make } from './cases.mjs';

const malformed = {
  initializer: 'const x: number = ;',
  objectKey: 'const obj = { : 4 };',
  objectValue: 'const obj = { n: };',
  property: 'return input?.;',
  method: 'return Math.(input);',
  nested: 'return Math.max(Math.abs(, input), 5);',
  defaultParam: 'function local(v = ) { return v; }',
  paramType: 'function local(v: ) { return v; }',
  arrowBlock: 'const f = (n: number) => { return n + ; };',
  arrowParam: 'const f = (...: number[]) => input;',
  generic: 'type Box = Array<,number>;',
  typeMember: 'interface Node { value: ; }',
  typeBound: 'type Box<T extends > = T;',
  union: 'type Value = number | ;',
  intersection: 'type Node = { id: number } & ;',
  destructure: 'const { n: } = { n: 2 };',
  binding: 'const { n = } = {};',
  rest: 'const [a, ...] = [1, 2];',
  spread: 'const items = [...];',
  bracket: 'return [1, 2, 3;',
  tuple: 'type Row = [id: , name: string];',
  binary: 'return input + * 3;',
  coalesce: 'return input ?? ;',
  unary: 'return !;',
  conditional: 'return input ? : 4;',
  assertion: 'return input as ;',
  satisfies: 'return input satisfies ;',
  regex: 'const pattern = /[a-z;',
  template: 'return `text ${}`;',
  switch: 'switch (input) { case : break; }',
  loop: 'for (let i = ; i < 1; i++) {}',
  of: 'for (const x of ) { return x; }',
  while: 'while () { break; }',
  branch: 'if () return input;',
  catch: 'try { return 1; } catch (e: ) { return 2; }',
  try: 'try { return 1; }',
  extends: 'class RecordValue extends Base<,> {}',
  member: 'class RecordValue { value = ; }',
  getter: 'class RecordValue { get value( { return 1; } }',
  multiple: 'let value = ;\n  if (input === ) return value;',
};

function* parserCases() {
  for (const [name, fragment] of Object.entries(malformed)) {
    const body = `export function probe(input: number) {\n  ${fragment}\n  return input;\n}`;
    const variants = {
      basic: body,
      unicode: ('/* 🎬 café */ ' + body).replaceAll('\n', '\r\n'),
      multiple: `export const broken: number = ;\n${body}\nconst also = [1, ...];`,
      cross: { 'main.ts': body, 'other.ts': 'export const other = ;\nexport const next = { n: };' },
    };
    for (const [context, src] of Object.entries(variants)) {
      yield make('parser', ['extra', name, context], src, {}, { expectedExit: 1 });
    }
  }
}

const restricted = {
  privateStatic: 'export class Holder { static #id = 1; }',
  privateAccessor: 'export class Holder { get #id() { return 1; } }',
  privateWrite: 'export class Holder { #id = 1; change() { this.#id++; } }',
  privateCall: 'export class Holder { #read() { return 2; } read() { return this.#read(); } }',
  privatePair: 'export class Holder { #a = 1; #b = 2; }',
  generatorReturn: 'export function* steps() { return 3; }',
  delegate: 'export function* steps() { yield* [1, 2]; }',
  generatorType: 'export function* items<T>(x: T) { yield x; }',
  generatorMethod: 'export class Holder { *items() { yield 1; } }',
  generatorAsync: 'export async function* items() { yield await 1; }',
  field: 'export class Holder { stored: Date; }',
  array: 'export function consume(xs: Date[]) { return xs.length; }',
  alias: 'export type Stamp = Date;',
  union: 'export type Stamp = string | Date;',
  parameter: 'export function consume(d: Date) { return d; }',
  optional: 'export function consume(d?: Date) { return d; }',
  signature: 'export interface Data { read(): Date; }',
  callback: 'export class Holder { read: (d: Date) => number; }',
  index: 'export interface Data { [key: string]: Date; }',
  readonly: 'export interface Data { readonly created: Date; }',
  generic: 'export type Data = Record<string, Date>;',
  cast: 'export function convert(n: number) { return n as unknown as Date; }',
  arithmetic: 'export function change(v: number) { return 1 + (v = 2); }',
  nested: 'export function change(v: number) { return Math.abs(v = 2); }',
  chained: 'export function change(v: number) { let a = 1; return a = v = 2; }',
  functionValue: 'export function read() { return Math.floor; }',
  multiple: 'export function read(n: number) { return [NaN, Math.random, n]; }',
  staticAsync: 'export class Holder { static async load() { return 1; } }',
  asyncExpression: 'export const load = async function () { return 1; };',
  asyncGenerator: 'export class Holder { async *load() { yield 1; } }',
  module: 'export namespace Ns { export function read() { return 1; } }',
  collision: 'export class RecordValue {}\nexport class recordValue {}',
};

function* restrictionCases() {
  for (const [name, text] of Object.entries(restricted)) {
    const source = text + '\nexport function probe(n: number) { return n + 1; }';
    const variants = {
      isolated: source,
      prior: `export const unsafeNumber = Infinity;\n${source}`,
      dependency: {
        'subject.ts': source,
        'main.ts': 'import { probe as read } from "./subject"; export function probe(n: number) { return read(n); }',
      },
      mixed: `${source}\nexport function later(x: any) { return x.value; }`,
    };
    for (const [context, files] of Object.entries(variants)) {
      yield make('syntax', ['extra', name, context], files, { transpileOptions: { enableAsyncAwait: true } },
        { probe: '$module.probe(7)' });
    }
  }
}

const scopes = {
  sibling: 'const a = () => n + 1; const b = () => n - 1; return a() + b();',
  defaults: 'const get = (v = n) => v + 2; return get();',
  shared: 'let x = n; const add = () => ++x; const read = () => x; add(); return read();',
  pair: 'let x = n; const a = () => x++; const b = () => --x; return a() + b();',
  inner: 'let x = n; { const x = 3; const f = () => x; return f(); }',
  alias: 'const f = () => n * 2; const g = f; return g();',
  curry: 'const add = (x: number) => (y: number) => x + y + n; return add(1)(2);',
  branches: 'let x = 1; if (n > 2) { let x = n; const f = () => x; return f(); } return x;',
  recursive: 'const sum = (x: number): number => x > 0 ? x + sum(x - 1) : n; return sum(3);',
  destructured: 'const r = { x: n }; const { x: y } = r; const f = () => y; return f();',
  object: 'const r = { x: n }; const inc = () => ++r.x; return inc() + r.x;',
  before: 'const get = () => n; n += 3; return get();',
  callback: 'const run = (get: () => number) => get(); return run(() => n * 2);',
  filter: 'return [n - 1, n, n + 1].filter(x => x >= n).length;',
  shadowed: 'const f = (n: number) => () => n + 1; const g = f(2); return g() + n;',
  sharedLoop: 'let v = n; for (const x of [1, 2]) { const add = () => x; v += add(); } return v;',
};

const control = {
  catch: ['try { throw "error"; } catch (e) { return n; }', 7],
  branch: ['try { if (n > 0) return n; throw "error"; } catch { return -1; }', 7],
  nested: ['try { try { throw "x"; } catch (e) { throw "y"; } } catch { return n + 1; }', 8],
  loop: ['let i = 0; while (i < n) { i++; if (i === 3) break; } return i;', 3],
  label: ['let v = 0; for (const x of [1, 2, 3]) { if (x === 2) continue; v += x; } return v;', 4],
  switch: ['switch (n) { case 0: return 1; case 7: return 2; default: return 3; }', 2],
  short: ['let v = 0; const add = () => ++v; if (n === 0 && add()) return -1; return v;', 0],
  early: ['for (let i = 0; i < n; i++) { if (i > 1) return i; } return 0;', 2],
};

function* controlCases() {
  for (const [name, [body, answer]] of Object.entries(control)) {
    for (const [kind, text] of Object.entries({
      module: `export function probe(n: number) { ${body} }`,
      method: `export class Job { run(n: number) { ${body} } } export function probe(n: number) { return new Job().run(n); }`,
      inner: `export function probe(n: number) { const read = () => { ${body} }; return read(); }`,
      async: `export async function loadValue(n: number) { await n; ${body} }`,
    })) {
      const async = kind === 'async';
      yield make(async ? 'async' : 'control', ['flow', name, kind], text, { transpileOptions: { enableAsyncAwait: true } },
        { resultIfAccepted: async ? ['fulfilled', answer, null] : answer });
    }
  }
}

const unions = {
  discriminant: ['{ kind: "a", n: number } | { kind: "b", n: string }', 'x.kind === "a"', 'x.n + 1', '{ kind: "a", n: 7 }'],
  primitive: ['string | number', 'typeof x === "number"', 'x + 1', '7'],
  text: ['number | string', 'typeof x === "string"', 'x.length', '"hello"'],
  array: ['number[] | string', 'Array.isArray(x)', 'x[0]', '[7]'],
  optional: ['number | undefined', 'x !== undefined', 'x * 2', '7'],
  predicate: ['{ id: number } | string', 'typeof x !== "string"', 'x.id', '{ id: 7 }'],
  nullable: ['string | undefined', 'x !== undefined', 'x.toUpperCase()', '"yes"'],
  tuple: ['[number, string] | number', 'typeof x !== "number"', 'x[0]', '[7, "a"]'],
  three: ['string | number | boolean', 'typeof x === "boolean"', 'x ? 2 : 1', 'true'],
  literal: ['"yes" | "no" | 0', 'x === "yes"', 'x.length', '"yes"'],
};

function* unionCases() {
  for (const [name, [type, guard, use, arg]] of Object.entries(unions)) {
    const variants = {
      guard: `if (${guard}) return ${use};`,
      else: `if (!(${guard})) return; else return ${use};`,
      alias: `const ok = ${guard}; if (ok) return ${use};`,
      reuse: `if (${guard}) { const read = () => ${use}; return read(); }`,
      outside: `if (${guard}) return; return ${use};`,
      invalidated: `if (${guard}) { x = y; return ${use}; }`,
    };
    for (const [context, body] of Object.entries(variants)) {
      const text = `export function probe(x: ${type}, y: ${type}) { ${body} }`;
      yield make('union', [name, context], text, {}, { probe: `$module.probe(${arg}, ${arg})` });
    }
  }
}

const dependency = 'export const value = 2; export function read(n: number) { return n + value; }';

function* resolutionCases() {
  for (const [kind, [bridge, name]] of Object.entries({
    named: ['export { read } from "./data";', 'read'],
    aliased: ['export { read as load } from "./data";', 'load'],
    all: ['export * from "./data";', 'read'],
    indirect: ['import { read as r } from "./data"; export function load(n: number) { return r(n); }', 'load'],
    default: ['import read from "./data"; export { read };', 'read'],
    unknown: ['export { missing } from "./data";', 'missing'],
    unresolved: ['export { read } from "./missing";', 'read'],
    unused: ['import "./missing"; export function read(n: number) { return n; }', 'read'],
    wrongType: ['import { read } from "./data"; export function load(n: number) { return read("bad"); }', 'load'],
    namespace: ['import * as data from "./data"; export function load(n: number) { return data.read(n); }', 'load'],
    typeOnly: ['import type { read } from "./data"; export function load(n: number) { return read(n); }', 'load'],
    circular: ['import { read } from "./data"; import type { Id } from "./main"; export function load(n: Id) { return read(n); }', 'load'],
  })) {
    for (const sourceMode of ['individual', 'bundle']) {
      for (const entry of ['direct', 'closure']) {
        const body = entry === 'direct' ? 'return get(n);' : 'const r = () => get(n); return r();';
        yield make('modules', ['resolution', kind, entry, sourceMode], {
          'main.ts': `import { ${name} as get } from "./bridge";\nexport type Id = number;\nexport function probe(n: number) { ${body} }`,
          'bridge.ts': bridge,
          'data.ts': dependency,
        }, { sourceGenerationOptions: { sourceMode } });
      }
    }
  }
}

export function* additionalFocused() {
  yield* parserCases();
  yield* restrictionCases();
  yield* closureCases(scopes);
  yield* unionCases();
  yield* controlCases();
  yield* resolutionCases();
}
