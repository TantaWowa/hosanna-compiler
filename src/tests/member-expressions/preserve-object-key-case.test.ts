import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const CASE_PRESERVING_CONFIG = {
  transpileOptions: { preserveObjectKeyCase: true }
} as Partial<HsConfig>;

// transpileOptions.preserveObjectKeyCase (opt-in): property WRITES on plain data object
// types (interfaces / type literals) emit bracket notation so the stored AA key keeps its
// exact spelling. BRS dot-assignment stores keys LOWERCASED (item.progressWidth -> key
// "progresswidth"), which breaks JS parity for Object.keys(), hasOwnProperty/`in` checks,
// JSON.stringify and string-path lookups (e.g. UI data-map bindings "${data.progressWidth}").
// Reads keep dot emission — dot-get is case-insensitive, so reads resolve either spelling.
//
// Regression case: client2 assigned item.progressWidth to a data object. The stored
// key became "progresswidth", so a case-sensitive data-map lookup missed the value.
// This test keeps the mixed-case key intact for consumers that require it.

/** Transpile the given files (no runtime) and return a map of basename -> BRS text. */
async function transpileToBrs(files: HsTestFile[], configOverrides: Partial<HsConfig> = CASE_PRESERVING_CONFIG): Promise<Record<string, string>> {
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

const INTERFACE_WRITE_SRC = `// hs:no-module
interface IRowItem {
  contentId: string;
  percentWatched?: number;
  progressWidth?: number;
  rank?: number;
}
function _main() {
  const item: IRowItem = { contentId: 'a' } as any;
  item.progressWidth = 42;
  item.rank = 3;
  const w = item.progressWidth;
}
`;

describe('preserveObjectKeyCase: case-preserving property writes on plain data objects', () => {
  it.each([
    ['interface', `/** @preserveKeyCase false */\ninterface Row { progressWidth: number; }`, 'Row'],
    ['type literal alias', `/** @preserveKeyCase false */\ntype Row = { progressWidth: number };`, 'Row'],
    ['property', `interface Row {\n/** @preserveKeyCase false */\nprogressWidth: number;\n}`, 'Row'],
    ['inherited interface', `/** @preserveKeyCase false */\ninterface Base { progressWidth: number; }\ninterface Row extends Base { id: string; }`, 'Row'],
    ['inherited property', `interface Base {\n/** @preserveKeyCase false */\nprogressWidth: number;\n}\ninterface Row extends Base { id: string; }`, 'Row'],
    ['generic constraint', `/** @preserveKeyCase false */\ninterface Row { progressWidth: number; }`, 'T'],
    ['intersection', `/** @preserveKeyCase false */\ninterface Base { progressWidth: number; }\ntype Row = Base & { id: string };`, 'Row'],
    ['nullable interface', `/** @preserveKeyCase false */\ninterface Row { progressWidth: number; }`, 'Row | undefined']
  ])('honors the local opt-out on a %s', async (_label, declarations, parameterType) => {
    const generic = parameterType === 'T' ? '<T extends Row>' : '';
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', `// hs:no-module
${declarations}
function update${generic}(item: ${parameterType}) {
  if (item) {
    item.progressWidth = 42;
  }
}
`)]))['main.ts'];
    expect(brs).toMatch(/item\.progressWidth = 42/);
    expect(brs).not.toMatch(/item\["progressWidth"\] = 42/);
  });

  it('property opt-out leaves other writes automatic and explicit computed access unchanged', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Row {
  /** @preserveKeyCase false */
  hotCounter: number;
  percentWatched: number;
}
function update(item: Row) {
  item.hotCounter = 1;
  item.percentWatched = 2;
  item['hotCounter'] = 3;
  const value = item.percentWatched;
}
`)]))['main.ts'];
    expect(brs).toMatch(/item\.hotCounter = 1/);
    expect(brs).toMatch(/item\["percentWatched"\] = 2/);
    expect(brs).toMatch(/item\["hotCounter"\] = 3/);
    expect(brs).toMatch(/value = item\.percentWatched/);
  });

  it('keeps native BrightScript snippets untouched', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', `// hs:no-module
declare function hs_native_roku(code: string): void;
function update() {
  hs_native_roku('item.hotCounter = 1');
}
`)]))['main.ts'];
    expect(brs).toContain('item.hotCounter = 1');
    expect(brs).not.toContain('item["hotCounter"]');
  });

  it('flag on: camelCase write on an interface-typed object emits bracket notation', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', INTERFACE_WRITE_SRC)]))['main.ts'];
    expect(brs).toBeTruthy();
    expect(brs, `write must use bracket notation to preserve key case:\n${brs}`).toMatch(/item\["progressWidth"\] = 42/);
    expect(brs).not.toMatch(/item\.progressWidth = 42/);
  });

  it('flag on: all-lowercase property writes keep the dot fast path', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', INTERFACE_WRITE_SRC)]))['main.ts'];
    // "rank" has no uppercase letters — dot-set stores it byte-identically, no bracket needed.
    expect(brs, `all-lowercase write should stay dot-form:\n${brs}`).toMatch(/item\.rank = 3/);
    expect(brs).not.toMatch(/item\["rank"\]/);
  });

  it('flag on: reads keep dot emission (dot-get is case-insensitive)', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', INTERFACE_WRITE_SRC)]))['main.ts'];
    expect(brs, `read should stay dot-form:\n${brs}`).toMatch(/w = item\.progressWidth/);
  });

  it('default: interface-typed camelCase write keeps dot-assignment', async () => {
    const brs = (await transpileToBrs(
      [new HsTestFile('source/main.ts', INTERFACE_WRITE_SRC)],
      {}
    ))['main.ts'];
    expect(brs).toBeTruthy();
    expect(brs, `the default must retain dot-assignment:\n${brs}`).toMatch(/item\.progressWidth = 42/);
    expect(brs).not.toMatch(/item\["progressWidth"\]/);
  });

  it('class instance writes keep current emission (m.field / dot on locals)', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', `// hs:no-module
class ProgressTracker {
  progressWidth = 0;
  update() {
    this.progressWidth = 10;
  }
}
function _main() {
  const t = new ProgressTracker();
  t.progressWidth = 20;
}
`)]))['main.ts'];
    expect(brs).toBeTruthy();
    // Class-typed targets are excluded: transpiled class instances are case-insensitive-mode
    // AAs where key case is unobservable, so they keep the dot fast path.
    expect(brs, `class instance write should stay dot-form:\n${brs}`).toMatch(/t\.progressWidth = 20/);
    expect(brs).toMatch(/m\.progressWidth = 10/);
    expect(brs).not.toMatch(/t\["progressWidth"\]/);
  });

  it('compound assignment and update expressions write via bracket but READ via dot (legacy-key safe)', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface ICounter {
  hitCount?: number;
}
function _main() {
  const c: ICounter = { hitCount: 0 } as any;
  c.hitCount += 2;
  c.hitCount++;
}
`)]))['main.ts'];
    expect(brs).toBeTruthy();
    // Write side: bracket (exact-case key). Read side: dot (case-insensitive, so a legacy
    // lowercased key written by an older build is still found instead of reading invalid).
    expect(brs, `compound assignment must capture receiver/value and preserve key case:\n${brs}`).toMatch(/(hs_tmp_\d+) = c\s+(hs_tmp_\d+) = \1\.hitCount\s+\1\["hitCount"\] = \2 \+ \(2\)/);
    expect(brs, `update expression must expand to bracket-write / dot-read:\n${brs}`).toMatch(/c\["hitCount"\]\s*=\s*c\.hitCount\s*\+\s*1/);
    expect(brs).not.toMatch(/c\.hitCount\s*\+?=/);
    expect(brs).not.toMatch(/c\["hitCount"\]\s*=\s*c\["hitCount"\]/);
  });

  it('generic helpers constrained to a plain data interface get bracket writes (T extends IRowItem)', async () => {
    const brs = (await transpileToBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface IRowItem {
  contentId: string;
  progressWidth?: number;
}
function setProgress<T extends IRowItem>(item: T): void {
  item.progressWidth = 42;
}
function _main() {
  const item: IRowItem = { contentId: 'a' } as any;
  setProgress(item);
}
`)]))['main.ts'];
    expect(brs).toBeTruthy();
    // The write target is typed as the type parameter T; the base constraint (IRowItem)
    // must be resolved so the write still preserves key case.
    expect(brs, `generic-constrained write must use bracket notation:\n${brs}`).toMatch(/item\["progressWidth"\] = 42/);
    expect(brs).not.toMatch(/item\.progressWidth = 42/);
  });

  it('runtime: compound assignment still reads a legacy lowercased key seeded by an older build', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IRowItem {
          contentId?: string;
          progressWidth?: number;
        }
        function _main() {
          // Simulates data written by a pre-fix build: dot-assignment stored the key lowercased.
          const legacy: Record<string, number> = {} as any;
          legacy['progresswidth'] = 5;
          const item: IRowItem = legacy as any;
          // Read side must find the legacy key via case-insensitive dot-get (5), then the
          // write stores the exact-case key with the result.
          item.progressWidth += 1;
          ht_return([
            ht_testResult(item.progressWidth, 6, 'compound read found legacy lowercased key'),
            ht_testResult(Object.keys(item).includes('progressWidth'), true, 'write stored exact-case key')
          ]);
        }
      `)
    ], undefined, true, undefined, false, CASE_PRESERVING_CONFIG);
  });

  it('JsonData / Record targets are unaffected (always bracket, reads and writes)', async () => {
    const brs = (await transpileToBrs(
      [new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const rec: Record<string, number> = {} as any;
  rec.FooBar = 1;
  const v = rec.FooBar;
}
`)],
      { transpileOptions: { preserveObjectKeyCase: false } } as Partial<HsConfig>
    ))['main.ts'];
    // Even with preserveObjectKeyCase off, the pre-existing JsonData/Record rule still applies.
    expect(brs).toMatch(/rec\["FooBar"\] = 1/);
    expect(brs).toMatch(/v = rec\["FooBar"\]/);
  });

  it('runtime: value written via interface write reads back correctly', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        interface IRowItem {
          contentId: string;
          progressWidth?: number;
        }
        function _main() {
          const item: IRowItem = { contentId: 'a' } as any;
          item.progressWidth = 42;
          ht_return([
            ht_testResult(item.progressWidth, 42, 'read back via dot-get'),
            ht_testResult(Object.keys(item).includes('progressWidth'), true, 'Object.keys sees exact-case key')
          ]);
        }
      `)
    ], undefined, true, undefined, false, CASE_PRESERVING_CONFIG);
  });
});
