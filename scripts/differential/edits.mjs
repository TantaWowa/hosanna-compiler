import { make } from './cases.mjs';

const edits = {
  annotation: ['const v: string = n; return v;', 'const v: number = n; return v;', 7],
  narrowing: ['const v: unknown = n; return v + 1;', 'const v: unknown = n; return typeof v === "number" ? v + 1 : 0;', 8],
  readonly: ['const v = n; v++; return v;', 'let v = n; v++; return v;', 8],
  property: ['const v = { n }; return v.x;', 'const v = { n }; return v.n;', 7],
  alias: ['const v = { n }; const { x } = v; return x;', 'const v = { n }; const { n: x } = v; return x;', 7],
  tuple: ['const v: [number] = [n]; return v[1];', 'const v: [number] = [n]; return v[0];', 7],
  signature: ['return Math.floor();', 'return Math.floor(n);', 7],
  argument: ['return Math.floor("n");', 'return Math.floor(n + 1);', 8],
  argumentCount: ['return Math.abs(n, 1);', 'return Math.abs(n);', 7],
  unresolved: ['return unknownName + n;', 'const knownName = 3; return knownName + n;', 10],
  returnType: ['return "bad";', 'return n;', 7],
  compare: ['return n === "7" ? 1 : 0;', 'return n === 7 ? 1 : 0;', 1],
  operator: ['return "text" - n;', 'return 10 - n;', 3],
  array: ['const xs: number[] = [n, "x"]; return xs[0];', 'const xs: number[] = [n, 3]; return xs[0];', 7],
  call: ['return n();', 'return n + 3;', 10],
  duplicate: ['const v = n; const v = n; return v;', 'const v = n; const w = v; return w;', 7],
  before: ['const a = b; const b = n; return a;', 'const b = n; const a = b; return a;', 7],
  missing: ['const v: { n: number } = {}; return v.n;', 'const v: { n: number } = { n }; return v.n;', 7],
  callback: ['return [n].map((x: string) => x.length)[0];', 'return [n].map(x => x + 1)[0];', 8],
  destructure: ['const { x } = { n }; return x;', 'const { x } = { x: n }; return x;', 7],
  unsafe: ['const row: any = { n }; return row.n;', 'const row = { n }; return row.n;', 7],
  index: ['let row: any = [n]; return row[0];', 'let row: number[] = [n]; return row[0];', 7],
  invocation: ['const f: any = () => n; return f();', 'const f = () => n; return f();', 7],
  arithmetic: ['const v: any = n; return v * 2;', 'const v: number = n; return v * 2;', 14],
  date: ['const d: Date = undefined; return n;', 'const d: number = n; return d;', 7],
  native: ['return [n].at(0);', 'return [n][0];', 7],
  multiple: ['const f: any = n; f.x; f.y; return n;', 'const f = { x: n, y: n }; return f.x + f.y;', 14],
  warning: ['const v: any = n >>> 1; return v.x;', 'const v = n >>> 1; return v;', 3],
  mixed: ['const x: string = n; return x - n;', 'const x: number = n; return x - n;', 0],
  suppression: ['const row: any = { n };\n// hs:disable-next-line HS-1032\nreturn row.n;', 'const row: { n: number } = { n };\nreturn row.n;', 7],
};

const owners = {
  direct: body => `export function probe(n: number): number { ${body} }`,
  class: body => `export class Task { run(n: number): number { ${body} } }
export function probe(n: number) { return new Task().run(n); }`,
  closure: body => `export function probe(n: number) { const read = (): number => { ${body} }; return read(); }`,
  imported: body => `import { transform } from "./helper";
export function probe(input: number): number { const n = transform(input); ${body} }`,
};

export function* editCases() {
  for (const [name, [broken, repaired, repairedExpected]] of Object.entries(edits)) {
    for (const [owner, wrap] of Object.entries(owners)) {
      for (const sourceMode of ['bundle', 'individual']) {
        const files = {
          'main.ts': wrap('return n + 2;'),
          'caller.ts': 'import { probe } from "./main"; export function fromCaller() { return probe(7); }',
          'helper.ts': 'export function transform(n: number) { return n; }',
        };
        yield make('recovery', ['edit', name, owner, sourceMode], files, { sourceGenerationOptions: { sourceMode } }, {
          edited: wrap('const next = n + 4; return next;'),
          broken: wrap(broken),
          repaired: wrap(repaired),
          expected: 9,
          editedExpected: 11,
          repairedExpected,
        });
      }
    }
  }
}
