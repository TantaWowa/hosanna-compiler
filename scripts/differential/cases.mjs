const unsafe = {
  property: 'x.value;',
  update: 'x.count++;',
  index: 'x["label"];',
  method: 'x.update();',
  'optional-call': 'x?.();',
  chain: 'x?.rows[0].read();',
  'cast-result': '(x.row as { id: number }).id;',
  'typed-assignment': 'const id: number = x.id;',
  'array-key': 'const list = [1, 2]; list[x];',
  invocation: 'x(1);',
  addition: 'x + 1;',
  ordering: '1 < x;',
  bits: 'x & 255;',
  compound: 'x *= 2;',
  increment: 'x++;',
  unary: '-x;',
  array: 'const rows = [...x];',
  object: 'const copy = { ...x };',
  construct: 'new x();',
  iterate: 'for (const item of x) { if (!item) break; }',
  destructure: 'const { name } = x;',
  computed: 'const table = { [x]: 1 };',
  write: 'x["name"] = "Ada";',
  nested: 'const fn = () => x.get(); fn();',
};

const origins = {
  explicit: ['x: any', ''],
  implicit: ['x', ''],
  alias: ['value: any', 'let x = value;'],
  field: ['data: { value: any }', 'let x = data.value;'],
  element: ['items: any[]', 'let x = items[0];'],
  callback: ['read: () => any', 'let x = read();'],
  generic: ['input: any', 'let x = identity(input);', 'function identity<T>(v: T): T { return v; }\n'],
  cast: ['raw: unknown', 'let x = raw as any;'],
};

const guards = {
  text: ['typeof x === "string"', 'x.toUpperCase()'],
  number: ['typeof x === "number"', 'x + 1'],
  array: ['Array.isArray(x)', 'x.push(1)'],
  typed: ['isUser(x)', 'x.id'],
  callback: ['callable(x)', 'x()'],
  compound: ['typeof x === "string" && x.length > 0', 'x.trim()'],
  object: ['typeof x === "object" && x !== undefined', 'x.id'],
  union: ['typeof x === "string" || Array.isArray(x)', 'x.length'],
  truthy: ['!!x', 'x.name'],
  defined: ['x !== undefined', 'x[0]'],
  negative: ['typeof x !== "boolean"', 'x * 3'],
  other: ['typeof y === "number"', 'x - 1'],
};

const directives = {
  next: '// hs:disable-next-line HS-1163',
  wildcard: '// hs:disable-next-line',
  wrong: '// hs:disable-next-line HS-1032',
  lower: '// hs:disable-next-line hs-1163',
  list: '// hs:disable-next-line HS-1032, HS-1163',
  rule: '// hs:disable-next-line no-unsafe-any-operation',
  lint: '// eslint-disable-next-line @hosanna-eslint/no-unsafe-any-operation',
  block: '/* hs:disable HS-1163 */',
  enum: '// hs:disable UnsafeAnyOperation',
  all: '// hs:disable *',
  multiline: '/*\n * hs:disable HS-1163\n */',
  platform: '// hs:exclude-from-platform roku',
};

const warnings = {
  shifted: ['HS-1119', 'return n >>> 1;'],
  mask: ['HS-1126', 'return n & 7;'],
  xor: ['HS-1126', 'return n ^ 3;'],
  now: ['HS-1099', 'return Date.now();'],
  date: ['HS-1099', 'return new Date(n);'],
  satisfies: ['HS-1132', 'return n satisfies number;'],
  symbol: ['HS-1117', 'return Symbol("key");'],
  weak: ['HS-1128', 'return new WeakMap<object, number>();'],
  logical: ['HS-1127', 'n ||= 1; return n;'],
  coalesce: ['HS-1127', 'n ??= 2; return n;'],
  not: ['HS-1126', 'return ~n;'],
  promise: ['HS-1100', 'return Promise.resolve(n);'],
};

const compilerErrors = {
  any: 'x.value;',
  nan: 'const value = NaN;',
  infinity: 'const value = Infinity;',
  date: 'const value: Date = undefined;',
  api: 'Object.is(1, 2);',
  array: '[1, 2].at(0);',
  string: 'String.fromCharCode(65);',
  private: 'return class { #key = 3; };',
};

