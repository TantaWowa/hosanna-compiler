import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import type { MachineProfile } from '../../perf-baseline';
import {
  buildBenchmarkBaselineEntry,
  compareFeatureToBaseline,
  computeMedian,
  computeSampleStats,
  createEmptyBenchmarkBaselineFile,
  findBenchmarkBaseline,
  formatJsonReport,
  formatMarkdownReport,
  formatTextReport,
  loadBenchmarkBaselines,
  parseBenchmarkCliArgs,
  runBenchmarkCli,
  runBenchmarks,
  saveBenchmarkBaselines,
  smokeLoopWorkload,
  upsertBenchmarkBaseline,
  type BenchmarkMachineBaseline,
  type BenchmarkWorkload,
  type FeatureMeasurement,
  type WorkloadRunParams,
} from '../../benchmarks';

const TEST_PROFILE: MachineProfile = {
  fingerprint: 'deadbeef12345678',
  cpu: 'Test CPU',
  cpuCores: 8,
  totalMemoryGB: 32,
  platform: 'linux',
  arch: 'x64',
};

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hosanna-bench-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeMeasurement(
  overrides: Partial<FeatureMeasurement> & { feature: string },
): FeatureMeasurement {
  const iterations = overrides.iterations ?? 10000;
  const samplesMs = overrides.samplesMs ?? [100, 102, 98];
  const stats = computeSampleStats(samplesMs, iterations);
  return {
    workloadId: overrides.workloadId ?? overrides.feature,
    feature: overrides.feature,
    iterations,
    warmupRuns: overrides.warmupRuns ?? 1,
    sampleRuns: samplesMs.length,
    samplesMs,
    medianMs: overrides.medianMs ?? stats.medianMs,
    minMs: overrides.minMs ?? stats.minMs,
    maxMs: overrides.maxMs ?? stats.maxMs,
    meanMs: overrides.meanMs ?? stats.meanMs,
    usPerOp: overrides.usPerOp ?? stats.usPerOp,
    compileMs: overrides.compileMs ?? 42.5,
    checksumPassed: overrides.checksumPassed ?? true,
  };
}

