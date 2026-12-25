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
