import { describe, expect, it } from 'vitest';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Modules & Imports', async () => {

  it('sanity: basic module functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Basic function import/export
  const result = addNumbers(5, 3); // Should be 8

  // Scenario 2: Constant import
  const constantVal = getConstant(); // Should be 42

  ht_return([
    ht_testResult(result, 8),
    ht_testResult(constantVal, 42)
  ]);
}

function addNumbers(a: number, b: number): number {
  return a + b;
}

function getConstant(): number {
  return 42;
}
      `)
    ]);
  });
});

async function importDiagnostics(main: string, extra: Record<string, string> = {}, noUncheckedSideEffectImports = false) {
  const builder = new ProgramBuilder();
  try {
    const files = Object.entries({ 'main.ts': main, ...extra }).map(([name, text]) => new HsTestFile('source/' + name, text));
    await builder.runTestFiles(files, false, { tsCompilerOptions: { noUncheckedSideEffectImports } });
    return builder.program.getDiagnostics().map(({ code, range, file }) => ({ code, range, file: file.srcPath }));
  } finally {
    builder.program?.cleanup();
  }
}

it('sanity: reports missing side effects once in order and retains strict TypeScript errors', async () => {
  const source = 'import "./missing";\nimport "./next";';
  const missing = await importDiagnostics(source);
  expect(missing).toEqual([
    { file: 'source/main.ts', code: 'HS-1165', range: { start: { line: 1, character: 7 }, end: { line: 1, character: 18 } } },
    { file: 'source/main.ts', code: 'HS-1165', range: { start: { line: 2, character: 7 }, end: { line: 2, character: 15 } } },
  ]);
  const strict = await importDiagnostics(source, {}, true);
  expect(strict.map(error => error.code)).toEqual(['TS2307', 'TS2307']);
  expect(await importDiagnostics('// hs:disable-next-line HS-1165\n' + source))
    .toEqual([{ ...missing[1], range: { start: { line: 3, character: 7 }, end: { line: 3, character: 15 } } }]);
});

it('sanity: permits ambient side-effect imports and skips excluded source files', async () => {
  const diagnostics = await importDiagnostics('import "./external";', {
    'external.d.ts': 'export type Metadata = string;',
    'ignored.ts': '// hs:exclude-from-platform roku\nimport "./missing";',
  });
  expect(diagnostics).toEqual([]);
});

it('sanity: rejects only runtime side effects at no-module file scope', async () => {
  const diagnostics = await importDiagnostics('// hs:no-module\nimport "./pure";\nimport "./setup";', {
    'pure.ts': 'import type { Value } from "./types"; export const n: Value = 7;',
    'types.ts': 'export type Value = number;',
    'setup.ts': 'export function register() {} register();',
  });
  expect(diagnostics).toEqual([
    { file: 'source/main.ts', code: 'HS-1133', range: { start: { line: 3, character: 7 }, end: { line: 3, character: 16 } } },
  ]);
});
