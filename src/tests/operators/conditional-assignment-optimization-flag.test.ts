import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// transpileOptions.optimizeConditionalAssignments kill switch: when false, the shared
// getLiftableAssignmentContext gate bails, so `x = a ?? b` and `x = c ? a : b` fall back
// to the always-correct hs_coalesce / hs_ternary expression forms instead of the lifted
// if/else statement (default/absent = lifting on). Both paths are behaviourally identical.

/** Transpile the given files (no runtime) and return a map of basename -> BRS text. */
async function transpileToBrs(files: HsTestFile[], configOverrides: Partial<HsConfig> = {}): Promise<Record<string, string>> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, configOverrides);
    const out: Record<string, string> = {};
    for (const f of Object.values((builder.program as any).files) as any[]) {
      const base = String(f.srcPath).split('/').pop();
      out[base] = f.transpiledCode || '';
    }
    return out;
  } finally {
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

const NULLISH_SRC = `// hs:no-module
function make(): any { return undefined; }
function _main() {
  let x: any = 0;
  const a: any = make();
  x = a ?? 7;
}
`;

const TERNARY_SRC = `// hs:no-module
function _main() {
  let x: any = 0;
  const c = true;
  x = c ? 1 : 2;
}
`;

describe('conditional-assignment lifting — optimizeConditionalAssignments flag (static BRS)', () => {
  it('default: `x = a ?? b` lifts to an if/else (no hs_coalesce call)', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', NULLISH_SRC)]))['main.ts'];
    expect(brs).toBeTruthy();
    expect(/<> invalid/.test(brs), `expected lifted if/else form:\n${brs}`).toBe(true);
    expect(/hs_coalesce\(/.test(brs), `default must not emit hs_coalesce:\n${brs}`).toBe(false);
  });

  it('flag false: `x = a ?? b` falls back to hs_coalesce (no lift)', async () => {
    const brs = (await transpileToBrs(
      [new HsTestFile('source/main.ts', NULLISH_SRC)],
      { transpileOptions: { optimizeConditionalAssignments: false } }
    ))['main.ts'];
    expect(brs).toBeTruthy();
    expect(/hs_coalesce\(/.test(brs), `flag off must emit hs_coalesce:\n${brs}`).toBe(true);
  });

  it('default: `x = c ? a : b` lifts to an if/else (no hs_ternary call)', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', TERNARY_SRC)]))['main.ts'];
    expect(brs).toBeTruthy();
    expect(/\bif (?:hs_truthy\()?c(?:\))? then\b/.test(brs), `expected lifted ternary form:\n${brs}`).toBe(true);
    expect(/hs_ternary\(/.test(brs), `default must not emit hs_ternary:\n${brs}`).toBe(false);
  });

  it('flag false: `x = c ? a : b` falls back to hs_ternary (no lift)', async () => {
    const brs = (await transpileToBrs(
      [new HsTestFile('source/main.ts', TERNARY_SRC)],
      { transpileOptions: { optimizeConditionalAssignments: false } }
    ))['main.ts'];
    expect(brs).toBeTruthy();
    expect(/hs_ternary\(/.test(brs), `flag off must emit hs_ternary:\n${brs}`).toBe(true);
  });
});

describe('conditional-assignment lifting — runtime parity across the flag', () => {
  const parityMain = () => new HsTestFile('source/main.ts', `// hs:no-module
function make(): any { return undefined; }
function _main() {
  let x: any = 0;
  const a: any = make();
  x = a ?? 7;
  let y: any = 1;
  const c = false;
  y = c ? 10 : 20;
  ht_return([
    ht_testResult(x, 7, "?? assignment picks fallback"),
    ht_testResult(y, 20, "ternary assignment picks alternate")
  ]);
}
`);

  it('lifted (default) and expression-form (flag off) produce identical results', async () => {
    // Lifting ON (default).
    await transpileAndRunBrs([parityMain()]);
    // Lifting OFF — same asserted results via hs_coalesce / hs_ternary.
    await transpileAndRunBrs(
      [parityMain()],
      undefined, true, undefined, false,
      { transpileOptions: { optimizeConditionalAssignments: false } }
    );
  });
});
