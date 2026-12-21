import os from 'os';
import path from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import {
  ALL_WORKLOADS,
  CORE_WORKLOADS,
  DEFAULT_WORKLOADS,
  OPT_IN_WORKLOADS,
  executeWorkload,
  filterWorkloads,
  findBenchmarkBaseline,
  findStoredFeatureBaseline,
  getWorkloadsByGroup,
  loadBenchmarkBaselines,
  parseBenchmarkCliArgs,
  runBenchmarks,
  type BenchmarkWorkload,
} from '../../benchmarks';

const ISOLATED_NO_BASELINE_PATH = path.join(
  os.tmpdir(),
  'hosanna-bench-workloads-test-no-baseline.json',
);

const EXPECTED_CORE_IDS = [
  'closures',
  'equality',
  'string-guards',
  'control-flow',
  'calls',
  'arrays',
  'strings',
  'objects',
  'classes',
  'operators',
  'numeric',
  'try-finally',
  'finally-return',
];

const EXPECTED_OPT_IN_IDS = ['async-await', 'strict-object-equality'];

describe('benchmark workloads: registry, groups, and CLI filtering', () => {
  it('registers all core feature categories and separates opt-in main-only workloads', () => {
    expect(DEFAULT_WORKLOADS).toEqual(CORE_WORKLOADS);
    expect(CORE_WORKLOADS.map(w => w.id)).toEqual(EXPECTED_CORE_IDS);
    expect(OPT_IN_WORKLOADS.map(w => w.id)).toEqual(EXPECTED_OPT_IN_IDS);
    expect(ALL_WORKLOADS).toHaveLength(EXPECTED_CORE_IDS.length + EXPECTED_OPT_IN_IDS.length);

    expect(getWorkloadsByGroup('core')).toEqual(CORE_WORKLOADS);
    expect(getWorkloadsByGroup('opt-in')).toEqual(OPT_IN_WORKLOADS);
    expect(getWorkloadsByGroup('all')).toEqual(ALL_WORKLOADS);

    const seenWorkloadIds = new Set<string>();
    const seenFeatureIds = new Set<string>();
    for (const workload of ALL_WORKLOADS) {
      expect(seenWorkloadIds.has(workload.id)).toBe(false);
      seenWorkloadIds.add(workload.id);

      expect(workload.canaryIterations).toBeGreaterThan(0);
      expect(workload.inDepthIterations).toBeGreaterThan(workload.canaryIterations);
      expect(workload.features).toBeDefined();
      expect(workload.features!.length).toBeGreaterThan(1);
      expect(workload.features![0]).toBe(workload.id);

      for (const feature of workload.features!) {
        expect(seenFeatureIds.has(feature)).toBe(false);
        seenFeatureIds.add(feature);
      }
    }
  });

  it('parses --group CLI option and filters core vs opt-in workloads accurately', async () => {
    expect(parseBenchmarkCliArgs([]).group).toBe('core');
    expect(parseBenchmarkCliArgs(['--group', 'opt-in']).group).toBe('opt-in');
    expect(parseBenchmarkCliArgs(['--group', 'all']).group).toBe('all');
    expect(() => parseBenchmarkCliArgs(['--group', 'unknown'])).toThrow(/Invalid --group/);

    expect(filterWorkloads(CORE_WORKLOADS, ['closures:capture-write']).map(w => w.id)).toEqual([
      'closures',
    ]);
    expect(filterWorkloads(CORE_WORKLOADS, ['string-guards:narrowed']).map(w => w.id)).toEqual([
      'string-guards',
    ]);
    expect(filterWorkloads(CORE_WORKLOADS, ['control-flow:guard-pairs']).map(w => w.id)).toEqual([
      'control-flow',
    ]);
    expect(filterWorkloads(OPT_IN_WORKLOADS, ['async-await:try-finally']).map(w => w.id)).toEqual([
      'async-await',
    ]);

    await expect(
      runBenchmarks({
        group: 'core',
        featureFilter: ['async-await'],
      }),
    ).rejects.toThrow(/matched optional workload; pass --group opt-in or --group all/);
  });

  it.each([
    ['numeric:int-and-math', 'runNumericIntMath'],
    ['arrays:spread-and-build', 'runArraysSpread'],
    ['strings:last-index-of', 'runStringsLastIndexOf'],
    ['strings:spread-and-split', 'runStringsSpreadSplit'],
    ['objects:record-literals', 'runObjectsRecord'],
    ['objects:spread-merge', 'runObjectsSpread'],
  ])('sanity: measures %s with a matching baseline and no remainder in %s', (feature, name) => {
    const workload = CORE_WORKLOADS.find(w => w.features?.includes(feature))!;
    const [file] = workload.createFiles({
      mode: 'in-depth',
      iterations: workload.inDepthIterations,
      warmupRuns: 1,
      sampleRuns: 2,
    });
    const source = ts.createSourceFile(file.path, file.contents, ts.ScriptTarget.Latest);
    const run = source.statements.filter(ts.isFunctionDeclaration).find(fn => fn.name?.text === name);
    const loop = run?.body?.statements.find(ts.isForStatement);
    expect(loop).toBeDefined();
    expect(loop!.getText(source)).not.toContain('%');

    const { baselines } = loadBenchmarkBaselines();
    expect(baselines.some(b => !b.gitRef && findStoredFeatureBaseline(b, feature))).toBe(true);
  });

  it('rejects workloads whose BrightScript execution produces a wrong checksum', async () => {
    const brokenWorkload: BenchmarkWorkload = {
      id: 'broken-checksum',
      description: 'Intentionally mismatched checksum workload',
      canaryIterations: 10,
      inDepthIterations: 20,
      createFiles: params => [
        new HsTestFile(
          'source/main.ts',
          `
          // hs:no-module
          function _main() {
            const entry = ht_benchMeasure(
              'broken-checksum',
              ${params.iterations},
              0,
              1,
              999,
              () => 42
            );
            ht_return([entry]);
          }
          `,
        ),
      ],
    };

    await expect(
      executeWorkload(brokenWorkload, {
        mode: 'canary',
        iterations: 10,
        warmupRuns: 0,
        sampleRuns: 1,
      }),
    ).rejects.toThrow(/Checksum mismatch for feature "broken-checksum"/);
  });
});

