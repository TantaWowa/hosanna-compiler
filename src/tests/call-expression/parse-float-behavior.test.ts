import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('parseFloat behavior', async () => {
  it('parses common decimal strings and ignores trailing junk', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          ht_return([
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14'), 3.14, '3.14'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('-0.5'), -0.5, '-0.5'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('  42  '), 42, 'trimmed 42'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('123abc'), 123, 'trailing junk'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('abc'), undefined, 'invalid returns undefined')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
    expect(mainSource).toContain('hs_parseFloat');
  });

  it('parses exponent notation', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          ht_return([
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14e2'), 314, '3.14e2'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14e-2'), 0.0314, '3.14e-2'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14e+2'), 314, '3.14e+2'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14e'), 3.14, '3.14e partially valid'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14e-'), 3.14, '3.14e- partially valid'),
            // hs:disable-next-line HS-1105
            ht_testResult(parseFloat('3.14e+'), 3.14, '3.14e+ partially valid')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
    expect(mainSource).toContain('hs_parseFloat');
  });

  it('supports Number.parseFloat as an alias', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          ht_return([
            // hs:disable-next-line HS-1105
            ht_testResult(Number.parseFloat('123.45'), 123.45, 'Number.parseFloat'),
            // hs:disable-next-line HS-1105
            ht_testResult(Number.parseFloat('abc'), undefined, 'Number.parseFloat invalid')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
    expect(mainSource).toContain('hs_parseFloat');
  });
});