function makeFakeWorkload(id: string): BenchmarkWorkload {
  return {
    id,
    description: `Fake workload ${id}`,
    features: [id],
    canaryIterations: 10000,
    inDepthIterations: 40000,
    createFiles: () => [],
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('benchmark runner: baseline comparison and threshold logic', () => {
  it('computes median and sample statistics accurately', () => {
    expect(computeMedian([])).toBe(0);
    expect(computeMedian([30, 10, 20])).toBe(20);
    expect(computeMedian([40, 10, 30, 20])).toBe(25);

    const stats = computeSampleStats([12, 10, 50, 11, 13], 10000);
    expect(stats.medianMs).toBe(12);
    expect(stats.minMs).toBe(10);
    expect(stats.maxMs).toBe(50);
    expect(stats.meanMs).toBe(19.2);
    expect(stats.usPerOp).toBe(1.2);
  });

  it('loads, saves, finds, and upserts machine-profiled baselines with optional gitRef', () => {
    const dir = createTempDir();
    const baselinePath = path.join(dir, 'baselines.json');

    expect(loadBenchmarkBaselines(baselinePath).baselines).toEqual([]);

    const data = createEmptyBenchmarkBaselineFile();
    const defaultEntry = buildBenchmarkBaselineEntry(
      TEST_PROFILE,
      [makeMeasurement({ feature: 'loops', samplesMs: [50, 50, 50], iterations: 10000 })],
      { tolerancePercent: 20 },
    );
    const taggedEntry = buildBenchmarkBaselineEntry(
      TEST_PROFILE,
      [makeMeasurement({ feature: 'loops', samplesMs: [40, 40, 40], iterations: 10000 })],
      { tolerancePercent: 20, gitRef: 'v1.44.0', gitSha: 'e1b136b' },
    );

    upsertBenchmarkBaseline(data, defaultEntry);
    upsertBenchmarkBaseline(data, taggedEntry);
    saveBenchmarkBaselines(data, baselinePath);

    const reloaded = loadBenchmarkBaselines(baselinePath);
    expect(reloaded.baselines).toHaveLength(2);

    const foundDefault = findBenchmarkBaseline(reloaded, TEST_PROFILE.fingerprint);
    expect(foundDefault?.gitRef).toBeUndefined();
    expect(foundDefault?.features.loops.usPerOp).toBe(5);

    const foundTagged = findBenchmarkBaseline(reloaded, TEST_PROFILE.fingerprint, 'v1.44.0');
    expect(foundTagged?.gitRef).toBe('v1.44.0');
    expect(foundTagged?.gitSha).toBe('e1b136b');
    expect(foundTagged?.features.loops.usPerOp).toBe(4);

    // Upsert preserves separate gitRef entries and updates matching entry in place.
    const updatedDefault = buildBenchmarkBaselineEntry(
      TEST_PROFILE,
      [makeMeasurement({ feature: 'closures', samplesMs: [80, 80, 80], iterations: 10000 })],
      { existingFeatures: foundDefault?.features },
    );
    upsertBenchmarkBaseline(reloaded, updatedDefault);
    expect(reloaded.baselines).toHaveLength(2);
    const afterUpdate = findBenchmarkBaseline(reloaded, TEST_PROFILE.fingerprint);
    expect(afterUpdate?.features.loops.usPerOp).toBe(5);
    expect(afterUpdate?.features.closures.usPerOp).toBe(8);
  });

  it('evaluates pass, exact boundary, regression, minDeltaMs floor, improvement, and missing baseline', () => {
    const baseline = { usPerOp: 10, medianMs: 100, iterations: 10000 };

    // Missing baseline warns without failing.
    const missing = compareFeatureToBaseline(
      makeMeasurement({ feature: 'loops', samplesMs: [100], iterations: 10000 }),
      undefined,
    );
    expect(missing.status).toBe('warn_no_baseline');

    // Exact upper tolerance boundary (+25%) passes.
    const atBoundary = compareFeatureToBaseline(
      makeMeasurement({ feature: 'loops', samplesMs: [125], iterations: 10000 }),
      baseline,
      { defaultTolerancePercent: 25, defaultMinDeltaMs: 2 },
    );
    expect(atBoundary.status).toBe('pass');
    expect(atBoundary.deltaPercent).toBe(25);

    // Just over tolerance (+26%) and above minDeltaMs (+26ms > 2ms) fails as regression.
    const regressed = compareFeatureToBaseline(
      makeMeasurement({ feature: 'loops', samplesMs: [126], iterations: 10000 }),
      baseline,
      { defaultTolerancePercent: 25, defaultMinDeltaMs: 2 },
    );
    expect(regressed.status).toBe('fail_regression');
    expect(regressed.deltaPercent).toBe(26);
    expect(regressed.deltaMs).toBe(26);
    expect(regressed.ratio).toBe(1.26);

    // Scaled iterations (in-depth 4x iterations vs canary baseline): compares on usPerOp cleanly.
    const scaledRegression = compareFeatureToBaseline(
      makeMeasurement({ feature: 'loops', samplesMs: [600], iterations: 40000 }),
      baseline,
      { defaultTolerancePercent: 25, defaultMinDeltaMs: 2 },
    );
    expect(scaledRegression.status).toBe('fail_regression');
    expect(scaledRegression.expectedMsAtActualIterations).toBe(400);
    expect(scaledRegression.deltaMs).toBe(200);
    expect(scaledRegression.deltaPercent).toBe(50);

    // Tiny ms jitter below minDeltaMs floor does not trigger false regression despite high %.
    const tinyBaseline = { usPerOp: 0.1, medianMs: 1, iterations: 10000 };
    const jitter = compareFeatureToBaseline(
      makeMeasurement({ feature: 'tiny', samplesMs: [2], iterations: 10000 }),
      tinyBaseline,
      { defaultTolerancePercent: 25, defaultMinDeltaMs: 2 },
    );
    expect(jitter.deltaPercent).toBe(100);
    expect(jitter.deltaMs).toBe(1);
    expect(jitter.status).toBe('pass');

    // Speedup is reported as improved (not a failure).
    const faster = compareFeatureToBaseline(
      makeMeasurement({ feature: 'loops', samplesMs: [60], iterations: 10000 }),
      baseline,
      { defaultTolerancePercent: 25, defaultMinDeltaMs: 2 },
    );
    expect(faster.status).toBe('improved');
    expect(faster.deltaPercent).toBe(-40);
    expect(faster.deltaMs).toBe(-40);
  });
});

describe('sanity: benchmark runner: canary retries, auto in-depth escalation, and on-demand modes', () => {
  const baseline: BenchmarkMachineBaseline = {
    fingerprint: TEST_PROFILE.fingerprint,
    label: 'Test CPU (8 cores, 32GB)',
    cpu: TEST_PROFILE.cpu,
    cpuCores: TEST_PROFILE.cpuCores,
    totalMemoryGB: TEST_PROFILE.totalMemoryGB,
    platform: TEST_PROFILE.platform,
    arch: TEST_PROFILE.arch,
    tolerancePercent: 25,
    minDeltaMs: 2,
    updatedAt: '2026-01-01T00:00:00.000Z',
    features: {
      'feature-a': { usPerOp: 10, medianMs: 100, iterations: 10000 },
      'feature-b': { usPerOp: 20, medianMs: 200, iterations: 10000 },
    },
  };

  const workloads = [makeFakeWorkload('feature-a'), makeFakeWorkload('feature-b')];

  it('does not count dropped loop bookkeeping as a compiler improvement', async () => {
    const feature = 'numeric:int-and-math';
    const previous = makeMeasurement({ feature, samplesMs: [100] });
    const measure = async () => [makeMeasurement({ feature, samplesMs: [50] })];
    const options = { workloads: [makeFakeWorkload(feature)], executeWorkloadFn: measure };
    const old = await runBenchmarks({
      ...options,
      machineBaseline: { ...baseline, features: { [feature]: previous } },
    });
    expect(old.effectiveReport.features[0].status).toBe('warn_no_baseline');

    const fresh = await runBenchmarks({
      ...options,
      machineBaseline: buildBenchmarkBaselineEntry(TEST_PROFILE, [previous]),
    });
    expect(fresh.effectiveReport.features[0].status).toBe('improved');

    // The paired runner gives both compilers the same current workload.
    const paired = await runBenchmarks({ ...options, executeBaselineFn: async () => [previous] });
    expect(paired.effectiveReport.features[0].status).toBe('improved');
  });

  it('pairs identical workloads against the base compiler and deepens only persistent regressions', async () => {
    const calls: string[] = [];
    const measure = (side: string) => async (w: BenchmarkWorkload, params: WorkloadRunParams) => {
      calls.push(`${side}:${w.id}:${params.mode}`);
      const ms = side === 'candidate' && w.id === 'feature-b' ? 400 : 100;
      return [makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [ms] })];
    };
    const result = await runBenchmarks({
      workloads,
      executeBaselineFn: measure('base'),
      executeWorkloadFn: measure('candidate'),
    });
    expect(calls).toEqual([
      'base:feature-a:canary', 'candidate:feature-a:canary',
      'base:feature-b:canary', 'candidate:feature-b:canary',
      'base:feature-b:canary', 'candidate:feature-b:canary',
      'base:feature-b:in-depth', 'candidate:feature-b:in-depth',
    ]);
    expect(result.exitCode).toBe(2);
    expect(result.inDepth?.features[0].ratio).toBe(4);
  });

  it.each(['base', 'candidate'])('rejects a missing %s measurement even with a stored baseline', async side => {
    const measure = (name: string) => async (w: BenchmarkWorkload) =>
      side === name ? [] : [makeMeasurement({ feature: w.id })];
    await expect(runBenchmarks({
      workloads,
      machineBaseline: baseline,
      executeBaselineFn: measure('base'),
      executeWorkloadFn: measure('candidate'),
    })).rejects.toThrow(`Missing or invalid ${side} comparison`);
  });

  it.each(['canary', 'in-depth'] as const)('requires declared subcases in a paired %s comparison', async mode => {
    const workload = { ...workloads[0], features: ['feature-a', 'feature-a:detail'], includeSubcasesInCanary: true };
    const measure = async (_workload: BenchmarkWorkload, params: WorkloadRunParams) =>
      [makeMeasurement({ feature: workload.id, iterations: params.iterations })];
    await expect(runBenchmarks({
      mode,
      workloads: [workload],
      executeBaselineFn: measure,
      executeWorkloadFn: measure,
    })).rejects.toThrow('Missing or invalid base comparison');
  });

  it('passes in canary mode without running in-depth when within tolerance', async () => {
    const calls: Array<{ id: string; mode: string; iterations: number }> = [];
    const result = await runBenchmarks({
      mode: 'canary',
      workloads,
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      executeWorkloadFn: async (w, params) => {
        calls.push({ id: w.id, mode: params.mode, iterations: params.iterations });
        const ms = w.id === 'feature-a' ? 105 : 210;
        return [makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [ms, ms, ms] })];
      },
    });

    expect(result.status).toBe('pass');
    expect(result.exitCode).toBe(0);
    expect(result.autoTriggeredInDepth).toBe(false);
    expect(result.inDepth).toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(calls.every(c => c.mode === 'canary')).toBe(true);
  });

  it('filters transient canary regression via retry without escalating to in-depth', async () => {
    const attemptCount = new Map<string, number>();
    const result = await runBenchmarks({
      mode: 'canary',
      retries: 1,
      workloads,
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      executeWorkloadFn: async (w, params) => {
        const count = (attemptCount.get(w.id) ?? 0) + 1;
        attemptCount.set(w.id, count);
        // Transient spike on feature-b during attempt 1 only.
        const ms = w.id === 'feature-a' ? 100 : count === 1 ? 350 : 205;
        return [makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [ms, ms, ms] })];
      },
    });

    expect(result.status).toBe('pass');
    expect(result.exitCode).toBe(0);
    expect(result.autoTriggeredInDepth).toBe(false);
    expect(attemptCount.get('feature-a')).toBe(1);
    expect(attemptCount.get('feature-b')).toBe(2);
    const featureB = result.effectiveReport.features.find(f => f.feature === 'feature-b');
    expect(featureB?.attempts).toBe(2);
  });

  it('automatically triggers in-depth mode when canary detects a persistent regression', async () => {
    const modesSeen: string[] = [];
    const result = await runBenchmarks({
      mode: 'canary',
      retries: 1,
      workloads,
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      executeWorkloadFn: async (w, params: WorkloadRunParams) => {
        modesSeen.push(`${w.id}:${params.mode}:${params.iterations}`);
        const scale = params.iterations / 10000;
        // feature-a stays healthy (10 us/op), feature-b regresses by +60% (32 us/op).
        const ms = w.id === 'feature-a' ? 100 * scale : 320 * scale;
        return [
          makeMeasurement({
            feature: w.id,
            iterations: params.iterations,
            warmupRuns: params.warmupRuns,
            samplesMs: Array.from({ length: params.sampleRuns }, () => ms),
          }),
        ];
      },
    });

    expect(result.autoTriggeredInDepth).toBe(true);
    expect(result.status).toBe('fail_regression');
    expect(result.exitCode).toBe(2);
    expect(result.canary?.status).toBe('fail_regression');
    expect(result.inDepth?.mode).toBe('in-depth');
    expect(result.effectiveReport).toBe(result.inDepth);

    // Verify canary ran, retried only regressed feature-b, then ran full in-depth breakdown.
    expect(modesSeen).toEqual([
      'feature-a:canary:10000',
      'feature-b:canary:10000',
      'feature-b:canary:10000',
      'feature-a:in-depth:40000',
      'feature-b:in-depth:40000',
    ]);

    const regressed = result.effectiveReport.features.find(f => f.feature === 'feature-b');
    expect(regressed?.status).toBe('fail_regression');
    expect(regressed?.deltaPercent).toBe(60);
    const healthy = result.effectiveReport.features.find(f => f.feature === 'feature-a');
    expect(healthy?.status).toBe('pass');
  });

  it('runs in-depth mode directly on demand without canary', async () => {
    const result = await runBenchmarks({
      mode: 'in-depth',
      workloads,
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      executeWorkloadFn: async (w, params) => {
        const scale = params.iterations / 10000;
        const ms = w.id === 'feature-a' ? 100 * scale : 200 * scale;
        return [
          makeMeasurement({
            feature: w.id,
            iterations: params.iterations,
            warmupRuns: params.warmupRuns,
            samplesMs: Array.from({ length: params.sampleRuns }, () => ms),
          }),
        ];
      },
    });

    expect(result.requestedMode).toBe('in-depth');
    expect(result.autoTriggeredInDepth).toBe(false);
    expect(result.canary).toBeUndefined();
    expect(result.inDepth?.mode).toBe('in-depth');
    expect(result.inDepth?.features[0].actual.iterations).toBe(40000);
    expect(result.inDepth?.features[0].actual.sampleRuns).toBe(5);
    expect(result.exitCode).toBe(0);
  });

  it('respects failOnMissingBaseline option', async () => {
    const warnResult = await runBenchmarks({
      mode: 'canary',
      workloads: [makeFakeWorkload('new-feature')],
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      executeWorkloadFn: async (w, params) => [
        makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [50, 50, 50] }),
      ],
    });
    expect(warnResult.status).toBe('warn_no_baseline');
    expect(warnResult.exitCode).toBe(0);

    const strictResult = await runBenchmarks({
      mode: 'canary',
      workloads: [makeFakeWorkload('new-feature')],
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      failOnMissingBaseline: true,
      executeWorkloadFn: async (w, params) => [
        makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [50, 50, 50] }),
      ],
    });
    expect(strictResult.status).toBe('warn_no_baseline');
    expect(strictResult.exitCode).toBe(2);
  });

  it('returns exitCode 0 and skips escalation when updateBaseline overwrites an older baseline', async () => {
    const dir = createTempDir();
    const baselinePath = path.join(dir, 'baselines.json');
    saveBenchmarkBaselines(
      { _comment: 'test', schemaVersion: 1, baselines: [baseline] },
      baselinePath,
    );

    const res = await runBenchmarks({
      mode: 'canary',
      workloads: [makeFakeWorkload('feature-a')],
      machineProfile: TEST_PROFILE,
      baselineFilePath: baselinePath,
      updateBaseline: true,
      executeWorkloadFn: async (w, params) => [
        makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [300, 300, 300] }),
      ],
    });

    expect(res.exitCode).toBe(0);
    expect(res.autoTriggeredInDepth).toBe(false);
    const saved = loadBenchmarkBaselines(baselinePath);
    const updated = findBenchmarkBaseline(saved, TEST_PROFILE.fingerprint);
    expect(updated?.features['feature-a'].usPerOp).toBe(30);
    expect(updated?.features['feature-b'].usPerOp).toBe(20);
  });
});