const typeErrors = {
  assignment: 'const bad: string = 42;',
  unknown: 'missingName();',
  property: 'const row = { id: 1 }; row.bad;',
  argument: 'Math.floor("wrong");',
  arity: 'Math.abs();',
  operator: 'const value = "x" * 2;',
  immutable: 'const age = 1; age = 2;',
  index: 'const pair: [number] = [1]; pair[2];',
};

const malformed = {
  init: 'const id = ;',
  quote: 'const label = "missing;',
  comma: 'const record = { one: 1 two: 2 };',
  dot: 'const result = input.;',
  args: 'Math.floor(, 2);',
  arrow: 'const next = (n: number) => ;',
  guarded: 'if (input > ) return 1;',
  type: 'let n: = 3;',
  ternary: 'return input ? 1 : ;',
  tuple: 'const [first, = [1];',
  bracket: 'const value = input[0;',
  group: 'return (input + 1;',
};

const restricted = {
  private: 'export class Holder { #id = 1; }',
  method: 'export class Holder { #read() { return 1; } }',
  generator: 'export function* numbers() { yield 1; yield 2; }',
  namespace: 'export namespace Values { export const x = 1; }',
  tuple: 'export type Pair = [Date, string];',
  type: 'export type Key = keyof Date;',
  signature: 'export function check(fn: (x: Date) => Date) { return fn; }',
  constraint: 'export class Entry<T extends Date> { value: T; }',
  loop: 'export function read(xs: number[]) { for (const k in xs) return k; }',
  computed: 'export function read(k: string) { return { [k]: 7 }; }',
  iife: 'export function read() { return (() => 7)(); }',
  assignment: 'export function read(n: number) { return (n = 3) + n; }',
  object: 'export function read(n: number) { return Object.is(n, 3); }',
  native: 'export function read() { return Math.random; }',
  number: 'export function read() { return Number.EPSILON; }',
  unsafe: 'export function read() { return 9007199254740992; }',
  void: 'export function read(x: number) { void x; return x; }',
  regex: 'export function read(s: string) { return /abc/y.test(s); }',
  json: 'export function read(n: number) { return JSON.stringify(n, undefined, 4); }',
  order: 'export function read() { const get = () => v; let v = 2; return get(); }',
  callable: 'export function read() { const data = { read() { return 1; } }; return data.read(); }',
  language: 'export function read(s: string) { return s.localeCompare("a"); }',
  array: 'export function read(xs: number[]) { return xs.at(-1); }',
  string: 'export function read() { return String.fromCharCode(65); }',
};

