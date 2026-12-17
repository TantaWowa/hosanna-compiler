import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Symbol() call expressions', () => {
  it('emits SymbolBasicSupportOnRoku diagnostic', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const k = Symbol('observableAlwaysNotifyFieldKeys');
  ht_return([k]);
}
`
        ),
      ],
      /SymbolBasicSupportOnRoku/
    );
  });

  it('transpiles to hs_symbol in generated BrightScript', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const k = Symbol('observableAlwaysNotifyFieldKeys');
  ht_return([k]);
}
`
      ),
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))!.contents;
    expect(mainSource).toContain('hs_symbol');
    expect(mainSource).toContain('observableAlwaysNotifyFieldKeys');
  });

  it('evaluates Symbol description as string at runtime', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const s: any = Symbol('x');
  const empty: any = Symbol();
  ht_return([
    ht_testResult(s === 'x', true, 'Symbol becomes string on Roku'),
    ht_testResult(empty === '', true, 'no-arg Symbol is empty string')
  ]);
}
`
      ),
    ]);
  });
});
