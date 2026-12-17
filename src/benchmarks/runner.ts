import { performance } from 'perf_hooks';
import type { MachineProfile } from '../perf-baseline';
import {
  buildBenchmarkBaselineEntry,
  compareFeatureToBaseline,
  DEFAULT_BENCHMARK_TOLERANCE_PERCENT,
  DEFAULT_MIN_DELTA_MS,
  findBenchmarkBaseline,
  getCurrentMachineProfile,
  loadBenchmarkBaselines,
  saveBenchmarkBaselines,
  summarizeComparisons,
  upsertBenchmarkBaseline,
} from './baseline';
import { executeWorkload } from './executor';
import type {
  BenchmarkGroupFilter,
  BenchmarkMachineBaseline,
  BenchmarkMode,
  BenchmarkRunResult,
  BenchmarkWorkload,
  FeatureComparison,
  FeatureMeasurement,
  ModeRunReport,
  WorkloadRunParams,
} from './types';
import { filterWorkloads, getWorkloadsByGroup, OPT_IN_WORKLOADS } from './workloads';

export interface ModeSamplingConfig {
  warmupRuns: number;
  sampleRuns: number;
}

export const DEFAULT_MODE_SAMPLING: Record<BenchmarkMode, ModeSamplingConfig> = {
  canary: { warmupRuns: 1, sampleRuns: 3 },
  'in-depth': { warmupRuns: 2, sampleRuns: 5 },
};

export interface BenchmarkRunnerOptions {
  mode?: BenchmarkMode;
  group?: BenchmarkGroupFilter;
  workloads?: BenchmarkWorkload[];
  featureFilter?: string[];
  baselineFilePath?: string;
  baselineGitRef?: string;
  /** Optional pre-loaded machine baseline override (useful for tests or custom sources). */
  machineBaseline?: BenchmarkMachineBaseline;
  /** Optional machine profile override (defaults to current host fingerprint). */
  machineProfile?: MachineProfile;
  tolerancePercent?: number;
  minDeltaMs?: number;
  /** Number of canary retry attempts for regressed workloads before declaring regression. Default: 1. */
  retries?: number;
  /** Override warmup runs for the requested mode. */
  warmupRuns?: number;
  /** Override measured sample runs for the requested mode. */
  sampleRuns?: number;
  /** Automatically trigger in-depth mode when canary detects a regression. Default: true. */
  autoInDepth?: boolean;
  /** Exit non-zero if any feature lacks a stored baseline. Default: false (warn only). */
  failOnMissingBaseline?: boolean;
  /** Record/update the current machine's baseline entry in baselineFilePath. Default: false. */
  updateBaseline?: boolean;
  gitRef?: string;
  gitSha?: string;
  /** Optional workload execution override for deterministic unit testing. */
  executeWorkloadFn?: (
    workload: BenchmarkWorkload,
    params: WorkloadRunParams,
  ) => Promise<FeatureMeasurement[]>;
}