function* diagnostics() {
  for (const [operation, body] of Object.entries(unsafe)) {
    for (const [origin, [args, init, prefix = '']] of Object.entries(origins)) {
      yield make('unsafe', [operation, origin], `${prefix}export function probe(${args}) {\n  ${init}\n  ${body}\n}`);
    }
  }
  for (const [guard, [test, use]] of Object.entries(guards)) {
    const contexts = {
      branch: `if (${test}) return ${use};`,
      exit: `if (!(${test})) return; return ${use};`,
      invalidated: `if (${test}) { x = y; return ${use}; }`,
      outside: `if (${test}) { ${use}; } return ${use};`,
      alternate: `if (${test}) return; else return ${use};`,
      closure: `if (${test}) { const get = () => ${use}; return get(); }`,
      alias: `const ok = ${test}; if (ok) return ${use};`,
      conditional: `return ${test} ? ${use} : undefined;`,
    };
    for (const [scope, body] of Object.entries(contexts)) {
      for (const type of ['any', 'unknown']) {
        yield make('narrowing', [guard, scope, type], [
          'function isUser(v: unknown): v is { id: number } { return !!v; }',
          'function callable(v: unknown): v is () => number { return typeof v === "function"; }',
          `export function probe(x: ${type}, y: any) { ${body} }`,
        ].join('\n'));
      }
    }
  }
  for (const [kind, directive] of Object.entries(directives)) {
    for (const [op, body] of Object.entries(unsafe).slice(0, 8)) {
      for (const bounded of [false, true]) {
        const tail = bounded ? ['x.inside();', '// hs:enable *', 'x.after();'] : [];
        const lines = ['export function probe(x: any) {', directive, body, ...tail, '}'];
        yield make('suppression', [kind, op, bounded ? 'bounded' : 'single'], lines.join(bounded ? '\r\n' : '\n'));
      }
    }
  }
  for (const [key, [code, body]] of Object.entries(warnings)) {
    const settings = {
      default: {},
      promote: { diagnosticSeverityOverrides: { [code]: 'error' } },
      info: { diagnosticSeverityOverrides: { [code]: 'info' }, diagnosticLevel: 'info' },
      hint: { diagnosticSeverityOverrides: { [code]: 'hint' }, diagnosticLevel: 'hint' },
      hide: { diagnosticLevel: 'error' },
      exclude: { diagnosticExcludePaths: ['main.ts'] },
      filter: { diagnosticFilters: [{ src: '*.ts', codes: [code] }] },
      unrelated: { diagnosticFilters: [{ src: 'other.ts', codes: [code] }] },
    };
    for (const [policy, config] of Object.entries(settings)) {
      for (const mixed of [false, true]) {
        const main = `export function probe(n: number) {\n  ${body}\n}`;
        const files = mixed ? { 'main.ts': main, 'other.ts': 'export function other(v: any) { return v.unsafe; }' } : main;
        yield make('severity', [key, policy, mixed ? 'mixed' : 'single'], files, config);
      }
    }
  }
  for (const [group, snippets] of Object.entries({ 'hs-order': compilerErrors, 'ts-order': typeErrors })) {
    const fn = (name, body) => `export function ${name}(x: any) {\n  ${body}\n}`;
    for (const [a, first] of Object.entries(snippets)) {
      for (const [b, second] of Object.entries(snippets)) {
        const pair = [fn('first', first), fn('second', second)];
        yield make(group, [a, b, 'adjacent'], pair.join('\n'));
        yield make(group, [a, b, 'across'], { 'z.ts': pair[0], 'a.ts': pair[1] }, { files: ['z.ts', 'a.ts', 'probe.xml'] });
        yield make(group, [a, b, 'repeats'], [...pair, fn('third', first), fn('fourth', first)].join('\r\n'));
      }
    }
  }
  for (const [kind, fragment] of Object.entries(malformed)) {
    const source = `export function malformedInput(input: number) {\n  ${fragment}\n  return input;\n}`;
    yield make('parser', [kind, 'alone'], source);
    yield make('parser', [kind, 'unicode'], '// Café 🧪\r\n' + source.replaceAll('\n', '\r\n'));
    yield make('parser', [kind, 'before'], `export const id: string = 3;\n${source}`);
    yield make('parser', [kind, 'after'], { 'main.ts': source, 'other.ts': 'export const id: string = 3;' });
  }
  for (const [kind, source] of Object.entries(restricted)) {
    yield make('syntax', [kind, 'alone'], source);
    yield make('syntax', [kind, 'prior'], `export const prior = 3 >>> 1;\n${source}`);
    yield make('syntax', [kind, 'later'], `${source}\nexport function later(v: any) { return v.missing; }`);
    yield make('syntax', [kind, 'async'], source, { transpileOptions: { enableAsyncAwait: true } });
  }
}

const awaits = {
  direct: 'return await n;',
  bound: 'const v = await n; return v;',
  assign: 'let value = 0; value = await n; return value;',
  sum: 'return (await n) + 1;',
  chain: 'const a = await n; const b = await (a + 1); return b;',
  callback: 'const read = async () => await n; return await read();',
  branch: 'if (n > 0) return await n; return 0;',
  test: 'if ((await n) === 1) return 1; return 0;',
  ternary: 'return n > 0 ? await n : 0;',
  logical: 'return n && (await n);',
  loop: 'for (let i = 0; i < n; i++) { await i; } return n;',
  forOf: 'for (const i of [n]) { await i; } return n;',
  while: 'while (n > 0) { n = await (n - 1); } return n;',
  switch: 'switch (n) { case 1: return await n; default: return 0; }',
  catch: 'try { return await n; } catch (e) { return -1; }',
  finally: 'try { return n; } finally { await n; }',
  multi: 'const x = await n, y = 2; return x + y;',
  object: 'return { n: await n };',
  destructure: 'const { id } = await { id: n }; return id;',
  array: 'return [await n, await (n + 1)];',
  spread: 'return [...[1], await n];',
  call: 'return Math.abs(await n);',
  promise: 'return await Promise.resolve(n);',
  expression: 'await n; return n;',
};

