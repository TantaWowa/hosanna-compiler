import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Previously a closure writing to a captured bare local was rejected with
// ClosureVariableModification (HS-1023) to prevent invalid BRS (&h02).
// Live lexical binding cells now lower synchronous bare local writes cleanly.

describe('closure writing a captured bare local', () => {
  it('boxes the bare local into a live cell and compiles to valid BRS', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  let seed = 7;
  const advance = () => {
    seed = (seed * 16807 + 12345) % 2147483647;
    return seed;
  };
  const a = advance();
  const b = advance();
  ht_return([
    ht_testResult(a > 0, true),
    ht_testResult(b > 0, true),
    ht_testResult(a === b, false),
    ht_testResult(seed, b),
  ]);
}
`)
    ], undefined, false);
  });

  it('object-hoisted counter (the documented workaround) compiles and runs', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const ref = { seed: 7 };
  const advance = () => {
    ref.seed = (ref.seed * 16807 + 12345) % 2147483647;
    return ref.seed;
  };
  const a = advance();
  const b = advance();
  ht_return([
    ht_testResult(a > 0, true),
    ht_testResult(a === b, false),
  ]);
}
`)
    ], undefined, false);
  });
});
