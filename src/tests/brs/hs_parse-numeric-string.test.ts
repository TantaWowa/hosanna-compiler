import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('hs_parseInt/hs_parseFloat numeric string handling', async () => {
  it('parses leading-zero decimal strings', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const a = Number.parseInt("00") ?? 0;
          const b = Number.parseInt("000") ?? 0;
          const c = Number.parseFloat("00") ?? 0;
          const d = Number.parseFloat("000.00") ?? 0;
          ht_return([
            ht_testResult(a, 0, 'parseInt("00")'),
            ht_testResult(b, 0, 'parseInt("000")'),
            ht_testResult(c, 0, 'parseFloat("00")'),
            ht_testResult(d, 0, 'parseFloat("000.00")')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    expect(mainSource).toContain('hs_parseInt');
    expect(mainSource).toContain('hs_parseFloat');
  });

  it('parses hex, octal, binary with prefixes', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const hx = parseInt("0xFF") ?? 0;
          const oc = parseInt("0o10") ?? 0;
          const bi = parseInt("0b1010") ?? 0;
          ht_return([
            ht_testResult(hx, 255, 'hex 0xFF'),
            ht_testResult(oc, 8, 'oct 0o10'),
            ht_testResult(bi, 10, 'bin 0b1010')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    expect(mainSource).toContain('hs_parseInt');
  });

  it('respects explicit radix argument', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const hx = parseInt("ff", 16) ?? 0;
          const oc = parseInt("10", 8) ?? 0;
          const bi = parseInt("1010", 2) ?? 0;
          ht_return([
            ht_testResult(hx, 255, 'radix=16'),
            ht_testResult(oc, 8, 'radix=8'),
            ht_testResult(bi, 10, 'radix=2')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    expect(mainSource).toContain('hs_parseInt');
  });
});


