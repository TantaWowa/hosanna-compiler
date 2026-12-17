import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Number parsing parity', () => {
  it('parseInt truncates decimals and parses with suffix', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const out = [
            ht_testResult(parseInt("12.5") ?? 0, 12, 'parseInt decimals'),
            ht_testResult(parseInt("12.5px") ?? 0, 12, 'parseInt with suffix'),
            ht_testResult(parseInt("0px") ?? 0, 0, 'parseInt zero with suffix'),
            ht_testResult(parseInt("0") ?? 0, 0, 'parseInt zero'),
            ht_testResult(parseInt("0x10") ?? 0, 16, 'hex prefix'),
            ht_testResult(parseInt("010", 10) ?? 0, 10, 'explicit base 10 no octal')
          ];
          ht_return(out);
        }
      `)
    ]);
  });

  it('parseFloat accepts leading numeric and zero with suffix', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const out = [
            ht_testResult(parseFloat("12.5px") ?? 0, 12.5, 'parseFloat with suffix'),
            ht_testResult(parseFloat("0px") ?? 0, 0, 'parseFloat zero with suffix'),
            ht_testResult(parseFloat(" .5 ") ?? 0, 0.5, 'leading dot')
          ];
          ht_return(out);
        }
      `)
    ]);
  });

  it('primitive float type is treated as number in equality bucket', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const a = 1.5; const b = 1.5;
          const out = [
            ht_testResult(a === b, true, 'float === float'),
            ht_testResult(typeof a === "number", true, 'float typeof number')
          ];
          ht_return(out);
        }
      `)
    ]);
  });
});


