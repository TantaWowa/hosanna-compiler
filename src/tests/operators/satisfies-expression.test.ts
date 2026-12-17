import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import { DiagnosticSeverity } from '../../DiagnosticSeverity';

async function transpileMain(source: string) {
  const builder = new ProgramBuilder();
  await builder.runTestFiles(
    [
      new HsTestFile('source/main.ts', source),
    ],
    false
  );
  const mainFile = Object.values(builder.program.files).find((file) => file.srcPath?.endsWith('main.ts'));
  expect(mainFile).toBeDefined();
  return {
    brs: mainFile!.transpiledCode || '',
    diagnostics: builder.program.getDiagnostics(),
  };
}

describe('satisfies expressions', () => {
  it('does not emit an empty initializer for satisfies expressions', async () => {
    const { brs } = await transpileMain(`// hs:no-module
type Shape = { value: number };

function _main() {
  const obj = { value: 1 } satisfies Shape;
  const value = obj.value;
}
`);

    expect(brs).toMatch(/obj\s*=\s*{[\s\S]*"value":\s*1[\s\S]*}/);
    expect(brs).toMatch(/value\s*=\s*obj\.value/);
    expect(brs).not.toMatch(/obj\s*=\s*(?:\r?\n|$)/);
  });

  it('warns that satisfies is erased for BrightScript output', async () => {
    const { diagnostics } = await transpileMain(`// hs:no-module
type Shape = { value: number };

function _main() {
  const obj = { value: 1 } satisfies Shape;
}
`);

    const diagnostic = diagnostics.find((item) => item.code === HsDiagnosticCode.SatisfiesExpressionErased);
    expect(diagnostic).toBeDefined();
    expect(diagnostic?.severity).toBe(DiagnosticSeverity.Warning);
  });
});