describe('benchmark runner: report formatting and CLI options', () => {
  it('formats human-readable text, markdown, and JSON reports with slowdown breakdown', async () => {
    const baseline: BenchmarkMachineBaseline = {
      fingerprint: TEST_PROFILE.fingerprint,
      label: 'Test CPU (8 cores, 32GB)',
      cpu: TEST_PROFILE.cpu,
      cpuCores: TEST_PROFILE.cpuCores,
      totalMemoryGB: TEST_PROFILE.totalMemoryGB,
      platform: TEST_PROFILE.platform,
      arch: TEST_PROFILE.arch,
      tolerancePercent: 25,
      minDeltaMs: 2,
      updatedAt: '2026-01-01T00:00:00.000Z',
      features: {
        closures: { usPerOp: 10, medianMs: 100, iterations: 10000 },
        arrays: { usPerOp: 10, medianMs: 100, iterations: 10000 },
      },
    };

    const result = await runBenchmarks({
      mode: 'canary',
      retries: 0,
      workloads: [makeFakeWorkload('closures'), makeFakeWorkload('arrays')],
      machineProfile: TEST_PROFILE,
      machineBaseline: baseline,
      executeWorkloadFn: async (w, params) => {
        const scale = params.iterations / 10000;
        const ms = w.id === 'closures' ? 180 * scale : 100 * scale;
        return [
          makeMeasurement({
            feature: w.id,
            iterations: params.iterations,
            warmupRuns: params.warmupRuns,
            samplesMs: [ms - 2, ms, ms + 2],
            compileMs: 55,
          }),
        ];
      },
    });

    const text = formatTextReport(result);
    expect(text).toContain('CANARY -> IN-DEPTH (AUTO-TRIGGERED ON REGRESSION)');
    expect(text).toContain('FAIL (REGRESSION)');
    expect(text).toContain('REGRESSION BREAKDOWN (slowest first):');
    expect(text).toContain('closures: +80.0%');
    expect(text).toContain('BRS exec');
    expect(text).toContain('TS compile');
    expect(text).toContain('IN-DEPTH SAMPLE DISTRIBUTION');

    const markdown = formatMarkdownReport(result);
    expect(markdown).toContain('## Transpiled BrightScript Benchmark Report (Canary -> In-Depth (Auto-Triggered))');
    expect(markdown).toContain('| Feature | Status | BRS Median |');
    expect(markdown).toContain('| `closures` | REGRESSION |');
    expect(markdown).toContain('### Slowdown Breakdown');
    expect(markdown).toContain('**`closures`**: +80.0%');
    expect(markdown).toContain('### In-Depth Sample Stats');

    const jsonStr = formatJsonReport(result);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.status).toBe('fail_regression');
    expect(parsed.autoTriggeredInDepth).toBe(true);
    expect(parsed.canary.mode).toBe('canary');
    expect(parsed.inDepth.mode).toBe('in-depth');
    expect(parsed.effectiveReport.features).toHaveLength(2);
  });

  it('parses CLI flags and writes JSON and markdown report files', async () => {
    const parsed = parseBenchmarkCliArgs([
      '--mode',
      'in-depth',
      '--format',
      'markdown',
      '--tolerance',
      '15',
      '--min-delta-ms',
      '5',
      '--retries',
      '2',
      '--feature',
      'a,b',
      '--no-auto-in-depth',
      '--fail-on-missing-baseline',
    ]);
    expect(parsed.mode).toBe('in-depth');
    expect(parsed.format).toBe('markdown');
    expect(parsed.tolerancePercent).toBe(15);
    expect(parsed.minDeltaMs).toBe(5);
    expect(parsed.retries).toBe(2);
    expect(parsed.featureFilter).toEqual(['a', 'b']);
    expect(parsed.autoInDepth).toBe(false);
    expect(parsed.failOnMissingBaseline).toBe(true);

    expect(() => parseBenchmarkCliArgs(['--mode', 'invalid'])).toThrow(/Invalid --mode/);
    expect(() => parseBenchmarkCliArgs(['--unknown-flag'])).toThrow(/Unknown argument/);

    const dir = createTempDir();
    const jsonOut = path.join(dir, 'report.json');
    const mdOut = path.join(dir, 'report.md');
    const baselinePath = path.join(dir, 'baselines.json');

    const cliRes = await runBenchmarkCli(
      [
        '--mode',
        'in-depth',
        '--baseline-file',
        baselinePath,
        '--update-baseline',
        '--json-out',
        jsonOut,
        '--markdown-out',
        mdOut,
      ],
      {
        workloads: [makeFakeWorkload('smoke')],
        machineProfile: TEST_PROFILE,
        executeWorkloadFn: async (w, params) => [
          makeMeasurement({ feature: w.id, iterations: params.iterations, samplesMs: [50, 52, 48] }),
        ],
      },
    );

    expect(cliRes.exitCode).toBe(0);
    expect(fs.existsSync(jsonOut)).toBe(true);
    expect(fs.existsSync(mdOut)).toBe(true);
    expect(fs.existsSync(baselinePath)).toBe(true);
    expect(JSON.parse(fs.readFileSync(jsonOut, 'utf-8')).effectiveReport.mode).toBe('in-depth');
    expect(fs.readFileSync(mdOut, 'utf-8')).toContain('## Transpiled BrightScript Benchmark Report (In-Depth)');
  });
});

