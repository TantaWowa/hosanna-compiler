import { make } from './cases.mjs';

export const grammarSeeds = [0x47554152, 0x54595045, 0x434c4f53, 0x45525253];

function generator(seed) {
  let state = seed;
  return limit => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return Math.floor((state >>> 0) * limit / 0x100000000);
  };
}

function expression(next, depth) {
  if (!depth) {
    if (next(2)) return ['n', 7];
    const value = next(29) + 1;
    return [String(value), value];
  }
  const [left, x] = expression(next, depth - 1);
  const [right, y] = expression(next, next(depth));
  switch (next(10)) {
    case 0: return [`(${left} + ${right})`, x + y];
    case 1: return [`(${left} - ${right})`, x - y];
    case 2: {
      const scale = next(8) + 2;
      return [`(${left} * ${scale})`, x * scale];
    }
    case 3: return [`Math.abs(${left})`, Math.abs(x)];
    case 4: return [`Math.max(${left}, ${right})`, Math.max(x, y)];
    case 5: return [`([${left}, ${right}][1])`, y];
    case 6: return [`({ item: ${left}, extra: ${right} }).item`, x];
    case 7: {
      const threshold = next(12);
      return [`(n > ${threshold} ? ${left} : ${right})`, 7 > threshold ? x : y];
    }
    case 8: return [`(${left} as number)`, x];
    default: return [`Math.floor(${left} / 2)`, Math.floor(x / 2)];
  }
}

const wrappers = [
  expr => `return ${expr};`,
  expr => `const v: number = ${expr}; return v;`,
  expr => `const read = () => ${expr}; return read();`,
  expr => `const f = (n: number) => ${expr}; return f(n);`,
  expr => `const row = { value: ${expr} }; return row.value;`,
  expr => `if (n > 0) return ${expr}; return -1;`,
];

const failures = [
  expr => `const s: string = ${expr}; return s;`,
  expr => `const row: any = { n: ${expr} }; return row.n;`,
  expr => `const n2 = ${expr}; return n2.missing;`,
  expr => `const n2 = ${expr}; return missing + n2;`,
  expr => `const v: unknown = ${expr}; return v * 3;`,
  expr => `const row: any = { n: ${expr} }; row.x; row.y; return row.z;`,
  expr => `const v = ${expr}; v = "bad"; return Math.abs("v");`,
  expr => `const v: any = ${expr};\n// hs:disable-next-line HS-1032\nreturn v.missing;`,
];

const syntaxErrors = [
  expr => `const result = (${expr} + ); return result;`,
  expr => `return ${expr} ? 2 : ;`,
  expr => `const obj = { v: ${expr} q: 3 }; return obj.v;`,
  expr => `let v = ; return Math.floor(, ${expr});`,
];

function generate(next, index) {
  const choose = choices => choices[next(choices.length)];
  const [expr, answer] = expression(next, next(3) + 3);
  const files = {};
  const variant = index % 16;
  const options = {};
  let body;
  if (variant < 6) {
    body = wrappers[variant](expr);
    options.expected = answer;
  } else if (variant === 6) {
    files['helper.ts'] = `export function transform(n: number) { return ${expr}; }`;
    body = 'return transform(n);';
    options.expected = answer;
  } else if (variant === 7) {
    body = `const v = ${expr}; return v & 31;`;
    options.expected = answer & 31;
  } else {
    const failure = variant === 15 ? choose(syntaxErrors) : choose(failures);
    body = failure(expr);
    options.expectedExit = 1;
  }
  const lines = [
    choose(['', '/* 🎞 */ ', '// offset\n', '\t']) + (files['helper.ts'] ? 'import { transform } from "./helper";\n' : '') +
      'export function probe(n: number) {',
    choose(['  ', '\t', '    ']) + body, '}',
  ];
  files['main.ts'] = lines.join('\n').replaceAll('\n', choose(['\n', '\r\n']));
  const config = {
    sourceGenerationOptions: { sourceMode: choose(['bundle', 'individual']) },
    transpileOptions: { indent: !!next(2) },
  };
  return { files, options, config };
}

export function* generatedCases() {
  const seen = new Set();
  for (const seed of grammarSeeds) {
    const next = generator(seed);
    for (let i = 0; i < 1024; i++) {
      let item;
      do {
        item = generate(next, i);
      } while (seen.has(JSON.stringify(item.files)));
      seen.add(JSON.stringify(item.files));
      yield make('generated', [seed, i], item.files, item.config, item.options);
    }
  }
}
