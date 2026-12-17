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
});
