import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('NaN-returning function diagnostics', () => {
  const nanDiagnosticRegex = /NanReturningFunctionDangerousOnRoku/;
  const nanExamplesRegex = /isNaN\(value\)|a \|\| b|a \?\? b/;

  it('emits error for global parseInt', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = parseInt("42");
            ht_return([]);
          }
        `)
      ],
      [nanDiagnosticRegex, /parseInt/]
    );
  });

  it('emits error for global parseFloat', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = parseFloat("3.14");
            ht_return([]);
          }
        `)
      ],
      [nanDiagnosticRegex, /parseFloat/]
    );
  });

  it('emits error for global Number', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = Number("123");
            ht_return([]);
          }
        `)
      ],
      [nanDiagnosticRegex, /Number/]
    );
  });

  it('emits error for Number.parseInt', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = Number.parseInt("42", 10);
            ht_return([]);
          }
        `)
      ],
      [nanDiagnosticRegex, /Number\.parseInt/]
    );
  });

  it('emits error for Number.parseFloat', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = Number.parseFloat("3.14");
            ht_return([]);
          }
        `)
      ],
      [nanDiagnosticRegex, /Number\.parseFloat/]
    );
  });

  it('emits error for toFixed', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const x = 3.14159;
            const s = x.toFixed(2);
            ht_return([]);
          }
        `)
      ],
      [nanDiagnosticRegex, /toFixed/]
    );
  });

  it('diagnostic message includes safety examples (isNaN, ||, ??)', async () => {
    const { ProgramBuilder } = await import('../../ProgramBuilder.js');
    const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
    const b = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const x = parseInt("42");
          ht_return([]);
        }
      `),
      ...getBridgeFiles()
    ];
    await b.runTestFiles(files, false, {});

    const diagnostics = b.program.getDiagnostics();
    const nanDiag = diagnostics.find(d => nanDiagnosticRegex.test(d.message));
    expect(nanDiag).toBeDefined();
    expect(nanDiag!.message).toMatch(nanExamplesRegex);
    expect(nanDiag!.message).toMatch(/dangerous on Roku/);
  });

  it('can be suppressed with eslint-disable-next-line no-unsafe-number-parsing', async () => {
    const { ProgramBuilder } = await import('../../ProgramBuilder.js');
    const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
    const b = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          // eslint-disable-next-line no-unsafe-number-parsing
          const x = parseInt("42");
          ht_return([]);
        }
      `),
      ...getBridgeFiles()
    ];
    await b.runTestFiles(files, false, {});

    const diagnostics = b.program.getDiagnostics();
    const nanDiag = diagnostics.find(d => nanDiagnosticRegex.test(d.message));
    expect(nanDiag).toBeUndefined();
  });

  it('can be suppressed with hs:disable-next-line HS-1105', async () => {
    const { ProgramBuilder } = await import('../../ProgramBuilder.js');
    const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
    const b = new ProgramBuilder();
    const files = [
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          // hs:disable-next-line HS-1105
          const x = parseInt("42");
          ht_return([]);
        }
      `),
      ...getBridgeFiles()
    ];
    await b.runTestFiles(files, false, {});

    const diagnostics = b.program.getDiagnostics();
    const nanDiag = diagnostics.find(d => nanDiagnosticRegex.test(d.message));
    expect(nanDiag).toBeUndefined();
  });

  it('transpiled code still runs correctly with NaN handling', async () => {
    await transpileAndRunBrs(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const a = parseInt("42") ?? 0;
            const b = parseFloat("3.14") ?? 0;
            const c = (3.14).toFixed(2) || "0.00";
            ht_return([{ a, b, c }]);
          }
        `)
      ],
      [{ a: 42, b: 3.14, c: '3.14' }],
      true
    );
  });

  describe('does NOT emit error when inside || or ?? fallback', () => {
    const nanDiagnosticRegex = /NanReturningFunctionDangerousOnRoku/;

    async function expectNoNanError(code: string) {
      const { ProgramBuilder } = await import('../../ProgramBuilder.js');
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const b = new ProgramBuilder();
      const files = [
        new HsTestFile('source/main.ts', `// hs:no-module\nfunction _main() {\n${code}\n  ht_return([]);\n}\n`),
        ...getBridgeFiles()
      ];
      await b.runTestFiles(files, false, {});
      const diagnostics = b.program.getDiagnostics();
      const nanDiag = diagnostics.find(d => nanDiagnosticRegex.test(d.message ?? ''));
      expect(nanDiag).toBeUndefined();
    }

    it('Number(x) || 50 - || provides fallback for NaN', async () => {
      await expectNoNanError('const rect = { height: "100" }; const height = Number(rect.height) || 50;');
    });

    it('parseInt(x) || 0 - || provides fallback', async () => {
      await expectNoNanError('const n = parseInt("x") || 0;');
    });

    it('parseFloat(x) ?? 0 - ?? provides fallback (invalid on Roku)', async () => {
      await expectNoNanError('const n = parseFloat("x") ?? 0;');
    });

    it('Number(x) ?? 0 - ?? provides fallback', async () => {
      await expectNoNanError('const n = Number("x") ?? 0;');
    });

    it('(3.14).toFixed(2) || "0.00" - || provides fallback for toFixed', async () => {
      await expectNoNanError('const s = (3.14).toFixed(2) || "0.00";');
    });

    it('still emits error when NaN-returning call is on RIGHT of || (not protected)', async () => {
      await transpileAndExpectBrsErrors(
        [
          new HsTestFile('source/main.ts', `
            // hs:no-module
            function _main() {
              const x = 0 || Number("123");
              ht_return([]);
            }
          `)
        ],
        [nanDiagnosticRegex, /Number/]
      );
    });
  });

  describe('does NOT emit error when result is passed to isNaN', () => {
    const nanDiagnosticRegex = /NanReturningFunctionDangerousOnRoku/;

    async function expectNoNanError(code: string) {
      const { ProgramBuilder } = await import('../../ProgramBuilder.js');
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const b = new ProgramBuilder();
      const files = [
        new HsTestFile('source/main.ts', `// hs:no-module\nfunction _main() {\n${code}\n  ht_return([]);\n}\n`),
        ...getBridgeFiles()
      ];
      await b.runTestFiles(files, false, {});
      const diagnostics = b.program.getDiagnostics();
      const nanDiag = diagnostics.find(d => nanDiagnosticRegex.test(d.message ?? ''));
      expect(nanDiag).toBeUndefined();
    }

    it('!isNaN(Number(key)) - result validated by isNaN', async () => {
      await expectNoNanError('const key = "42"; const ok = !isNaN(Number(key));');
    });

    it('isNaN(parseFloat(x)) - result validated', async () => {
      await expectNoNanError('const ok = !isNaN(parseFloat("3.14"));');
    });

    it('Number.isNaN(Number(x)) - result validated by Number.isNaN', async () => {
      await expectNoNanError('const ok = Number.isNaN(Number("x"));');
    });
  });
});