export async function runBenchmarks(
  options: BenchmarkRunnerOptions = {},
): Promise<BenchmarkRunResult> {
  const requestedMode: BenchmarkMode = options.mode ?? 'canary';
  const requestedGroup: BenchmarkGroupFilter = options.group ?? 'core';
  const profile = options.machineProfile ?? getCurrentMachineProfile();
  const baseWorkloads = options.workloads ?? getWorkloadsByGroup(requestedGroup);
  const selectedWorkloads = filterWorkloads(baseWorkloads, options.featureFilter);

  if (selectedWorkloads.length === 0) {
    if (options.featureFilter && options.featureFilter.length > 0) {
      const matchedOptIn =
        !options.workloads &&
        requestedGroup === 'core' &&
        filterWorkloads(OPT_IN_WORKLOADS, options.featureFilter).length > 0;
      const hint = matchedOptIn
        ? ' (matched optional workload; pass --group opt-in or --group all to run it)'
        : '';
      throw new Error(
        `No benchmark workloads matched feature filter: ${options.featureFilter.join(', ')}${hint}`,
      );
    }
    throw new Error('No benchmark workloads configured.');
  }

  const baselineFile =
    options.machineBaseline === undefined
      ? loadBenchmarkBaselines(options.baselineFilePath)
      : undefined;
  const machineBaseline =
    options.machineBaseline ??
    (baselineFile
      ? findBenchmarkBaseline(baselineFile, profile.fingerprint, options.baselineGitRef)
      : undefined);

  const defaultTolerance =
    options.tolerancePercent ??
    machineBaseline?.tolerancePercent ??
    DEFAULT_BENCHMARK_TOLERANCE_PERCENT;
  const defaultMinDeltaMs =
    options.minDeltaMs ?? machineBaseline?.minDeltaMs ?? DEFAULT_MIN_DELTA_MS;
  const retries = Math.max(0, options.retries ?? 1);
  const autoInDepth = options.autoInDepth !== false;
  const execFn = options.executeWorkloadFn ?? executeWorkload;

  const runSingleMode = async (
    mode: BenchmarkMode,
    modeRetries: number,
  ): Promise<ModeRunReport> => {
    const sampling = resolveSampling(mode, requestedMode, options);
    const wallStart = performance.now();

    const workloadResults = new Map<string, FeatureComparison[]>();
    const workloadCompileMs = new Map<string, number>();

    for (const workload of selectedWorkloads) {
      const params: WorkloadRunParams = {
        mode,
        iterations: mode === 'canary' ? workload.canaryIterations : workload.inDepthIterations,
        warmupRuns: sampling.warmupRuns,
        sampleRuns: sampling.sampleRuns,
      };
      const measurements = await execFn(workload, params);
      if (measurements.length > 0) {
        workloadCompileMs.set(workload.id, measurements[0].compileMs);
      }
      const compared = measurements.map(measurement =>
        compareFeatureToBaseline(
          measurement,
          machineBaseline?.features[measurement.feature],
          {
            defaultTolerancePercent: defaultTolerance,
            defaultMinDeltaMs,
            attempts: 1,
          },
        ),
      );
      workloadResults.set(workload.id, compared);
    }

    // Retry only workloads that showed regression to filter transient host load.
    for (let attempt = 2; attempt <= 1 + modeRetries; attempt += 1) {
      const regressedWorkloadIds = selectedWorkloads
        .filter(w =>
          (workloadResults.get(w.id) ?? []).some(item => item.status === 'fail_regression'),
        )
        .map(w => w.id);

      if (regressedWorkloadIds.length === 0) {
        break;
      }

      for (const workloadId of regressedWorkloadIds) {
        const workload = selectedWorkloads.find(w => w.id === workloadId);
        if (!workload) continue;
        const params: WorkloadRunParams = {
          mode,
          iterations: mode === 'canary' ? workload.canaryIterations : workload.inDepthIterations,
          warmupRuns: sampling.warmupRuns,
          sampleRuns: sampling.sampleRuns,
        };
        const measurements = await execFn(workload, params);
        if (measurements.length > 0) {
          workloadCompileMs.set(workload.id, measurements[0].compileMs);
        }
        const compared = measurements.map(measurement =>
          compareFeatureToBaseline(
            measurement,
            machineBaseline?.features[measurement.feature],
            {
              defaultTolerancePercent: defaultTolerance,
              defaultMinDeltaMs,
              attempts: attempt,
            },
          ),
        );
        workloadResults.set(workload.id, compared);
      }
    }

    const totalWallClockMs = roundMs(performance.now() - wallStart);
    const allFeatures: FeatureComparison[] = [];
    for (const workload of selectedWorkloads) {
      allFeatures.push(...(workloadResults.get(workload.id) ?? []));
    }

    const totalBrsExecutionMs = roundMs(
      allFeatures.reduce((acc, item) => acc + item.actual.medianMs, 0),
    );
    const totalCompileMs = roundMs(
      Array.from(workloadCompileMs.values()).reduce((acc, ms) => acc + ms, 0),
    );
    const { status, summary } = summarizeComparisons(allFeatures);

    return {
      mode,
      status,
      timestamp: new Date().toISOString(),
      machine: profile,
      baselineFingerprint: machineBaseline?.fingerprint,
      baselineGitRef: machineBaseline?.gitRef,
      baselineUpdatedAt: machineBaseline?.updatedAt,
      totalBrsExecutionMs,
      totalCompileMs,
      totalWallClockMs,
      summary,
      features: allFeatures,
    };
  };

  let canaryReport: ModeRunReport | undefined;
  let inDepthReport: ModeRunReport | undefined;
  let autoTriggeredInDepth = false;

  if (requestedMode === 'canary') {
    canaryReport = await runSingleMode('canary', options.updateBaseline ? 0 : retries);
    if (canaryReport.status === 'fail_regression' && autoInDepth && !options.updateBaseline) {
      autoTriggeredInDepth = true;
      inDepthReport = await runSingleMode('in-depth', 0);
    }
  } else {
    inDepthReport = await runSingleMode('in-depth', 0);
  }

  const effectiveReport = inDepthReport ?? canaryReport!;

  if (options.updateBaseline) {
    const fileToSave = baselineFile ?? loadBenchmarkBaselines(options.baselineFilePath);
    const existingForRef = findBenchmarkBaseline(
      fileToSave,
      profile.fingerprint,
      options.gitRef ?? options.baselineGitRef,
    );
    const entry = buildBenchmarkBaselineEntry(
      profile,
      effectiveReport.features.map(item => item.actual),
      {
        tolerancePercent: defaultTolerance,
        minDeltaMs: defaultMinDeltaMs,
        gitRef: options.gitRef ?? options.baselineGitRef,
        gitSha: options.gitSha,
        existingFeatures: existingForRef?.features,
      },
    );
    upsertBenchmarkBaseline(fileToSave, entry);
    saveBenchmarkBaselines(fileToSave, options.baselineFilePath);
  }

  const status = effectiveReport.status;
  let exitCode = 0;
  if (!options.updateBaseline) {
    if (status === 'fail_regression') {
      exitCode = 2;
    } else if (status === 'warn_no_baseline' && options.failOnMissingBaseline) {
      exitCode = 2;
    }
  }

  return {
    status,
    exitCode,
    requestedMode,
    autoTriggeredInDepth,
    canary: canaryReport,
    inDepth: inDepthReport,
    effectiveReport,
  };
}

function resolveSampling(
  mode: BenchmarkMode,
  requestedMode: BenchmarkMode,
  options: BenchmarkRunnerOptions,
): ModeSamplingConfig {
  const defaults = DEFAULT_MODE_SAMPLING[mode];
  if (mode !== requestedMode) {
    return defaults;
  }
  return {
    warmupRuns: options.warmupRuns !== undefined ? Math.max(0, options.warmupRuns) : defaults.warmupRuns,
    sampleRuns: options.sampleRuns !== undefined ? Math.max(1, options.sampleRuns) : defaults.sampleRuns,
  };
}

function roundMs(ms: number): number {
  return Math.round(ms * 1000) / 1000;
}