describe('benchmark workloads: end-to-end brs-engine verification', () => {
  it(
    'executes all core feature workloads in canary and in-depth modes with verified checksums',
    async () => {
      const canaryResult = await runBenchmarks({
        mode: 'canary',
        group: 'core',
        baselineFilePath: ISOLATED_NO_BASELINE_PATH,
        warmupRuns: 0,
        sampleRuns: 1,
        autoInDepth: false,
      });

      expect(canaryResult.exitCode).toBe(0);
      const expectedCanaryFeatures = EXPECTED_CORE_IDS.flatMap(id => {
        if (id === 'string-guards') return [id, 'string-guards:narrowed'];
        if (id === 'control-flow') return [id, 'control-flow:fixed', 'control-flow:batched', 'control-flow:guard-pairs'];
        if (id === 'finally-return') return [id, 'finally-return:local'];
        return [id];
      });
      expect(canaryResult.effectiveReport.features.map(f => f.feature)).toEqual(expectedCanaryFeatures);
      for (const comparison of canaryResult.effectiveReport.features) {
        const workload = CORE_WORKLOADS.find(w => w.id === comparison.workloadId)!;
        expect(comparison.actual.checksumPassed).toBe(true);
        expect(comparison.actual.iterations).toBe(workload.canaryIterations);
        expect(comparison.actual.samplesMs).toHaveLength(1);
        expect(comparison.actual.compileMs).toBeGreaterThan(0);
      }

      const inDepthResult = await runBenchmarks({
        mode: 'in-depth',
        group: 'core',
        baselineFilePath: ISOLATED_NO_BASELINE_PATH,
        warmupRuns: 0,
        sampleRuns: 1,
      });

      const expectedInDepthFeatures = CORE_WORKLOADS.flatMap(w => w.features ?? [w.id]);
      expect(inDepthResult.exitCode).toBe(0);
      expect(inDepthResult.effectiveReport.features.map(f => f.feature)).toEqual(
        expectedInDepthFeatures,
      );
      for (const comparison of inDepthResult.effectiveReport.features) {
        const workload = CORE_WORKLOADS.find(w => w.id === comparison.workloadId)!;
        expect(comparison.actual.checksumPassed).toBe(true);
        expect(comparison.actual.iterations).toBe(workload.inDepthIterations);
        expect(comparison.actual.samplesMs).toHaveLength(1);
      }
    },
    60000,
  );

  it(
    'executes optional main-only workloads (async-await, strict-object-equality) in canary and in-depth modes',
    async () => {
      const canaryResult = await runBenchmarks({
        mode: 'canary',
        group: 'opt-in',
        baselineFilePath: ISOLATED_NO_BASELINE_PATH,
        warmupRuns: 0,
        sampleRuns: 1,
        autoInDepth: false,
      });

      expect(canaryResult.exitCode).toBe(0);
      expect(canaryResult.effectiveReport.features.map(f => f.feature)).toEqual(
        EXPECTED_OPT_IN_IDS,
      );
      for (const comparison of canaryResult.effectiveReport.features) {
        const workload = OPT_IN_WORKLOADS.find(w => w.id === comparison.workloadId)!;
        expect(comparison.actual.checksumPassed).toBe(true);
        expect(comparison.actual.iterations).toBe(workload.canaryIterations);
      }

      const inDepthResult = await runBenchmarks({
        mode: 'in-depth',
        group: 'opt-in',
        baselineFilePath: ISOLATED_NO_BASELINE_PATH,
        warmupRuns: 0,
        sampleRuns: 1,
      });

      const expectedOptInInDepth = OPT_IN_WORKLOADS.flatMap(w => w.features ?? [w.id]);
      expect(inDepthResult.exitCode).toBe(0);
      expect(inDepthResult.effectiveReport.features.map(f => f.feature)).toEqual(
        expectedOptInInDepth,
      );
      for (const comparison of inDepthResult.effectiveReport.features) {
        const workload = OPT_IN_WORKLOADS.find(w => w.id === comparison.workloadId)!;
        expect(comparison.actual.checksumPassed).toBe(true);
        expect(comparison.actual.iterations).toBe(workload.inDepthIterations);
      }
    },
    60000,
  );

  it('commits valid pre-async (v1.44.0, v1.53.0) and default main baselines covering all features', () => {
    const file = loadBenchmarkBaselines();
    expect(file.schemaVersion).toBe(1);

    // Workloads can be recorded on different machines. Each comparison still
    // needs every feature of that workload on the same hardware across versions.
    const defaults = file.baselines.filter(entry => !entry.gitRef);
    for (const workload of ALL_WORKLOADS) {
      const features = workload.features ?? [workload.id];
      // The control flow workloads were added after the historical snapshots. Older
      // compilers also skipped cleanup on return and cannot pass that checksum.
      const mainOnly = workload.group === 'opt-in' || workload.id === 'finally-return' || workload.id === 'control-flow';
      const refs = mainOnly ? [] : ['v1.44.0', 'v1.53.0'];
      const covered = defaults.some(current => {
        const history = refs.map(ref => findBenchmarkBaseline(file, current.fingerprint, ref));
        return [current, ...history].every(entry =>
          features.every(feature => entry?.features[feature]?.usPerOp > 0),
        );
      });
      expect(covered, workload.id).toBe(true);
    }
  });
});
