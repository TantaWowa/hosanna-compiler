import fs from 'fs';
import path from 'path';
import { getMachineProfile, type MachineProfile } from '../perf-baseline';
import type {
  BenchmarkBaselineFile,
  BenchmarkMachineBaseline,
  BenchmarkReportStatus,
  FeatureBaseline,
  FeatureComparison,
  FeatureMeasurement,
  ModeReportSummary,
} from './types';

export const DEFAULT_BENCHMARK_BASELINES_FILENAME = 'perf-bench-baselines.json';
export const DEFAULT_BENCHMARK_TOLERANCE_PERCENT = 25;
export const DEFAULT_MIN_DELTA_MS = 2;

// These loops used to time remainder-heavy bookkeeping. Keep the original
// measurements readable without counting the harness change as a compiler gain.
const WORKLOAD_REVISIONS = new Map([
  ['numeric:int-and-math', 2],
  ['arrays:spread-and-build', 2],
  ['strings:last-index-of', 2],
  ['strings:spread-and-split', 2],
  ['objects:record-literals', 2],
  ['objects:spread-merge', 2],
]);

export function findStoredFeatureBaseline(
  machine: BenchmarkMachineBaseline | undefined,
  feature: string,
): FeatureBaseline | undefined {
  const baseline = machine?.features[feature];
  return baseline?.workloadRevision === WORKLOAD_REVISIONS.get(feature) ? baseline : undefined;
}

export function getBenchmarkBaselineFilePath(customPath?: string): string {
  if (customPath) {
    return path.resolve(customPath);
  }
  return path.resolve(__dirname, '..', '..', DEFAULT_BENCHMARK_BASELINES_FILENAME);
}

export function createEmptyBenchmarkBaselineFile(): BenchmarkBaselineFile {
  return {
    _comment:
      'Transpiled BrightScript runtime benchmark baselines keyed by machine hardware fingerprint and feature ID.',
    schemaVersion: 1,
    baselines: [],
  };
}

export function loadBenchmarkBaselines(customPath?: string): BenchmarkBaselineFile {
  const filePath = getBenchmarkBaselineFilePath(customPath);
  if (!fs.existsSync(filePath)) {
    return createEmptyBenchmarkBaselineFile();
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<BenchmarkBaselineFile>;
    if (!parsed || !Array.isArray(parsed.baselines)) {
      return createEmptyBenchmarkBaselineFile();
    }
    return {
      _comment: parsed._comment ?? createEmptyBenchmarkBaselineFile()._comment,
      schemaVersion: 1,
      baselines: parsed.baselines,
    };
  } catch {
    return createEmptyBenchmarkBaselineFile();
  }
}

