import os from 'os';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface MachineProfile {
  fingerprint: string;
  cpu: string;
  cpuCores: number;
  totalMemoryGB: number;
  platform: string;
  arch: string;
}

export interface BaselineEntry {
  fingerprint: string;
  label: string;
  cpu: string;
  cpuCores: number;
  totalMemoryGB: number;
  platform: string;
  arch: string;
  sanityDurationMs: number;
  tolerancePercent: number;
  updatedAt: string;
}

export interface BaselineFile {
  _comment: string;
  baselines: BaselineEntry[];
}

const DEFAULT_TOLERANCE_PERCENT = 30;
const BASELINES_FILENAME = 'perf-baselines.json';

export function getMachineProfile(): MachineProfile {
  const cpus = os.cpus();
  const cpuModel = cpus.length > 0 ? cpus[0].model.trim() : 'unknown';
  const cpuCores = cpus.length;
  const totalMemoryGB = Math.round(os.totalmem() / (1024 * 1024 * 1024));
  const platform = os.platform();
  const arch = os.arch();

  const fingerprintData = `${cpuModel}|${cpuCores}|${totalMemoryGB}|${platform}|${arch}`;
  const fingerprint = crypto.createHash('sha256').update(fingerprintData).digest('hex').slice(0, 16);

  return { fingerprint, cpu: cpuModel, cpuCores, totalMemoryGB, platform, arch };
}

export function getBaselineFilePath(): string {
  return path.resolve(__dirname, '..', BASELINES_FILENAME);
}

export function loadBaselines(): BaselineFile {
  const filePath = getBaselineFilePath();
  if (!fs.existsSync(filePath)) {
    return createEmptyBaselineFile();
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as BaselineFile;
  } catch {
    return createEmptyBaselineFile();
  }
}

function createEmptyBaselineFile(): BaselineFile {
  return {
    _comment: 'Performance baselines for sanity tests. Keyed by machine hardware fingerprint. Editable by humans.',
    baselines: [],
  };
}

export function findBaseline(baselines: BaselineFile, fingerprint: string): BaselineEntry | undefined {
  return baselines.baselines.find(b => b.fingerprint === fingerprint);
}

export function upsertBaseline(baselines: BaselineFile, entry: BaselineEntry): void {
  const idx = baselines.baselines.findIndex(b => b.fingerprint === entry.fingerprint);
  if (idx >= 0) {
    baselines.baselines[idx] = entry;
  } else {
    baselines.baselines.push(entry);
  }
}

export function saveBaselines(baselines: BaselineFile): void {
  const filePath = getBaselineFilePath();
  fs.writeFileSync(filePath, JSON.stringify(baselines, null, 2) + '\n', 'utf-8');
}

export interface ComparisonResult {
  status: 'pass' | 'warn_no_baseline' | 'fail_regression' | 'fail_speedup';
  message: string;
  baselineDurationMs?: number;
  actualDurationMs: number;
  tolerancePercent?: number;
  overagePercent?: number;
  underagePercent?: number;
}

export function compareToBaseline(
  baseline: BaselineEntry | undefined,
  actualDurationMs: number,
  profile: MachineProfile,
): ComparisonResult {
  if (!baseline) {
    return {
      status: 'warn_no_baseline',
      message:
        `⚠️  No performance baseline found for this machine (${profile.cpu}, ${profile.cpuCores} cores, ${profile.totalMemoryGB}GB RAM, ${profile.platform}/${profile.arch}).\n` +
        `   Fingerprint: ${profile.fingerprint}\n` +
        `   Assuming baseline is safe. Run will be recorded for future comparisons.\n` +
        `   To manually set a baseline, edit ${BASELINES_FILENAME}.`,
      actualDurationMs,
    };
  }

  const tolerancePercent = baseline.tolerancePercent ?? DEFAULT_TOLERANCE_PERCENT;
  const upperThreshold = baseline.sanityDurationMs * (1 + tolerancePercent / 100);
  const lowerThreshold = baseline.sanityDurationMs * (1 - tolerancePercent / 100);

  if (actualDurationMs >= lowerThreshold && actualDurationMs <= upperThreshold) {
    return {
      status: 'pass',
      message:
        `✅ Sanity test duration ${fmtMs(actualDurationMs)} is within tolerance ` +
        `(baseline: ${fmtMs(baseline.sanityDurationMs)}, tolerance: ${tolerancePercent}%, ` +
        `range: ${fmtMs(lowerThreshold)}-${fmtMs(upperThreshold)}).`,
      baselineDurationMs: baseline.sanityDurationMs,
      actualDurationMs,
      tolerancePercent,
    };
  }

  if (actualDurationMs < lowerThreshold) {
    const underagePercent = ((baseline.sanityDurationMs - actualDurationMs) / baseline.sanityDurationMs) * 100;
    return {
      status: 'fail_speedup',
      message:
        `❌ PERFORMANCE BASELINE DRIFT DETECTED\n` +
        `   Sanity test duration: ${fmtMs(actualDurationMs)}\n` +
        `   Baseline:             ${fmtMs(baseline.sanityDurationMs)}\n` +
        `   Tolerance:            ${tolerancePercent}%\n` +
        `   Minimum threshold:    ${fmtMs(lowerThreshold)}\n` +
        `   Underage:             -${underagePercent.toFixed(1)}%\n` +
        `   Machine:              ${baseline.label} (${baseline.fingerprint})\n\n` +
        `   If this speedup is expected, update the baseline in ${BASELINES_FILENAME}.\n` +
        `   Otherwise verify the sanity suite still ran the expected work.`,
      baselineDurationMs: baseline.sanityDurationMs,
      actualDurationMs,
      tolerancePercent,
      underagePercent,
    };
  }

  const overagePercent = ((actualDurationMs - baseline.sanityDurationMs) / baseline.sanityDurationMs) * 100;
  return {
    status: 'fail_regression',
    message:
      `❌ PERFORMANCE REGRESSION DETECTED\n` +
      `   Sanity test duration: ${fmtMs(actualDurationMs)}\n` +
      `   Baseline:             ${fmtMs(baseline.sanityDurationMs)}\n` +
      `   Tolerance:            ${tolerancePercent}%\n` +
      `   Maximum threshold:    ${fmtMs(upperThreshold)}\n` +
      `   Overage:              +${overagePercent.toFixed(1)}%\n` +
      `   Machine:              ${baseline.label} (${baseline.fingerprint})\n\n` +
      `   If this increase is expected, update the baseline in ${BASELINES_FILENAME}\n` +
      `   or increase the tolerancePercent for this machine.`,
    baselineDurationMs: baseline.sanityDurationMs,
    actualDurationMs,
    tolerancePercent,
    overagePercent,
  };
}

export function buildBaselineEntry(
  profile: MachineProfile,
  durationMs: number,
  tolerancePercent = DEFAULT_TOLERANCE_PERCENT,
): BaselineEntry {
  return {
    fingerprint: profile.fingerprint,
    label: `${profile.cpu} (${profile.cpuCores} cores, ${profile.totalMemoryGB}GB)`,
    cpu: profile.cpu,
    cpuCores: profile.cpuCores,
    totalMemoryGB: profile.totalMemoryGB,
    platform: profile.platform,
    arch: profile.arch,
    sanityDurationMs: Math.round(durationMs),
    tolerancePercent,
    updatedAt: new Date().toISOString(),
  };
}

function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}
