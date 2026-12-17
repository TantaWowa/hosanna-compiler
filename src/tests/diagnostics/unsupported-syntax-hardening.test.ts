import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

async function getDiagnostics(source: string) {
  const builder = new ProgramBuilder();
  await builder.runTestFiles([
    new HsTestFile('source/main.ts', source)
  ]);
  return builder.program.getDiagnostics();
}

describe('unsupported syntax hardening diagnostics', () => {
  it('rejects private class fields and methods with HS-1140', async () => {
    const diagnostics = await getDiagnostics(`
      class SecretBox {
        #value = 1;
        #readValue() {
          return this.#value;
        }
      }
    `);

    const privateMemberDiagnostics = diagnostics.filter(diagnostic => diagnostic.code === 'HS-1140');
    expect(privateMemberDiagnostics.length).toBeGreaterThanOrEqual(2);
    expect(privateMemberDiagnostics.every(diagnostic =>
      diagnostic.message === 'PrivateClassMemberNotSupported: Private class fields and methods are not supported.'
    )).toBe(true);
  });

  it('rejects generator functions and yield with a single HS-1141 diagnostic', async () => {
    const diagnostics = await getDiagnostics(`
      function* values() {
        yield 1;
        yield 2;
      }
    `);

    const generatorDiagnostics = diagnostics.filter(diagnostic => diagnostic.code === 'HS-1141');
    expect(generatorDiagnostics).toHaveLength(1);
    expect(generatorDiagnostics[0].message).toBe(
      'GeneratorFunctionNotSupported: Generator functions and yield expressions are not supported.'
    );
  });
});