const closures = {
  local: 'const read = () => n + 1; return read();',
  shadow: 'const read = (n: number) => n + 1; return read(n);',
  mutate: 'let total = n; const add = () => ++total; return add() + add();',
  capture: 'const read = () => next; const next = n + 1; return read();',
  nested: 'const outer = (v: number) => () => n + v; const read = outer(2); return read();',
  iife: 'return ((x: number) => n + x)(2);',
  block: 'let total = n; { const step = 2; const add = () => { total += step; }; add(); } return total;',
  map: 'const values = [1, 2]; return values.map(x => x + n)[0];',
  reduce: 'return [n, 2].reduce((a, b) => a + b, 0);',
  loop: 'const rows: (() => number)[] = []; for (let i = 0; i < 2; i++) rows.push(() => i + n); return rows[0]();',
  rest: 'const read = (...xs: number[]) => xs[0] + n; return read(2);',
  named: 'function read() { return n; } return read();',
};

const imports = {
  function: ['export function add(n: number) { return n + 2; }', 'add', 'add(n)'],
  alias: ['export const delta = 2;', 'delta as step', 'n + step'],
  value: ['export const delta = 3;', 'delta', 'delta + n'],
  enum: ['export enum Offset { step = 2 }', 'Offset', 'n + Offset.step'],
  typed: ['export type Value = number;', 'type Value', 'n as Value'],
  shape: ['export interface Row { id: number }', 'type Row', '({ id: n } as Row).id'],
  factory: ['export class Item { constructor(public id: number) {} }', 'Item', 'new Item(n).id'],
  generic: ['export function id<T>(value: T): T { return value; }', 'id', 'id(n)'],
  callback: ['export const add = (x: number) => x + 1;', 'add', 'add(n)'],
  unsafe: ['export function read(x: any) { return x.value; }', 'read', 'read({ value: n })'],
  invalid: ['export const delta: number = "bad";', 'delta', 'n + delta'],
  missing: ['export const delta = 2;', 'absent', 'n + absent'],
};

function* semantics() {
  for (const [kind, body] of Object.entries(awaits)) {
    const owners = {
      module: `export async function loadValue(n: number) { ${body} }`,
      method: `export class Task { async loadValue(n: number) { ${body} } }`,
      static: `export class Job { static async loadValue(n: number) { ${body} } }`,
      arrow: `export const loadValue = async (n: number) => { ${body} };`,
    };
    for (const [owner, text] of Object.entries(owners)) {
      for (const enableAsyncAwait of [false, true]) {
        yield make('async', [kind, owner, enableAsyncAwait], text, { transpileOptions: { enableAsyncAwait } });
      }
    }
  }
  yield* closureCases(closures);
  for (const [kind, [declaration, imported, expression]] of Object.entries(imports)) {
    const wrappers = {
      module: `export function probe(n: number) { return ${expression}; }`,
      arrow: `export const probe = (n: number) => ${expression};`,
      method: `export class Receiver { probe(n: number) { return ${expression}; } }`,
      closure: `export function probe(n: number) { const read = () => ${expression}; return read(); }`,
    };
    for (const [owner, text] of Object.entries(wrappers)) {
      for (const file of ['data', 'two-parts', 'café', 'Thing2']) {
        yield make('modules', [kind, owner, file], {
          'main.ts': `import { ${imported} } from "./${file}";\n${text}`,
          [file + '.ts']: declaration,
        });
      }
    }
  }
}

