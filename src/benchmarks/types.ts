import type { HsConfig } from '../HsConfig';
import type { HsTestFile } from '../HsFile';
import type { MachineProfile } from '../perf-baseline';

export type BenchmarkMode = 'canary' | 'in-depth';

export type BenchmarkOutputFormat = 'text' | 'json' | 'markdown';

export type BenchmarkWorkloadGroup = 'core' | 'opt-in';

export type BenchmarkGroupFilter = BenchmarkWorkloadGroup | 'all';

export interface WorkloadRunParams {
  mode: BenchmarkMode;
  iterations: number;
  warmupRuns: number;
  sampleRuns: number;
}

export interface BenchmarkWorkload {
  id: string;
  description: string;
  /** Compatibility group (`core` runs on pre-async tags and main; `opt-in` is main-only). Defaults to `'core'`. */
  group?: BenchmarkWorkloadGroup;
  /** Feature IDs produced by this workload (primary in canary, primary + sub-cases in in-depth). Defaults to `[id]`. */
  features?: string[];
  /** Iteration count used in canary mode. */
  canaryIterations: number;
  /** Iteration count used in in-depth mode. */
  inDepthIterations: number;
  /** Optional Hosanna compiler configuration overrides. */
  configOverrides?: Partial<HsConfig>;
  /** Build virtual TypeScript files for this workload. */
  createFiles: (params: WorkloadRunParams) => HsTestFile[];
}

export interface RawBrsBenchmarkEntry {
  feature: string;
  iterations: number;
  samplesMs: number[];
  checksum: number | string | boolean;
  expectedChecksum: number | string | boolean;
  warmupMs?: number[];
}

export interface FeatureMeasurement {
  workloadId: string;
  feature: string;
  iterations: number;
  warmupRuns: number;
  sampleRuns: number;
  samplesMs: number[];
  medianMs: number;
  minMs: number;
  maxMs: number;
  meanMs: number;
  /** Microseconds per operation based on medianMs / iterations. */
  usPerOp: number;
  /** TypeScript-to-BrightScript compile time in milliseconds (isolated from execution). */
  compileMs: number;
  checksumPassed: boolean;
}

export interface FeatureBaseline {
  usPerOp: number;
  medianMs: number;
  iterations: number;
  tolerancePercent?: number;
  minDeltaMs?: number;
}

export interface BenchmarkMachineBaseline {
  fingerprint: string;
  label: string;
  cpu: string;
  cpuCores: number;
  totalMemoryGB: number;
  platform: string;
  arch: string;
  tolerancePercent: number;
  minDeltaMs?: number;
  updatedAt: string;
  gitRef?: string;
  gitSha?: string;
  features: Record<string, FeatureBaseline>;
}

export interface BenchmarkBaselineFile {
  _comment: string;
  schemaVersion: 1;
  baselines: BenchmarkMachineBaseline[];
}

export type FeatureComparisonStatus =
  | 'pass'
  | 'improved'
  | 'fail_regression'
  | 'warn_no_baseline';

export interface FeatureComparison {
  feature: string;
  workloadId: string;
  status: FeatureComparisonStatus;
  actual: FeatureMeasurement;
  baseline?: FeatureBaseline;
  tolerancePercent: number;
  minDeltaMs: number;
  /** Expected runtime (ms) at actual.iterations derived from baseline.usPerOp. */
  expectedMsAtActualIterations?: number;
  /** Signed runtime difference (ms): positive means slower than baseline. */
  deltaMs?: number;
  /** Signed percent difference based on usPerOp: positive means slower than baseline. */
  deltaPercent?: number;
  /** Speed ratio actual.usPerOp / baseline.usPerOp (>1 means slower). */
  ratio?: number;
  /** Number of canary attempts executed for this feature. */
  attempts: number;
}

export type BenchmarkReportStatus = 'pass' | 'fail_regression' | 'warn_no_baseline';

export interface ModeReportSummary {
  total: number;
  passed: number;
  improved: number;
  regressed: number;
  noBaseline: number;
}

export interface ModeRunReport {
  mode: BenchmarkMode;
  status: BenchmarkReportStatus;
  timestamp: string;
  machine: MachineProfile;
  baselineFingerprint?: string;
  baselineGitRef?: string;
  baselineUpdatedAt?: string;
  /** Sum of median BrightScript execution times across features (ms). */
  totalBrsExecutionMs: number;
  /** Sum of TypeScript-to-BrightScript compile times across workloads (ms). */
  totalCompileMs: number;
  /** Wall-clock time of this mode run including compilation and emulator overhead (ms). */
  totalWallClockMs: number;
  summary: ModeReportSummary;
  features: FeatureComparison[];
}

export interface BenchmarkRunResult {
  status: BenchmarkReportStatus;
  exitCode: number;
  requestedMode: BenchmarkMode;
  autoTriggeredInDepth: boolean;
  canary?: ModeRunReport;
  inDepth?: ModeRunReport;
  effectiveReport: ModeRunReport;
}
