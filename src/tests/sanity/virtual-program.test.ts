import ts from 'typescript';
import { expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { getCachedType } from '../../TypeUtils.js';
import { getVirtualTsConfig } from '../../typescript/im-memory-compiler-host.js';

async function compile(inputs: Record<string, string>, tsCompilerOptions?: ts.CompilerOptions) {
  const files = Object.entries(inputs).map(([name, text]) => new HsTestFile(name, text));
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, { tsCompilerOptions });
    const program = builder.program.tsProgram.tsProgram;
    const diagnostics = program.getSemanticDiagnostics()
      .filter(diagnostic => diagnostic.file && diagnostic.file.fileName in inputs)
      .map(diagnostic => diagnostic.code);
    return {
      diagnostics,
      library: program.getSourceFiles().find(file => file.fileName.endsWith('/lib.es5.d.ts')),
      main: program.getSourceFile('source/main.ts'),
      declarations: program.getSourceFile('source/types.d.ts'),
      code: files[0].hsFile.transpiledCode,
      options: program.getCompilerOptions(),
    };
  } finally {
    builder.program?.cleanup();
  }
}

it('sanity: reuses standard libraries but rebuilds virtual sources and ambient declarations', async () => {
  const inputs = {
    'source/main.ts': 'export function read(items: number[]) { return items.testValue; }',
    'source/types.d.ts': 'interface Array<T> { testValue: number; }\n',
  };
  const first = await compile(inputs);
  const removed = await compile({ ...inputs, 'source/types.d.ts': 'interface Other { value: number; }\n' });
  const restored = await compile(inputs);
  expect(first.library).toBeDefined();
  expect(first.library === removed.library && removed.library === restored.library).toBe(true);
  expect(first.main === restored.main).toBe(false);
  expect(first.declarations === restored.declarations).toBe(false);
  expect(first.diagnostics).toEqual([]);
  expect(removed.diagnostics).toContain(2339);
  expect(restored.diagnostics).toEqual([]);
  expect(first.code).toContain('testValue');
  expect(restored.code).toBe(first.code);
});

it('sanity: re-resolves changed, missing and restored imports under the same names', async () => {
  const main = { 'source/main.ts': "import { value } from './item'; export function read(): number { return value; }" };
  const valid = { ...main, 'source/item.ts': 'export const value = 37;' };
  const first = await compile(valid);
  const changed = await compile({ ...main, 'source/item.ts': "export const value = 'text';" });
  const missing = new ProgramBuilder();
  try {
    await missing.runTestFiles([new HsTestFile('source/main.ts', main['source/main.ts'])]);
    expect(missing.program.getDiagnostics().some(d => d.message.includes('Failed to resolve module: ./item'))).toBe(true);
  } finally {
    missing.program?.cleanup();
  }
  const restored = await compile(valid);
  expect(first.diagnostics).toEqual([]);
  expect(changed.diagnostics).toContain(2322);
  expect(first.code).toContain('37');
  expect(restored.diagnostics).toEqual([]);
  expect(restored.code).toBe(first.code);
});

it('sanity: isolates compiler option overrides and preserves fixture declaration diagnostics', async () => {
  const inputs = { 'source/main.ts': 'export function read(): number { return undefined; }' };
  const first = await compile(inputs);
  const strict = await compile(inputs, { strictNullChecks: true, skipDefaultLibCheck: false });
  const restored = await compile(inputs);
  expect(first.options.skipDefaultLibCheck).toBe(true);
  expect(first.diagnostics).toEqual([]);
  expect(strict.options.skipDefaultLibCheck).toBe(false);
  expect(strict.diagnostics).toContain(2322);
  expect(strict.library === first.library).toBe(false);
  expect(restored.diagnostics).toEqual([]);
  expect(restored.options.skipDefaultLibCheck).toBe(true);
  const invalid = await compile({ ...inputs, 'source/types.d.ts': 'declare const item: MissingType;' });
  expect(invalid.diagnostics).toContain(2304);
  expect(getVirtualTsConfig().compilerOptions).not.toHaveProperty('skipDefaultLibCheck');
});

it('sanity: leaves no previous checker results on shared library nodes when cleanup is delayed', async () => {
  const first = new ProgramBuilder();
  const second = new ProgramBuilder();
  try {
    await first.runTestFiles([new HsTestFile('source/main.ts', 'export const value = 1;')]);
    const program = first.program.tsProgram.tsProgram;
    const library = program.getSourceFiles().find(file => file.fileName.endsWith('/lib.es5.d.ts'));
    const array = library.statements.find(statement => ts.isInterfaceDeclaration(statement) && statement.name.text === 'Array');
    const original = getCachedType(program.getTypeChecker(), array);
    await second.runTestFiles([new HsTestFile('source/main.ts', 'export const value = 2;')]);
    const current = second.program.tsProgram.tsProgram;
    expect(current.getSourceFile(library.fileName) === library).toBe(true);
    const checker = current.getTypeChecker();
    const resolved = getCachedType(checker, array);
    expect(resolved === original).toBe(false);
    expect(resolved === checker.getTypeAtLocation(array)).toBe(true);
  } finally {
    first.program?.cleanup();
    second.program?.cleanup();
  }
});

it('sanity: checks virtual declarations that opt out of the default library', async () => {
  const fixture = await compile({
    'source/main.ts': 'export const value = 1;',
    'source/types.d.ts': '/// <reference no-default-lib="true" />\ndeclare const value: MissingType;',
  });
  expect(fixture.options.skipDefaultLibCheck).toBe(false);
  expect(fixture.diagnostics).toContain(2304);
});