export function* closureCases(samples) {
  for (const [kind, body] of Object.entries(samples)) {
    const owners = {
      module: `export function probe(n: number) { ${body} }`,
      method: `export class Holder { probe(n: number) { ${body} } }`,
      arrow: `export const probe = (n: number) => { ${body} };`,
      optional: `export function probe(n = 7) { ${body} }`,
      local: `export function probe(input: number) { let n = input; ${body} }`,
      parameter: `export function probe({ n }: { n: number }) { ${body} }`,
      reserved: `export function probe(sub: number) { const n = sub; ${body} }`,
      plain: `// hs:no-module\nfunction probe(n: number) { ${body} }`,
    };
    for (const [owner, text] of Object.entries(owners)) {
      for (const sourceMode of ['individual', 'bundle']) {
        yield make('closures', [kind, owner, sourceMode], text, { sourceGenerationOptions: { sourceMode } });
      }
    }
  }
}

const expressions = {
  literal: 'n + 2',
  conditional: 'n > 0 ? n : -n',
  coalesce: '({ n } as { n?: number }).n ?? 0',
  array: '[n, 2][0]',
  nested: 'Math.floor((n + 1) / 2)',
  object: '({ Id: n, title: "x" }).Id',
  exponent: 'n ** 2',
  remainder: 'n % 3',
  arrow: '[n].map(x => x + 1)[0]',
  shift: '(n >>> 3) & 7',
  template: '`n=${n}`',
  logical: 'n && n + 1',
};

const literals = [
  'café', 'cafe\\u0301', '📺', 'नमस्ते', '東京', 'مرحبا',
  '🙂‍↔️', '🧪//', 'x\\uFEFFy', 'a\\u2028b', 'tab\\t', 'quote\\"',
];

function* locations() {
  for (const [kind, expression] of Object.entries(expressions)) {
    const body = `export function probe(n: number) {\n  return ${expression};\n}`;
    const formats = {
      lf: body,
      crlf: ('// line one\n' + body).replaceAll('\n', '\r\n'),
      offset: '/* 🧪 */ ' + body,
      tab: body.replace('  return', '\treturn'),
    };
    const options = {
      bundle: {},
      compact: { transpileOptions: { indent: false } },
      individual: { sourceGenerationOptions: { sourceMode: 'individual' } },
      comments: { transpileOptions: { includeComments: true, enableAsyncAwait: true } },
    };
    for (const [style, text] of Object.entries(formats)) {
      for (const [format, config] of Object.entries(options)) {
        yield make('maps', [kind, style, format], text, config);
      }
    }
    const bom = '\uFEFF';
    yield make('bom', [kind, 'initial'], bom + body);
    yield make('bom', [kind, 'header'], bom + '// header\r\n' + body.replaceAll('\n', '\r\n'));
    yield make('bom', [kind, 'second'], { 'main.ts': body, 'other.ts': bom + '// header\nexport const d: Date = undefined;' });
    yield make('bom', [kind, 'typed'], bom + '// 🧪\n' + body.replace('(n: number)', '(n: number): Date'));
  }
  for (const [index, literal] of literals.entries()) {
    const contexts = {
      string: `return "${literal}";`,
      value: `const text = "${literal}"; return text + n;`,
      unsafe: `const text = "${literal}"; return x[text];`,
      error: `const text = "${literal}"; const invalid: number = text; return invalid;`,
    };
    for (const [context, body] of Object.entries(contexts)) {
      const fn = `export function probe(n: number, x: any) {\n  ${body}\n}`;
      const formats = {
        plain: fn,
        astral: fn.replace('  ', '  /* 😀 */ '),
        crlf: ('// ' + literal + '\n' + fn).replaceAll('\n', '\r\n'),
        indented: fn.replace('  ', '\t\t'),
      };
      for (const [format, text] of Object.entries(formats)) {
        const value = JSON.parse('"' + literal + '"') + (context === 'value' ? '7' : '');
        const options = ['string', 'value'].includes(context) ? { expected: Buffer.from(value).toString('base64') } : {};
        yield make('unicode', [index, context, format], text, {}, options);
      }
    }
  }
}

