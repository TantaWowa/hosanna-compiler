import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import {
  transpileAndExpectWarnings,
  transpileAndRunBrs,
  getBridgeFiles,
} from '../../test-utils/test-utils';
import { ProgramBuilder } from '../../ProgramBuilder';

describe('unsigned right shift (>>>)', () => {
  it('emits HS-1119 warning and lowers to hs_unsigned_right_shift', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const n = -1;
  const u = n >>> 0;
  ht_return([ht_testResult(u > 2147483647 && n === -1, true)]);
}
`
        ),
      ],
      /UnsignedRightShiftPolyfill/
    );
  });

  it('transpiles and runs >>> 0 (ToUint32)', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const n = -1;
  const u = n >>> 0;
  ht_return([ht_testResult(u > 2147483647 && n === -1, true)]);
}
`
      ),
    ]);
  });

  it('transpiles and runs arbitrary shift', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const a = 256 >>> 8;
  const b = 16 >>> 2;
  ht_return([ht_testResult(a, 1), ht_testResult(b, 4)]);
}
`
      ),
    ]);
  });

  it('suppresses HS-1119 with hs:disable-next-line', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const n = 1;
  // hs:disable-next-line HS-1119
  const u = n >>> 0;
  ht_return([ht_testResult(u, 1)]);
}
`
      ),
      ...getBridgeFiles(),
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1119 = diagnostics.filter((d) => String(d.code) === 'HS-1119' || d.message?.includes('UnsignedRightShiftPolyfill'));
    expect(hs1119).toHaveLength(0);
  });

  it('suppresses HS-1119 with eslint-disable-next-line @hosanna-eslint/no-unsigned-right-shift', async () => {
    const builder = new ProgramBuilder();
    const files = [
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const n = 1;
  // eslint-disable-next-line @hosanna-eslint/no-unsigned-right-shift
  const u = n >>> 0;
  ht_return([ht_testResult(u, 1)]);
}
`
      ),
      ...getBridgeFiles(),
    ];
    await builder.runTestFiles(files, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const hs1119 = diagnostics.filter((d) => String(d.code) === 'HS-1119' || d.message?.includes('UnsignedRightShiftPolyfill'));
    expect(hs1119).toHaveLength(0);
  });
});
