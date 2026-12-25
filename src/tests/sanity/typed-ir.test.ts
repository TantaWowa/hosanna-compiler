import { SourceMapConsumer } from 'source-map';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { bindProgram, lowerFile, type NodePath, type Scope } from '../../ir/index.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

function compileIR(text: string, asyncEnabled = false) {
  const source = ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true);
  const file = lowerFile(source, asyncEnabled);
  const scopes = new Set<Scope>();
  const root = bindProgram(file.program, scopes);
  return { source, file, root, scopes };
}

describe('sanity: TypeScript emission IR', () => {
  it('binds shadowed locals, closure writes, shorthand values and computed keys independently', () => {
    const { root } = compileIR(
      [
        'import { read as lookup } from "./other";',
        'function collect(key: string) {',
        '  let total = 0;',
        '  const read = (key: string) => {',
        '    total += lookup(key);',
        '    return { key, total, value: data.total, other: data[key] };',
        '  };',
        '  return read(key);',
        '}',
      ].join('\n')
    );
    const locals = root.get('body')[1].scope;
    const total = locals.getOwnBinding('total');
    const closure = total.referencePaths[0].scope;
    expect(total.referencePaths).toHaveLength(1);
    expect(total.referencePaths[0].node).toHaveProperty('binding', total);
    expect(total.constantViolations[0].node).toHaveProperty('left.binding', total);
    expect(total.constantViolations.map(p => p.node.type)).toEqual(['AssignmentExpression']);
    expect(closure.getBinding('total')).toBe(total);
    expect(closure.getOwnBinding('key').referencePaths).toHaveLength(3);
    expect(locals.getOwnBinding('key').referencePaths).toHaveLength(1);
    expect(root.scope.getBinding('lookup').referencePaths[0].scope).toBe(closure);
    expect(locals.getOwnBinding('read').constant).toBe(true);
  });

  it('tracks repeated initializers across loop bodies and stops at nested functions', () => {
    const { scopes } = compileIR([
      'function collect(items: number[]) {',
      '  for (var item of items) {',
      '    var value = item;',
      '    var unused;',
      '    const fixed = item;',
      '    function read() { var once = value; return once; }',
      '  }',
      '  for (var first = 0; first < 1;) break;',
      '  for (var key in items) {}',
      '}',
    ].join('\n'));
    const repeated = [...scopes].flatMap(scope => Object.entries(scope.bindings)
      .filter(([, binding]) => !binding.constant)
      .map(([name]) => name));
    expect(repeated.sort()).toEqual(['item', 'key', 'read', 'value']);
  });

  it('preserves the cell and source location of a function declared inside a loop', async () => {
    const push = '    callbacks.push(read);';
    const source = new HsTestFile('source/take.ts', [
      'export function collect(n: number) {',
      '  const callbacks: Array<() => number> = [];',
      '  for (let i = 0; i < n; i++) {',
      '    const doubled = i * 2;',
      '    function read() { return i + doubled + n; }',
      push,
      '  }',
      '  return callbacks;',
      '}',
    ].join('\n'));
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([source]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const code = source.hsFile.transpiledCode;
      expect(code).toContain('read = { v: invalid }');
      expect(code).toContain('read.v = hs_function_create(');
      const lines = code.split('\n');
      const row = lines.findIndex(line => line.includes('callbacks.push(read.v)'));
      expect(row).toBeGreaterThan(0);
      await SourceMapConsumer.with(source.hsFile.sourceMap.toJSON(), null, consumer => {
        expect(consumer.originalPositionFor({ line: row + 1, column: lines[row].indexOf('read.v') })).toMatchObject({
          line: 6,
          column: push.indexOf('read'),
        });
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('emits a captured var initializer as a live cell inside the loop', async () => {
    const source = new HsTestFile('source/values.ts', [
      'export function collect(n: number) {',
      '  const callbacks: Array<() => number> = [];',
      '  for (let i = 0; i < n; i++) {',
      '    var value = i;',
      '    callbacks.push(() => value);',
      '  }',
      '  return callbacks;',
      '}',
    ].join('\n'));
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([source]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const code = source.hsFile.transpiledCode;
      expect(code).toContain('value = { v: i }');
      expect(code).toContain('return __hsScope.vars["value"].v');
    } finally {
      builder.program?.cleanup();
    }
  });

  it('binds constructor properties and nested patterns in the enclosing function', () => {
    const { root } = compileIR(
      [
        'class Entry {',
        '  constructor(public value: number = 1) {',
        '    const {a: [first, ...rest]} = input;',
        '    const fn = () => value + first + rest.length;',
        '  }',
        '}',
      ].join('\n')
    );
    const names: string[] = [];
    root.traverse({
      ArrowFunctionExpression(path) {
        for (const name of ['value', 'first', 'rest']) {
          const binding = path.scope.getBinding(name);
          expect(binding.scope.path.node.type).toEqual('ClassMethod');
          expect(binding.referencePaths[0].scope).toBe(path.scope);
          names.push(binding.kind);
        }
      },
    });
    expect(names).toEqual(['param', 'const', 'const']);
  });

  it('keeps source identities, optional chain boundaries and UTF-16 spans on implicit async returns', () => {
    const line = 'const fn = async (item: Entry) => "👋" + item?.read?.(item[key]);';
    const { source, root } = compileIR('// example\r\n' + line, true);
    const seen: string[] = [];
    root.traverse({
      ArrowFunctionExpression({ node }) {
        expect(node.tsNode.getSourceFile()).toBe(source);
        expect(node.tsNode.irNode).toBe(node);
        expect(node.body.type).toEqual('BlockStatement');
      },
      ReturnStatement({ node }) {
        expect(node.loc.start).toMatchObject({ line: 2, column: line.indexOf('"👋"') });
        expect(node.argument.loc).toEqual(node.loc);
      },
      OptionalCallExpression({ node }) {
        expect(node.loc.start).toMatchObject({ line: 2, column: line.indexOf('item?.') });
        expect(ts.isCallExpression(node.tsNode)).toBe(true);
        seen.push(node.callee.type);
      },
      MemberExpression({ node }) {
        expect(node.computed).toBe(true);
        seen.push(node.type);
      },
    });
    expect(seen).toEqual(['OptionalMemberExpression', 'MemberExpression']);
  });

  it('keeps skipped branches and early exits local to a subtree walk', () => {
    const { root } = compileIR('function f() { let x = 1; g(() => x); return x; }');
    const visits: NodePath[] = [];
    root.traverse({
      ArrowFunctionExpression(p) {
        p.skip();
      },
      Identifier(p) {
        if (p.isReferencedIdentifier()) visits.push(p);
      },
    });
    expect(visits.map(p => p.parent.type)).toEqual(['CallExpression', 'ReturnStatement']);
    let count = 0;
    root.traverse({
      Identifier(p) {
        count++;
        p.stop();
      },
    });
    expect(count).toBe(1);
    root.traverse({
      Identifier() {
        count++;
      },
    });
    expect(count).toBe(6);
  });

  it('distinguishes type syntax from executable declarations and literals', () => {
    const { root } = compileIR('type Factory<T extends object> = { new (): T; (): T; };');
    const statements: string[] = [];
    const expressions: string[] = [];
    root.traverse({
      enter(path) {
        if (path.isStatement()) statements.push(path.node.type);
        if (path.isExpression()) expressions.push(path.node.type);
      },
    });
    expect(statements).toEqual(['TSTypeAliasDeclaration']);
    expect(expressions).toEqual(['Identifier', 'Identifier', 'Identifier']);
  });

  it('ignores comment markers and exclusion directives in template types', () => {
    const { file } = compileIR('type Path = `// hs:exclude-from-platform roku ${string}/*`; // real');
    expect(file.comments.map(comment => comment.value)).toEqual([' real']);
  });

  it('keeps nested parenthesis comments in source order on their expression', () => {
    const { root } = compileIR('function f(){ return ( /*a*/ ( /*b*/ 17 /*c*/ ) /*d*/ ) /*e*/; }');
    const literal = root.get('body')[0].get('body').firstChild.get('argument').node;
    expect(literal.leadingComments.map(c => c.value)).toEqual(['a', 'b']);
    expect(literal.trailingComments.map(c => c.value)).toEqual(['c', 'd', 'e']);
  });

  it('attaches comments across trailing commas, empty literals and uncommented siblings', () => {
    const { root } = compileIR('const values = [1, /*last*/]; const other = {}; const box = { /*inside*/ };');
    const [values, other, box] = root.get('body').map(path => path.firstChild.get('init'));
    expect(values.firstChild.node.trailingComments.map(c => c.value)).toEqual(['last']);
    expect(other.node.innerComments).toBeUndefined();
    expect(box.node.innerComments.map(c => c.value)).toEqual(['inside']);
  });

  it('keeps type diagnostics on callback signatures, generic constraints and tuples', async () => {
    const line = 'export type Convert<T extends Date> = (x: Date) => [T, Date];';
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([new HsTestFile('source/main.ts', line)]);
      const reports = builder.program.getDiagnostics();
      expect(reports.map(d => d.code)).toEqual(['HS-1083', 'HS-1083', 'HS-1083']);
      expect(reports.map(d => d.range.start.character)).toEqual([...line.matchAll(/Date/g)].map(m => m.index));
    } finally {
      builder.program?.cleanup();
    }
  });

  it('retains interface origins at EOF and ignores constructor tokens inside comments', () => {
    const text =
      'class C { public /* key */ constructor /* constructor */ () {} }\nexport interface Name { id: number }';
    const { source, file } = compileIR(text);
    const [declaration, exported] = file.program.body;
    if (exported.type !== 'ExportNamedDeclaration' || declaration.type !== 'ClassDeclaration') throw new Error();
    expect(exported.declaration.tsNode).toBe(source.statements[1]);
    const method = declaration.body.body[0];
    if (method.type !== 'ClassMethod') throw new Error();
    expect(method.key.start).toBe(text.indexOf('constructor'));
    expect(text.slice(method.key.start, method.key.end)).toBe('constructor');
  });

  it('keeps the lazy fallback when an imported enum is used in both a cast and its default', async () => {
    const model = new HsTestFile('source/mode.ts', 'export enum Mode { Basic = "basic", Full = "full" }');
    const line = '  return { mode: (item.value as Mode | undefined) ?? Mode.Basic };';
    const client = new HsTestFile(
      'source/select.ts',
      ['import { Mode } from "./mode";', 'export function select(item: { value?: string }) {', line, '}'].join('\n')
    );
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([model, client]);
      const reports = builder.program.getDiagnostics();
      expect(reports.map(report => report.code)).toEqual(['HS-1113']);
      expect(reports[0].range.start).toEqual({ line: 3, character: line.indexOf('(') });
      const lines = client.hsFile.transpiledCode.split('\n');
      expect(lines.some(text => /hs_tmp_\d+ = function\(m, item\)/.test(text))).toBe(true);
      const row = lines.findIndex(text => text.includes('return "basic"'));
      expect(row).toBeGreaterThan(0);
      await SourceMapConsumer.with(client.hsFile.sourceMap.toJSON(), null, consumer => {
        expect(consumer.originalPositionFor({ line: row + 1, column: lines[row].indexOf('"basic"') })).toMatchObject({
          line: 3,
          column: line.indexOf('Mode.Basic'),
        });
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('preserves field dispatch for an exported interface with no trailing newline', async () => {
    const model = new HsTestFile('source/model.ts', 'export interface Named { name: string; }');
    const client = new HsTestFile(
      'source/client.ts',
      [
        'import { Named } from "./model";',
        'export class User implements Named { get name() { return "Hi"; } }',
        'export function label(user: Named) { return user.name; }',
      ].join('\n')
    );
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([model, client]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      expect(client.hsFile.transpiledCode).toContain('return user.name');
      expect(client.hsFile.transpiledCode).not.toContain('__hs_read_name');
    } finally {
      builder.program?.cleanup();
    }
  });

  it('uses the original tokens after a line comment ending with a Unicode separator', () => {
    const { root } = compileIR('export // note\u2028 function run(v: number) { debugger; return v; }');
    const fn = root.get('body')[0].get('declaration');
    expect(fn.node.loc.start).toMatchObject({ line: 2, column: 1 });
    expect(fn.get('body').firstChild.node.type).toEqual('DebuggerStatement');
  });

  it('preserves the explicit group and individual operands of a remainder inside division', async () => {
    const line = '  return (seconds % 3600) / 60;';
    const source = new HsTestFile(
      'source/time.ts',
      ['export function minutes(seconds: number) {', line, '}'].join('\n')
    );
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([source]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const lines = source.hsFile.transpiledCode.split('\n');
      const row = lines.findIndex(text => text.includes('return (hs_remainder(seconds, 3600)) / 60'));
      expect(row).toBeGreaterThan(0);
      await SourceMapConsumer.with(source.hsFile.sourceMap.toJSON(), null, consumer => {
        for (const operand of ['seconds', '3600', '60']) {
          const column = lines[row].lastIndexOf(operand);
          expect(consumer.originalPositionFor({ line: row + 1, column })).toMatchObject({
            line: 2,
            column: line.lastIndexOf(operand),
          });
        }
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('maps a grouped logical operand and each operator to the original expression', async () => {
    const line = '  if (first || second && third) return true;';
    const file = new HsTestFile(
      'source/guard.ts',
      [
        'export function allowed(first: boolean, second: boolean, third: boolean): boolean {',
        line,
        '  return false;',
        '}',
      ].join('\n')
    );
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toEqual([]);
      const lines = file.hsFile.transpiledCode.split('\n');
      const row = lines.findIndex(text => text.includes('first or (second and third)'));
      expect(row).toBeGreaterThan(0);
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, consumer => {
        for (const [token, origin] of [
          ['first', 'first'],
          [' or ', 'first'],
          ['second', 'second'],
          [' and ', 'second'],
          ['third', 'third'],
        ]) {
          const column = lines[row].indexOf(token);
          expect(consumer.originalPositionFor({ line: row + 1, column })).toMatchObject({
            line: 2,
            column: line.indexOf(origin),
          });
        }
      });
    } finally {
      builder.program?.cleanup();
    }
  });

  it('reports TypeScript syntax errors at the failing token before emission', async () => {
    const text = 'export const item = ;';
    const file = new HsTestFile('source/main.ts', text);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toMatchObject([
        {
          code: 'TS1109',
          range: { start: { line: 1, character: text.indexOf(';') + 1 } },
        },
      ]);
      expect(file.hsFile.transpiledCode).toBeFalsy();
    } finally {
      builder.program?.cleanup();
    }
  });

  it('reports unsupported default declarations at their source location', async () => {
    const file = new HsTestFile('source/main.ts', '\nexport default function () { return 1; }');
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      expect(builder.program.getDiagnostics()).toMatchObject([
        {
          code: 'HS-1000',
          message: expect.stringContaining('require a name'),
          range: { start: { line: 2, character: 0 } },
        },
      ]);
    } finally {
      builder.program?.cleanup();
    }
  });

  it('maps statements with comments and leaves delimiters inside literals alone', async () => {
    const line = '  const label = "👋//" + 73;';
    const text = [
      'export function text() {',
      '  // before',
      line,
      '  const items = [label, /* last */];',
      '  return items[0];',
      '}',
    ].join('\r\n');
    const { file } = compileIR(text);
    expect(file.comments.map(c => c.value.trim())).toEqual(['before', 'last']);
    const source = new HsTestFile('source/labels.ts', text);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([source], false, { transpileOptions: { includeComments: true } });
      expect(builder.program.getDiagnostics().filter(d => d.severity === 1)).toEqual([]);
      const lines = source.hsFile.transpiledCode.split('\n');
      expect(lines.filter(s => s.includes('before'))).toHaveLength(1);
      expect(lines.filter(s => s.includes('last'))).toHaveLength(1);
      const row = lines.findIndex(s => s.includes('73'));
      expect(row).toBeGreaterThan(0);
      await SourceMapConsumer.with(source.hsFile.sourceMap.toJSON(), null, consumer => {
        const pos = consumer.originalPositionFor({ line: row + 1, column: lines[row].indexOf('73') });
        expect(pos).toMatchObject({ line: 3, column: line.indexOf('73') });
      });
    } finally {
      builder.program?.cleanup();
    }
  });
});