function* executable() {
  const formulas = [
    ['n + 5', 12], ['n * 4', 28], ['n % 3', 1], ['n - 9', -2],
    ['n > 3 ? n : 3', 7], ['Math.abs(-n)', 7], ['n >>> 1', 3], ['n & 3', 3],
    ['n ^ 2', 5], ['[n, 42][0]', 7], ['({ count: n }).count', 7], ['n satisfies number', 7],
  ];
  for (const [index, [expression, expected]] of formulas.entries()) {
    const styles = {
      inline: `return ${expression};`,
      local: `const next = ${expression}; return next;`,
      closure: `const get = () => ${expression}; return get();`,
      branch: `if (n > 0) { return ${expression}; } return 0;`,
    };
    for (const [style, body] of Object.entries(styles)) {
      for (const sourceMode of ['bundle', 'individual']) {
        yield make('runtime', [index, style, sourceMode], `export function probe(n: number) { ${body} }`,
          { sourceGenerationOptions: { sourceMode } }, { expected });
      }
    }
  }
}

export function make(group, parts, source, config = {}, options = {}) {
  const files = typeof source === 'string' ? { 'main.ts': source } : source;
  return { group, id: [group, ...parts].join('-'), files, config, ...options };
}

export function* focused() {
  yield* diagnostics();
  yield* semantics();
  yield* locations();
  yield* executable();
}

export const seeds = [0x485343, 0xc0ffee, 0x726f6b75, 0xdec017];

export function* seeded(seed) {
  let state = seed;
  function choose(items) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return items[Math.floor(state * items.length / 2 ** 32)];
  }
  const arithmetic = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b };
  for (let i = 0; i < 64; i++) {
    let expr = 'n', expected = 7;
    const depth = choose([2, 3, 4, 5]);
    for (let j = 0; j < depth; j++) {
      const op = choose(Object.keys(arithmetic));
      const value = choose([1, 2, 3, 5, 7, 11, 13, 17]);
      expected = arithmetic[op](expected, value);
      expr = `(${expr} ${op} ${value})`;
    }
    const variant = i % 4;
    const operation = choose(Object.values(unsafe));
    const shift = choose([1, 2, 3, 4]);
    const body = [
      `return ${expr};`,
      `const result: string = ${expr}; return result;`,
      `const x: any = ${expr}; ${operation}`,
      `const n2 = ${expr}; return n2 >>> ${shift};`,
    ][variant];
    const text = ['export function probe(n: number) {', '  ' + body, '}'].join(choose(['\r\n', '\n']));
    const config = { sourceGenerationOptions: { sourceMode: choose(['bundle', 'individual']) } };
    yield make('seeded', [seed, i], text, config, variant === 0 ? { expected } :
      variant === 3 ? { resultIfAccepted: expected >>> shift } : {});
  }
}

export function* recovery() {
  const invalid = {
    assignment: 'const v: string = n; return v;',
    argument: 'return Math.abs("bad");',
    unknown: 'return missing;',
    unsafe: 'const v: any = n; return v.id;',
    date: 'const time: Date = undefined; return n;',
    method: 'return "one".localeCompare("two");',
    multiple: 'const v: any = n; v.id; v.call(); return Infinity;',
    mixed: 'const bits = n >>> 1; const x: any = bits; return x.name;',
  };
  for (const [kind, broken] of Object.entries(invalid)) {
    for (const sourceMode of ['bundle', 'individual']) {
      const wrap = body => `export function probe(n: number) { ${body} }`;
      const files = {
        'main.ts': wrap('return n + 1;'),
        'other.ts': 'import { probe } from "./main"; export function following() { return probe(5); }',
      };
      const config = { sourceGenerationOptions: { sourceMode } };
      yield make('recovery', [kind, sourceMode], files, config, {
        expected: 8,
        broken: wrap(broken),
        repairedExpected: 9,
        repaired: wrap('return n + 2;'),
      });
    }
  }
}

export function* corpus() {
  yield* focused();
  for (const seed of seeds) yield* seeded(seed);
  yield* recovery();
}
