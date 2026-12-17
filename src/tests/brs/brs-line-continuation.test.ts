import { describe, expect, it } from 'vitest';
import { BrsExitReason, HsTestResult, HsTestScenario } from '../../test-utils/brs-runner';
import { HsTestFile } from '../../HsFile';

/**
 * Verifies that the BRS emulator (brs-engine) supports BrightScript's underscore (_)
 * line continuation feature, which allows splitting long lines across multiple physical
 * lines while keeping each line under the 255-character limit.
 *
 * NOTE: As of this test, brs-engine does NOT support line continuation - it reports
 * "Expected statement or function call, but received an expression" when encountering
 * a continuation line. This test is skipped until brs-engine adds support.
 */
describe('BRS emulator: line continuation (_)', async () => {
  it.skip('supports underscore line continuation in expressions (brs-engine does not support _ yet)', async () => {
    const mainFile = new HsTestFile(
      'source/main.brs',
      `sub main()
  a = 1 + _
  2
  print a
end sub`
    );
    mainFile.isPreTranspiled = true;

    const suite = new HsTestScenario(
      expect.getState().currentTestName ?? 'line continuation',
      [mainFile],
      new HsTestResult(BrsExitReason.Ok, ' 3\r\n')
    );
    await suite.run('line continuation', true);
  });
});
