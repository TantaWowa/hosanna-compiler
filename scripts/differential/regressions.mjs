import { make } from './cases.mjs';

function* parameterPatterns() {
  for (const [key, binding, type, input, value] of [
    ['object', '{ value }', '{ value: number }', '{ value: n }', 'row.value'],
    ['array', '[value]', '[number]', '[n]', 'row[0]'],
  ]) {
    const alias = `type Read = (${binding}: ${type}) => number;`;
    const body = `const read: Read = row => ${value};\n  return read(${input});`;
    const probe = (head, action) => `${head}\nexport function probe(n: number) {\n  ${action}\n}`;
    const inputs = {
      alias: probe(alias, body),
      plain: probe(`type Read = (row: ${type}) => number;`, body),
      arrow: probe('', `const read = (${binding}: ${type}) => value;\n  return read(${input});`),
      function: probe(`function read(${binding}: ${type}) { return value; }`, `return read(${input});`),
      method: probe(`interface Reader { read(${binding}: ${type}): number; }`, 'return n;'),
      assign: probe('', `let value = 0;\n  (${binding} = ${input}); return value;`),
      invalid: probe(alias, `const read: Read = row => ${value};\n  return read("bad");`),
    };
    for (const [owner, text] of Object.entries(inputs)) {
      const expectedExit = ['method', 'assign', 'invalid'].includes(owner) ? 1 : undefined;
      yield make('bindings', [key, owner], text, {}, { resultIfAccepted: 7, expectedExit });
    }
  }
}

export function* regressions() {
  yield* parameterPatterns();
  for (const [kind, field] of Object.entries({ field: 'id: number;', computed: '[Symbol.iterator]: string;' })) {
    for (const [end, terminator] of Object.entries({ exact: '', lf: '\n' })) {
      yield make('interface', [kind, end], `interface Row { ${field} }${terminator}`, {}, { declarations: true });
    }
  }
  yield make('parser', ['decorator', 'await'], '@()await', {}, { expectedExit: 1, parseOnly: true });
  yield make('parser', ['unterminated', 'line'], 'const label = "🧪\nconst n = 7;', {}, { expectedExit: 1, parseOnly: true });
}
