import { describe, expect, it } from 'vitest';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

describe('TypeScript validation diagnostics', () => {
  it('surfaces TypeScript compiler errors as file diagnostics', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFiles([
      new HsTestFile('source/main.ts', `
        export const badAssignment: number = 'not a number';
      `)
    ], false, {
      diagnosticFilters: [],
      diagnosticExcludePaths: [],
    });

    const diagnostics = builder.program.getDiagnostics();

    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'TS2322',
          message: expect.stringContaining("Type 'string' is not assignable to type 'number'"),
          file: expect.objectContaining({
            srcPath: 'source/main.ts',
          }),
        }),
      ])
    );
    expect(diagnostics).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: HsDiagnosticCode.GenericParserMessage,
          message: expect.stringContaining('The Typescript project failed validation'),
        }),
      ])
    );
  });

  it('keeps surrounding errors and positions when several decorators precede await', async () => {
    const last = '@x() /* @fake await */ await foo; @dec await bar; const after: number = "bad";';
    const text = [
      'const before: number = "bad";',
      'const literal = "@()await";',
      'async function go() { await Promise.resolve(1); }',
      last,
    ].join('\r\n');
    const builder = new ProgramBuilder();
    await builder.runTestFiles([new HsTestFile('source/main.ts', text)], false, {
      diagnosticFilters: [],
      diagnosticExcludePaths: [],
    });

    const diagnostics = builder.program.getDiagnostics();
    expect(diagnostics.map(d => d.range.start.line)).toEqual([1, 4, 4, 4]);
    expect(diagnostics.every(d => d.source === 'typescript' && d.file.srcPath === 'source/main.ts')).toBe(true);
    expect(diagnostics.filter(d => d.code === 'TS2322').map(d => d.range.start.character))
      .toEqual([7, last.indexOf('after') + 1]);
  });

  it.each(['export {}; @dec await (42)', '@dec \\u0061wait'])('keeps the decorator failure at the source in %j', async text => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles([new HsTestFile('source/main.ts', text)]);
    const diagnostics = builder.program.getDiagnostics();
    expect(diagnostics.length).toBeGreaterThan(0);
    for (const diagnostic of diagnostics) {
      expect(diagnostic.source).toBe('typescript');
      expect(diagnostic.file.srcPath).toBe('source/main.ts');
      expect(diagnostic.range.start.line).toBe(1);
    }
  });

  it.each([
    ['declare function dec(t: Function): void;\n@dec class A {}', []],
    ['async function go() { await Promise.resolve(1); }', ['HS-1032', 'HS-1100']],
    ['@dec\nawait using resource = f();', ['TS1206', 'TS2318', 'TS2318']],
  ] as const)('keeps existing decorator and async diagnostics for %j', async (text, codes) => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles([new HsTestFile('source/main.ts', text)], false, {
      diagnosticFilters: [],
      diagnosticExcludePaths: [],
    });
    expect(builder.program.getDiagnostics().map(d => d.code)).toEqual(codes);
  });

  it.each([
    ['TS1002', '"\n', 1, 2, 1, 3],
    ['TS1002', '"\r', 1, 2, 1, 3],
    ['TS1002', '"\r\n', 1, 2, 1, 3],
    ['TS1002', '"', 1, 2, 1, 3],
    ['TS1002', 'const n = "🧪\n', 1, 14, 1, 15],
    ['TS1005', 'var o`\n', 1, 6, 2, 1],
    ['TS1005', 'var o`\r\nx', 1, 6, 2, 2],
    ['TS1109', 'const a = ;\n', 1, 11, 1, 12],
  ] as const)('keeps the TypeScript range for %s in %j', async (code, text, line, column, endLine, endColumn) => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles([new HsTestFile('source/main.ts', text)], false, {
      diagnosticFilters: [],
      diagnosticExcludePaths: [],
    });

    const diagnostic = builder.program.getDiagnostics().find(item => item.code === code);
    expect(diagnostic).toMatchObject({
      severity: 1,
      source: 'typescript',
      file: { srcPath: 'source/main.ts' },
      range: {
        start: { line, character: column },
        end: { line: endLine, character: endColumn },
      },
    });
  });
});