export function saveBenchmarkBaselines(data: BenchmarkBaselineFile, customPath?: string): void {
  const filePath = getBenchmarkBaselineFilePath(customPath);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

export function findBenchmarkBaseline(
  data: BenchmarkBaselineFile,
  fingerprint: string,
  gitRef?: string,
): BenchmarkMachineBaseline | undefined {
  if (gitRef) {
    return data.baselines.find(
      entry => entry.fingerprint === fingerprint && entry.gitRef === gitRef,
    );
  }
  return (
    data.baselines.find(entry => entry.fingerprint === fingerprint && !entry.gitRef) ??
    data.baselines.find(entry => entry.fingerprint === fingerprint)
  );
}

export function upsertBenchmarkBaseline(
  data: BenchmarkBaselineFile,
  entry: BenchmarkMachineBaseline,
): void {
  const idx = data.baselines.findIndex(
    existing =>
      existing.fingerprint === entry.fingerprint &&
      (existing.gitRef ?? undefined) === (entry.gitRef ?? undefined),
  );
  if (idx >= 0) {
    data.baselines[idx] = entry;
  } else {
    data.baselines.push(entry);
  }
}

export function buildBenchmarkBaselineEntry(
  profile: MachineProfile,
  measurements: FeatureMeasurement[],
  options: {
    tolerancePercent?: number;
    minDeltaMs?: number;
    gitRef?: string;
    gitSha?: string;
    existingFeatures?: Record<string, FeatureBaseline>;
  } = {},
): BenchmarkMachineBaseline {
  const features: Record<string, FeatureBaseline> = {
    ...(options.existingFeatures ?? {}),
  };

  for (const m of measurements) {
    const existing = features[m.feature];
    features[m.feature] = {
      workloadRevision: WORKLOAD_REVISIONS.get(m.feature),
      usPerOp: roundNumber(m.usPerOp, 4),
      medianMs: roundNumber(m.medianMs, 3),
      iterations: m.iterations,
      ...(existing?.tolerancePercent !== undefined
        ? { tolerancePercent: existing.tolerancePercent }
        : {}),
      ...(existing?.minDeltaMs !== undefined ? { minDeltaMs: existing.minDeltaMs } : {}),
    };
  }

  const entry: BenchmarkMachineBaseline = {
    fingerprint: profile.fingerprint,
    label: `${profile.cpu} (${profile.cpuCores} cores, ${profile.totalMemoryGB}GB)`,
    cpu: profile.cpu,
    cpuCores: profile.cpuCores,
    totalMemoryGB: profile.totalMemoryGB,
    platform: profile.platform,
    arch: profile.arch,
    tolerancePercent: options.tolerancePercent ?? DEFAULT_BENCHMARK_TOLERANCE_PERCENT,
    ...(options.minDeltaMs !== undefined ? { minDeltaMs: options.minDeltaMs } : {}),
    updatedAt: new Date().toISOString(),
    ...(options.gitRef ? { gitRef: options.gitRef } : {}),
    ...(options.gitSha ? { gitSha: options.gitSha } : {}),
    features,
  };

  return entry;
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeSampleStats(
  samplesMs: number[],
  iterations: number,
): {
  medianMs: number;
  minMs: number;
  maxMs: number;
  meanMs: number;
  usPerOp: number;
} {
  if (samplesMs.length === 0) {
    return { medianMs: 0, minMs: 0, maxMs: 0, meanMs: 0, usPerOp: 0 };
  }
  const medianMs = computeMedian(samplesMs);
  let minMs = samplesMs[0];
  let maxMs = samplesMs[0];
  let sum = 0;
  for (const sample of samplesMs) {
    if (sample < minMs) minMs = sample;
    if (sample > maxMs) maxMs = sample;
    sum += sample;
  }
  const meanMs = sum / samplesMs.length;
  const usPerOp = iterations > 0 ? (medianMs * 1000) / iterations : 0;
  return {
    medianMs: roundNumber(medianMs, 3),
    minMs: roundNumber(minMs, 3),
    maxMs: roundNumber(maxMs, 3),
    meanMs: roundNumber(meanMs, 3),
    usPerOp: roundNumber(usPerOp, 4),
  };
}

export interface CompareFeatureOptions {
  defaultTolerancePercent?: number;
  defaultMinDeltaMs?: number;
  attempts?: number;
}

export function compareFeatureToBaseline(
  measurement: FeatureMeasurement,
  baseline: FeatureBaseline | undefined,
  options: CompareFeatureOptions = {},
): FeatureComparison {
  const tolerancePercent =
    baseline?.tolerancePercent ??
    options.defaultTolerancePercent ??
    DEFAULT_BENCHMARK_TOLERANCE_PERCENT;
  const minDeltaMs =
    baseline?.minDeltaMs ?? options.defaultMinDeltaMs ?? DEFAULT_MIN_DELTA_MS;
  const attempts = options.attempts ?? 1;

  if (!baseline) {
    return {
      feature: measurement.feature,
      workloadId: measurement.workloadId,
      status: 'warn_no_baseline',
      actual: measurement,
      tolerancePercent,
      minDeltaMs,
      attempts,
    };
  }

  const expectedMs =
    baseline.iterations > 0 && baseline.usPerOp > 0
      ? (baseline.usPerOp * measurement.iterations) / 1000
      : baseline.medianMs;
  const deltaMs = roundNumber(measurement.medianMs - expectedMs, 3);

  if (baseline.usPerOp <= 0) {
    const isRegression = deltaMs > minDeltaMs;
    return {
      feature: measurement.feature,
      workloadId: measurement.workloadId,
      status: isRegression ? 'fail_regression' : 'pass',
      actual: measurement,
      baseline,
      tolerancePercent,
      minDeltaMs,
      expectedMsAtActualIterations: roundNumber(expectedMs, 3),
      deltaMs,
      attempts,
    };
  }

  const deltaPercent = roundNumber(
    ((measurement.usPerOp - baseline.usPerOp) / baseline.usPerOp) * 100,
    2,
  );
  const ratio = roundNumber(measurement.usPerOp / baseline.usPerOp, 3);

  let status: FeatureComparison['status'] = 'pass';
  if (deltaPercent > tolerancePercent && deltaMs > minDeltaMs) {
    status = 'fail_regression';
  } else if (deltaPercent < -tolerancePercent && deltaMs < -minDeltaMs) {
    status = 'improved';
  }

  return {
    feature: measurement.feature,
    workloadId: measurement.workloadId,
    status,
    actual: measurement,
    baseline,
    tolerancePercent,
    minDeltaMs,
    expectedMsAtActualIterations: roundNumber(expectedMs, 3),
    deltaMs,
    deltaPercent,
    ratio,
    attempts,
  };
}

export function summarizeComparisons(features: FeatureComparison[]): {
  status: BenchmarkReportStatus;
  summary: ModeReportSummary;
} {
  const summary: ModeReportSummary = {
    total: features.length,
    passed: 0,
    improved: 0,
    regressed: 0,
    noBaseline: 0,
  };

  for (const item of features) {
    switch (item.status) {
      case 'pass':
        summary.passed += 1;
        break;
      case 'improved':
        summary.improved += 1;
        break;
      case 'fail_regression':
        summary.regressed += 1;
        break;
      case 'warn_no_baseline':
        summary.noBaseline += 1;
        break;
    }
  }

  let status: BenchmarkReportStatus = 'pass';
  if (summary.regressed > 0) {
    status = 'fail_regression';
  } else if (summary.noBaseline > 0) {
    status = 'warn_no_baseline';
  }

  return { status, summary };
}

export function getCurrentMachineProfile(): MachineProfile {
  return getMachineProfile();
}

function roundNumber(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}
