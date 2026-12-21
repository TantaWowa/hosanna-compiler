import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('logical value-chain grouping', () => {
  it('preserves parentheses around a non-root mixed logical group', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/grouping.ts', `
          export function grouped(a: any, b: any, c: any, d: any): any {
            return a && (b || c || d);
          }
        `),
      ], false);

      const grouping = Object.values((builder.program as any).files)
        .find((file: any) => /grouping\.ts$/.test(file.srcPath));
      const brs: string = (grouping as any).transpiledCode;
      expect(brs, 'transpiled grouping.ts should have code').toBeTruthy();
      expect(brs).toMatch(/\sand\s+\(hs_logical_value_or\(/);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('matches the full A && (B || C || D) boolean truth table in value context', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function grouped(a: any, b: any, c: any, d: any): any {
          return a && (b || c || d);
        }

        function _main() {
          ht_return([
            ht_testResult(grouped(false, false, false, false), false, '0000'),
            ht_testResult(grouped(false, false, false, true), false, '0001'),
            ht_testResult(grouped(false, false, true, false), false, '0010'),
            ht_testResult(grouped(false, false, true, true), false, '0011'),
            ht_testResult(grouped(false, true, false, false), false, '0100'),
            ht_testResult(grouped(false, true, false, true), false, '0101'),
            ht_testResult(grouped(false, true, true, false), false, '0110'),
            ht_testResult(grouped(false, true, true, true), false, '0111'),
            ht_testResult(grouped(true, false, false, false), false, '1000'),
            ht_testResult(grouped(true, false, false, true), true, '1001'),
            ht_testResult(grouped(true, false, true, false), true, '1010'),
            ht_testResult(grouped(true, false, true, true), true, '1011'),
            ht_testResult(grouped(true, true, false, false), true, '1100'),
            ht_testResult(grouped(true, true, false, true), true, '1101'),
            ht_testResult(grouped(true, true, true, false), true, '1110'),
            ht_testResult(grouped(true, true, true, true), true, '1111')
          ]);
        }
      `),
    ]);
  });

  it('preserves nested mixed groups and exact operand values', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function grouped(a: any, b: any, c: any, d: any): any {
          return a && (b || c || d);
        }

        function nested(a: any, b: any, c: any, d: any, e: any): any {
          return (a || b) && (c || (d && e));
        }

        function _main() {
          const second = { id: 'second' };
          const third = { id: 'third' };
          ht_return([
            ht_testResult(grouped('', 'B', 'C', 'D'), '', 'falsy gate identity'),
            ht_testResult(grouped(true, false, 0, 'D'), 'D', 'mixed false values'),
            ht_testResult(grouped(7, false, true, 'D'), true, 'boolean operand identity'),
            // hs:disable-next-line HS-1163
            ht_testResult(grouped({ id: 'first' }, false, second, third).id, 'second', 'object identity'),
            ht_testResult(nested('', 'B', '', 'D', 'E'), 'E', 'nested right groups'),
            ht_testResult(nested('A', 'B', 'C', 'D', 'E'), 'C', 'nested left and right groups'),
            ht_testResult(nested('', false, 'C', 'D', 'E'), false, 'nested falsy left group')
          ]);
        }
      `),
    ]);
  });

  it('keeps grouped value chains short-circuited', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function record(state: any, label: string, value: any): any {
          // hs:disable-next-line HS-1163
          state.log += label;
          return value;
        }

        function grouped(gate: any, state: any): any {
          return gate && (
            record(state, 'A', '') ||
            record(state, 'B', 'hit') ||
            record(state, 'C', 'late')
          );
        }

        function _main() {
          const blocked = { log: '' };
          const active = { log: '' };
          const blockedResult = grouped('', blocked);
          const activeResult = grouped('go', active);
          ht_return([
            ht_testResult(blockedResult, '', 'outer gate value'),
            ht_testResult(blocked.log, '', 'group not evaluated after falsy gate'),
            ht_testResult(activeResult, 'hit', 'first truthy inner value'),
            ht_testResult(active.log, 'AB', 'inner OR stops after truthy value')
          ]);
        }
      `),
    ]);
  });

  it('keeps strict Boolean receivers grouped and Invalid-safe', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function grouped(a?: boolean, b?: boolean, c?: boolean, d?: boolean): boolean {
          const result: boolean = a && (b || c || d);
          return result;
        }

        function _main() {
          ht_return([
            ht_testResult(grouped(undefined, false, true, false), false, 'invalid outer receiver'),
            ht_testResult(grouped(true, undefined, true, false), true, 'invalid nested receiver'),
            ht_testResult(grouped(true, false, false, false), false, 'all nested values false')
          ]);
        }
      `),
    ]);
  });
});
