import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Number member expressions', async () => {
  describe('Supported', async () => {

    it('transpiles Number.MAX_VALUE to 2147483647', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MAX_VALUE;
              ht_return([ht_testResult(v, 2147483647)]);
            }
          `),
      ]);
    });

    it('transpiles Number.MAX_SAFE_INTEGER to 2147483647', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MAX_SAFE_INTEGER;
              ht_return([ht_testResult(v, 2147483647)]);
            }
          `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toContain('hs_Number.MAX_SAFE_INTEGER');
    });

    it('transpiles Number.MIN_SAFE_INTEGER to -2147483647', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MIN_SAFE_INTEGER;
              ht_return([ht_testResult(v, -2147483647)]);
            }
          `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toContain('hs_Number.MIN_SAFE_INTEGER');
    });

    it('transpiles Number.MIN_VALUE to 0', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.MIN_VALUE;
              ht_return([ht_testResult(v, 0)]);
            }
          `),
      ]);
    });

    it('transpiles Number.POSITIVE_INFINITY to 2147483647', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.POSITIVE_INFINITY;
              ht_return([ht_testResult(v, 2147483647)]);
            }
          `),
      ], undefined, true, /*Supported*/);
    });

    it('transpiles Number.NEGATIVE_INFINITY to -2147483647', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const v = Number.NEGATIVE_INFINITY;
              ht_return([ht_testResult(v, -2147483647)]);
            }
          `),
      ], undefined, true, /*Supported*/);
    });
    it('matches Number.EPSILON and JavaScript rounding at 1', async () => {
      const x = Number.EPSILON;
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const x = Number.EPSILON;
  ht_return([x, 1 + x, 1 + x / 2, (1 + x) - 1, (1 + x / 2) - 1]);
}`)], [x, 1 + x, 1 + x / 2, (1 + x) - 1, (1 + x / 2) - 1]);
    });

    it('reads EPSILON from local and parameter bindings named Number', async () => {
      await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function read(Number: { EPSILON: number }) { return Number.EPSILON; }
function _main() {
  const Number = { EPSILON: 17 };
  const local = () => () => Number.EPSILON;
  const parameter = (Number: { EPSILON: number }) => Number.EPSILON;
  const captured = local();
  ht_return([Number.EPSILON, read({ EPSILON: 23 }), captured(), parameter({ EPSILON: 27 })]);
}`)], [17, 23, 17, 27]);
    });

    it('keeps the Number.EPSILON warning ordered, source-located and suppressible by either directive', async () => {
      const file = new HsTestFile('source/main.ts', `export const prior = 3 >>> 1;
// hs:disable-next-line HS-1065
export const first = Number.EPSILON;
// eslint-disable-next-line @hosanna-eslint/no-epsilon-usage
export const second = Number.EPSILON;
export const last = Number.EPSILON;
export function read(Number: { EPSILON: number }) { return Number.EPSILON; }`);
      const builder = new ProgramBuilder();
      try {
        await builder.runTestFiles([file]);
        const diagnostics = builder.program.getDiagnostics();
        expect(diagnostics.map(({ code, severity, range: { start, end } }) =>
          [code, severity, start.line, start.character, end.line, end.character])).toEqual([
          ['HS-1119', 2, 1, 21, 1, 28],
          ['HS-1065', 2, 6, 20, 6, 34],
        ]);
        expect(diagnostics[1].message).toContain('2^-52');
      } finally {
        builder.program?.cleanup();
      }
    });
  });
});
