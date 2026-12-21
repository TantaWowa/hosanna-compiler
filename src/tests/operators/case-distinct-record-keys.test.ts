import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import type { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getBrsFile(files: HsTestFile[], filePath: string): string {
  return files.find((file) => file.path === filePath)?.contents ?? '';
}

function sorted(values: string[]): string[] {
  return [...values].sort();
}

describe('Case-distinct keys in TypeScript records and object spreads', () => {
  it('matches TypeScript for the ticket sample across insertion, lookup, spread, and Object.keys', async () => {
    const tsRunSample = () => {
      const keys: Record<string, number> = {};
      keys['Lit_m'] = 1;
      keys['Lit_M'] = 2;
      const spread = { ...keys, ok: 3 };
      return {
        values: [keys['Lit_m'], keys['Lit_M'], spread['Lit_m'], spread['Lit_M']],
        recordKeys: sorted(Object.keys(keys)),
        spreadKeys: sorted(Object.keys(spread)),
        okValue: spread.ok,
      };
    };

    const expected = tsRunSample();
    expect(expected.values).toEqual([1, 2, 1, 2]);
    expect(expected.recordKeys).toEqual(['Lit_M', 'Lit_m']);
    expect(expected.spreadKeys).toEqual(['Lit_M', 'Lit_m', 'ok']);
    expect(expected.okValue).toBe(3);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/sample.ts',
        `export function runSample() {
  const keys: Record<string, number> = {};
  keys['Lit_m'] = 1;
  keys['Lit_M'] = 2;
  const spread = { ...keys, ok: 3 };
  return [keys['Lit_m'], keys['Lit_M'], spread['Lit_m'], spread['Lit_M']];
}

export function runSampleKeys() {
  const keys: Record<string, number> = {};
  keys['Lit_m'] = 1;
  keys['Lit_M'] = 2;
  const spread = { ...keys, ok: 3 };
  return {
    recordKeys: Object.keys(keys).sort(),
    spreadKeys: Object.keys(spread).sort(),
    okValue: spread.ok,
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runSample, runSampleKeys } from './sample';

function _main() {
  const keyInfo = runSampleKeys();
  ht_return([
    ht_testResult(runSample(), ${JSON.stringify(expected.values)}, 'runSample returns [1, 2, 1, 2]'),
    ht_testResult(keyInfo.recordKeys, ${JSON.stringify(expected.recordKeys)}, 'Object.keys(keys) preserves exact case'),
    ht_testResult(keyInfo.spreadKeys, ${JSON.stringify(expected.spreadKeys)}, 'Object.keys(spread) preserves exact case'),
    ht_testResult(keyInfo.okValue, ${JSON.stringify(expected.okValue)}, 'spread.ok is preserved'),
  ]);
}
`
      ),
    ]);

    const sampleBrs = getBrsFile(suite.files, 'source/sample.brs');
    // Empty record allocates one AA via hs_create_record() (0 additional allocations).
    expect(sampleBrs).toContain('keys = hs_create_record()');
    // Spread enables case-sensitive mode on the existing result AA (0 additional allocations).
    expect(sampleBrs).toContain('hs_ordered_spread_object([keys,');
    expect(sampleBrs).toMatch(/hs_ordered_spread_object\([\s\S]*?,\s*true\)/);
  });

  it('covers dynamic keys, mutations, deletions, membership checks, computed properties, and Object helpers', async () => {
    const tsDynamicScenarios = () => {
      const lower = 'Lit_m';
      const upper = 'Lit_M';
      const missing = 'lit_m';

      const keys: Record<string, number> = {};
      keys[lower] = 10;
      keys[upper] = 20;

      const updated: Record<string, number> = { ...keys };
      updated[lower] = 11;

      const afterDelete: Record<string, number> = { ...keys };
      delete afterDelete[lower];

      const populated: Record<string, number> = { Lit_m: 1, Lit_M: 2 };
      const singleThenAdded: Record<string, number> = { Lit_m: 1 };
      singleThenAdded[upper] = 2;

      const asserted = {} as Record<string, number>;
      asserted[lower] = 3;
      asserted[upper] = 4;

      const computedLiteral = { [lower]: 30, [upper]: 40 };
      const computedSpread = { ...keys, [lower]: 100, [upper]: 200 };

      const fromEntries = Object.fromEntries([
        [lower, 50],
        [upper, 60],
      ]);

      const directLiteral = { Lit_m: 7, Lit_M: 8 };

      const shadowed: Record<string, number> = {
        count: 1,
        Count: 2,
        keys: 3,
        Keys: 4,
        doesExist: 5,
        SetModeCaseSensitive: 6,
      };

      const forInKeys: string[] = [];
      for (const k in keys) {
        forInKeys.push(k);
      }

      return {
        dynReads: [keys[lower], keys[upper], keys[missing]],
        updatedReads: [updated[lower], updated[upper]],
        afterDeleteReads: [afterDelete[lower], afterDelete[upper], Object.keys(afterDelete)],
        populatedReads: [populated['Lit_m'], populated['Lit_M'], sorted(Object.keys(populated))],
        singleThenAddedReads: [singleThenAdded['Lit_m'], singleThenAdded['Lit_M']],
        assertedReads: [asserted[lower], asserted[upper]],
        computedLiteralReads: [computedLiteral[lower], computedLiteral[upper], sorted(Object.keys(computedLiteral))],
        computedSpreadReads: [computedSpread[lower], computedSpread[upper], sorted(Object.keys(computedSpread))],
        fromEntriesReads: [fromEntries[lower], fromEntries[upper], sorted(Object.keys(fromEntries))],
        directLiteralReads: [directLiteral.Lit_m, directLiteral.Lit_M, directLiteral['Lit_m'], directLiteral['Lit_M']],
        shadowedReads: [
          shadowed['count'],
          shadowed['Count'],
          shadowed['keys'],
          shadowed['Keys'],
          shadowed['doesExist'],
          shadowed['SetModeCaseSensitive'],
        ],
        membership: [
          lower in keys,
          upper in keys,
          missing in keys,
          Object.keys(keys).includes(lower),
          Object.keys(keys).includes(upper),
          Object.keys(keys).includes(missing),
        ],
        valuesSorted: [...Object.values(keys)].sort((a, b) => a - b),
        entryCount: Object.entries(keys).length,
        forInSorted: sorted(forInKeys),
      };
    };

    const expected = tsDynamicScenarios();
    expect(expected.dynReads).toEqual([10, 20, undefined]);
    expect(expected.updatedReads).toEqual([11, 20]);
    expect(expected.afterDeleteReads).toEqual([undefined, 20, ['Lit_M']]);
    expect(expected.populatedReads).toEqual([1, 2, ['Lit_M', 'Lit_m']]);
    expect(expected.singleThenAddedReads).toEqual([1, 2]);
    expect(expected.assertedReads).toEqual([3, 4]);
    expect(expected.computedLiteralReads).toEqual([30, 40, ['Lit_M', 'Lit_m']]);
    expect(expected.computedSpreadReads).toEqual([100, 200, ['Lit_M', 'Lit_m']]);
    expect(expected.fromEntriesReads).toEqual([50, 60, ['Lit_M', 'Lit_m']]);
    expect(expected.directLiteralReads).toEqual([7, 8, 7, 8]);
    expect(expected.shadowedReads).toEqual([1, 2, 3, 4, 5, 6]);
    expect(expected.membership).toEqual([true, true, false, true, true, false]);
    expect(expected.valuesSorted).toEqual([10, 20]);
    expect(expected.entryCount).toBe(2);
    expect(expected.forInSorted).toEqual(['Lit_M', 'Lit_m']);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const lower: string = 'Lit_m';
  const upper: string = 'Lit_M';
  const missing: string = 'lit_m';

  const keys: Record<string, number> = {};
  keys[lower] = 10;
  keys[upper] = 20;

  const updated: Record<string, number> = { ...keys };
  updated[lower] = 11;

  const afterDelete: Record<string, number> = { ...keys };
  delete afterDelete[lower];

  const populated: Record<string, number> = { Lit_m: 1, Lit_M: 2 };
  const singleThenAdded: Record<string, number> = { Lit_m: 1 };
  singleThenAdded[upper] = 2;

  const asserted = {} as Record<string, number>;
  asserted[lower] = 3;
  asserted[upper] = 4;

  const computedLiteral = { [lower]: 30, [upper]: 40 };
  const computedSpread = { ...keys, [lower]: 100, [upper]: 200 };

  const fromEntries = Object.fromEntries([
    [lower, 50],
    [upper, 60],
  ]);

  const directLiteral = { Lit_m: 7, Lit_M: 8 };

  const shadowed: Record<string, number> = {
    count: 1,
    Count: 2,
    keys: 3,
    Keys: 4,
    doesExist: 5,
    SetModeCaseSensitive: 6,
  };

  const forInKeys: string[] = [];
  for (const k in keys) {
    forInKeys.push(k);
  }

  const vals = Object.values(keys);
  vals.sort((a, b) => a - b);

  ht_return([
    ht_testResult([keys[lower], keys[upper], keys[missing]], [10, 20, undefined], 'dynamic reads'),
    ht_testResult([updated[lower], updated[upper]], [11, 20], 'dynamic update'),
    ht_testResult([afterDelete[lower], afterDelete[upper], Object.keys(afterDelete)], [undefined, 20, ['Lit_M']], 'dynamic delete'),
    ht_testResult([populated['Lit_m'], populated['Lit_M'], Object.keys(populated).sort()], [1, 2, ['Lit_M', 'Lit_m']], 'populated record literal'),
    ht_testResult([singleThenAdded['Lit_m'], singleThenAdded['Lit_M']], [1, 2], 'single-key record literal then case-distinct write'),
    ht_testResult([asserted[lower], asserted[upper]], [3, 4], 'as Record assertion'),
    ht_testResult([computedLiteral[lower], computedLiteral[upper], Object.keys(computedLiteral).sort()], [30, 40, ['Lit_M', 'Lit_m']], 'computed property literal'),
    ht_testResult([computedSpread[lower], computedSpread[upper], Object.keys(computedSpread).sort()], [100, 200, ['Lit_M', 'Lit_m']], 'computed property in spread'),
    ht_testResult([fromEntries[lower], fromEntries[upper], Object.keys(fromEntries).sort()], [50, 60, ['Lit_M', 'Lit_m']], 'Object.fromEntries case-distinct'),
    ht_testResult([directLiteral.Lit_m, directLiteral.Lit_M, directLiteral['Lit_m'], directLiteral['Lit_M']], [7, 8, 7, 8], 'direct case-colliding literal'),
    ht_testResult(
      [shadowed['count'], shadowed['Count'], shadowed['keys'], shadowed['Keys'], shadowed['doesExist'], shadowed['SetModeCaseSensitive']],
      [1, 2, 3, 4, 5, 6],
      'AA method-name keys'
    ),
    ht_testResult(
      [
        lower in keys,
        upper in keys,
        missing in keys,
        Object.keys(keys).includes(lower),
        Object.keys(keys).includes(upper),
        Object.keys(keys).includes(missing),
      ],
      [true, true, false, true, true, false],
      'in and Object.keys().includes()'
    ),
    ht_testResult(vals, [10, 20], 'Object.values'),
    ht_testResult(Object.entries(keys).length, 2, 'Object.entries count'),
    ht_testResult(forInKeys.sort(), ['Lit_M', 'Lit_m'], 'for..in visits both case variants'),
  ]);
}
`
      ),
    ]);

    const mainBrs = getBrsFile(suite.files, 'source/main.brs');
    // Small static records preserve key case without allocating a pair array.
    expect(mainBrs).toContain('hs_create_small_record("Lit_m", 1, "Lit_M", 2)');
    // Direct case-colliding object literal forces bracket access even for dot syntax.
    expect(mainBrs).toContain('directLiteral["Lit_m"]');
    expect(mainBrs).toContain('directLiteral["Lit_M"]');
  });

  it('preserves independent case-distinct keys across object spread overrides and multi-record merges', async () => {
    const tsSpreads = () => {
      const keys: Record<string, number> = {};
      keys['Lit_m'] = 1;
      keys['Lit_M'] = 2;

      const beforeOverride = { ok: 3, ...keys };
      const overrideLower = { ...keys, Lit_m: 10 };
      const overrideUpper = { ...keys, Lit_M: 20 };

      const left: Record<string, number> = { Lit_m: 100 };
      const right: Record<string, number> = { Lit_M: 200 };
      const mergedRecords = { ...left, ...right };

      const plainA = { Lit_m: 5 };
      const plainB = { Lit_M: 6 };
      const mergedPlainCollision = { ...plainA, ...plainB };

      return {
        beforeOverride: [beforeOverride['Lit_m'], beforeOverride['Lit_M'], beforeOverride.ok],
        overrideLower: [overrideLower['Lit_m'], overrideLower['Lit_M']],
        overrideUpper: [overrideUpper['Lit_m'], overrideUpper['Lit_M']],
        mergedRecords: [mergedRecords['Lit_m'], mergedRecords['Lit_M'], sorted(Object.keys(mergedRecords))],
        mergedPlainCollision: [mergedPlainCollision.Lit_m, mergedPlainCollision.Lit_M],
      };
    };

    const expected = tsSpreads();
    expect(expected.beforeOverride).toEqual([1, 2, 3]);
    expect(expected.overrideLower).toEqual([10, 2]);
    expect(expected.overrideUpper).toEqual([1, 20]);
    expect(expected.mergedRecords).toEqual([100, 200, ['Lit_M', 'Lit_m']]);
    expect(expected.mergedPlainCollision).toEqual([5, 6]);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const keys: Record<string, number> = {};
  keys['Lit_m'] = 1;
  keys['Lit_M'] = 2;

  const beforeOverride = { ok: 3, ...keys };
  const overrideLower = { ...keys, Lit_m: 10 };
  const overrideUpper = { ...keys, Lit_M: 20 };

  const left: Record<string, number> = { Lit_m: 100 };
  const right: Record<string, number> = { Lit_M: 200 };
  const mergedRecords = { ...left, ...right };

  const plainA = { Lit_m: 5 };
  const plainB = { Lit_M: 6 };
  const mergedPlainCollision = { ...plainA, ...plainB };

  ht_return([
    ht_testResult([beforeOverride['Lit_m'], beforeOverride['Lit_M'], beforeOverride.ok], ${JSON.stringify(expected.beforeOverride)}, 'prefix literal + spread'),
    ht_testResult([overrideLower['Lit_m'], overrideLower['Lit_M']], ${JSON.stringify(expected.overrideLower)}, 'override lowercase only'),
    ht_testResult([overrideUpper['Lit_m'], overrideUpper['Lit_M']], ${JSON.stringify(expected.overrideUpper)}, 'override uppercase only'),
    ht_testResult([mergedRecords['Lit_m'], mergedRecords['Lit_M'], Object.keys(mergedRecords).sort()], ${JSON.stringify(expected.mergedRecords)}, 'merge two records'),
    ht_testResult([mergedPlainCollision.Lit_m, mergedPlainCollision.Lit_M], ${JSON.stringify(expected.mergedPlainCollision)}, 'merge two plain objects with case-colliding keys'),
  ]);
}
`
      ),
    ]);
  });

  it('preserves case-insensitive access and zero extra allocations for SceneGraph APIs, plain objects, and BrightScript interop', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/sg-types.ts',
        `export interface ISGROSGNode {
  setFields(fields: Record<string, any>): void;
  addFields(fields: Record<string, any>): void;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { ISGROSGNode } from './sg-types';

declare function hs_native_roku(code: string): any;

interface ProfileConfig {
  theme: string;
  autoPlayNextEpisode: boolean;
}

function applySceneGraphFields(node: ISGROSGNode) {
  node.setFields({ visible: true, width: 100 });
}

function _main() {
  const cfg: ProfileConfig = { theme: 'dark', autoPlayNextEpisode: false };
  const merged: ProfileConfig = { ...cfg, autoPlayNextEpisode: true };
  merged.autoPlayNextEpisode = false;

  const anyBag: any = { NativeField: 'ok' };
  const legacyInterop: Record<string, any> = {} as any;
  legacyInterop['NativeKey'] = 'hello';

  let brsMixedLookup = '';
  let brsMergedLookup = true;
  let brsLegacyLookup = '';
  let sgFieldsApplied = false;
  hs_native_roku(\`
    brsMixedLookup = anyBag["nativefield"]
    brsMergedLookup = merged.AUTOPLAYNEXTEPISODE
    brsLegacyLookup = legacyInterop["nativekey"]
    fakeNode = {
      fields: {}
      setFields: function(f)
        m.fields.append(f)
      end function
    }
    applySceneGraphFields(fakeNode)
    sgFieldsApplied = fakeNode.fields["VISIBLE"] = true and fakeNode.fields["WIDTH"] = 100
  \`);

  ht_return([
    ht_testResult(merged.autoPlayNextEpisode, false, 'plain spread dot-write updates in place'),
    ht_testResult(Object.keys(merged).length, 2, 'plain spread dot-write does not create duplicate keys'),
    ht_testResult(brsMixedLookup, 'ok', 'plain any object stays case-insensitive for BRS interop'),
    ht_testResult(brsMergedLookup, false, 'plain spread stays case-insensitive for BRS dot lookup'),
    ht_testResult(brsLegacyLookup, 'hello', 'as any escape hatch stays case-insensitive'),
    ht_testResult(sgFieldsApplied, true, 'SceneGraph setFields keeps case-insensitive AA literal'),
  ]);
}
`
      ),
    ]);

    const mainBrs = getBrsFile(suite.files, 'source/main.brs');
    // Plain fixed-shape objects, plain spreads, as-any escape hatch, and SG node field bags
    // must emit ordinary AAs without case-sensitive records or temporary property objects.
    expect(mainBrs).not.toContain('hs_create_record');
    expect(mainBrs).not.toContain('hs_create_small_record');
    expect(mainBrs).toContain('hs_override_object(hs_copy_spread_object(cfg), "autoPlayNextEpisode", true)');
    expect(mainBrs).not.toMatch(/hs_ordered_spread_object\([\s\S]*?,\s*true\)/);
  });

  it('keeps opt-in async/await behavior compatible with case-distinct records and spreads', async () => {
    const promisesStub = fs.readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');
    await transpileAndRunBrs(
      [
        new HsTestFile('source/promises.ts', promisesStub),
        new HsTestFile(
          'source/sample.ts',
          `import { HsPromise } from './promises';

async function delayValue(n: number): Promise<number> {
  return n;
}

export async function runAsyncSample(): Promise<number[]> {
  const keys: Record<string, number> = {};
  keys['Lit_m'] = await delayValue(1);
  keys['Lit_M'] = await delayValue(2);
  const spread = { ...keys, ok: 3 };
  void HsPromise;
  return [keys['Lit_m'], keys['Lit_M'], spread['Lit_m'], spread['Lit_M']];
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { runAsyncSample } from './sample';

function _main() {
  const out: { values?: number[] } = { values: undefined };
  runAsyncSample().then((values) => {
    out.values = values;
  });
  ht_asyncDrain();
  ht_return([
    ht_testResult(out.values, [1, 2, 1, 2], 'async runSample preserves case-distinct keys'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      ASYNC_ON
    );
  });
});