describe('benchmark runner: end-to-end brs-engine execution', () => {
  it('transpiles and executes the built-in smoke workload in brs-engine with isolated roTimespan timing', async () => {
    const dir = createTempDir();
    const baselinePath = path.join(dir, 'perf-bench-baselines.json');

    // First run records baseline on this machine in canary mode.
    const recordRun = await runBenchmarks({
      mode: 'canary',
      workloads: [smokeLoopWorkload],
      baselineFilePath: baselinePath,
      updateBaseline: true,
    });

    expect(recordRun.status).toBe('warn_no_baseline');
    expect(recordRun.exitCode).toBe(0);
    expect(recordRun.effectiveReport.features).toHaveLength(1);

    const measurement = recordRun.effectiveReport.features[0].actual;
    expect(measurement.feature).toBe(smokeLoopWorkload.id);
    expect(measurement.checksumPassed).toBe(true);
    expect(measurement.iterations).toBe(smokeLoopWorkload.canaryIterations);
    expect(measurement.samplesMs).toHaveLength(3);
    expect(measurement.compileMs).toBeGreaterThan(0);
    expect(measurement.medianMs).toBeGreaterThanOrEqual(0);

    // Second run compares against the recorded baseline and passes.
    const passRun = await runBenchmarks({
      mode: 'canary',
      workloads: [smokeLoopWorkload],
      baselineFilePath: baselinePath,
      tolerancePercent: 100,
    });
    expect(passRun.status).toBe('pass');
    expect(passRun.exitCode).toBe(0);
    expect(passRun.autoTriggeredInDepth).toBe(false);

    // Direct in-depth run produces higher-iteration sample distribution.
    const inDepthRun = await runBenchmarks({
      mode: 'in-depth',
      workloads: [smokeLoopWorkload],
      baselineFilePath: baselinePath,
      tolerancePercent: 100,
    });
    expect(inDepthRun.effectiveReport.mode).toBe('in-depth');
    expect(inDepthRun.effectiveReport.features[0].actual.iterations).toBe(
      smokeLoopWorkload.inDepthIterations,
    );
    expect(inDepthRun.effectiveReport.features[0].actual.samplesMs).toHaveLength(5);
  });
});
