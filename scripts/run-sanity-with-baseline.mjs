#!/usr/bin/env node

/**
 * Wrapper around `npm run test:sanity` that measures total wall-clock
 * duration and compares it against a per-machine performance baseline
 * stored in perf-baselines.json at the repo root.
 *
 * Exit codes:
 *   0 — tests passed and duration within tolerance (or no baseline yet)
 *   1 — tests failed (vitest returned non-zero)
 *   2 — tests passed but duration was outside baseline tolerance on every attempt
 */

import { execSync } from 'child_process';
import { performance } from 'perf_hooks';
import os from 'os';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASELINES_PATH = path.resolve(__dirname, '..', 'perf-baselines.json');
const DEFAULT_TOLERANCE_PERCENT = 30;
const MAX_REGRESSION_ATTEMPTS = 3;
const SEPARATOR = '═'.repeat(72);
const THIN_SEP = '─'.repeat(72);

// ── Machine fingerprinting ──────────────────────────────────────────────

function getMachineProfile() {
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

// ── Baseline file I/O ───────────────────────────────────────────────────

function loadBaselines() {
  if (!fs.existsSync(BASELINES_PATH)) {
    return { baselines: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(BASELINES_PATH, 'utf-8'));
  } catch {
    return { baselines: [] };
  }
}

function saveBaselines(data) {
  fs.writeFileSync(BASELINES_PATH, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

function findBaseline(data, fingerprint) {
  return data.baselines.find(b => b.fingerprint === fingerprint);
}

// ── Comparison ──────────────────────────────────────────────────────────

function compareToBaseline(baseline, actualMs, profile) {
  if (!baseline) {
    return {
      status: 'warn_no_baseline',
      message:
        `⚠️  No performance baseline found for this machine.\n` +
        `   CPU:         ${profile.cpu}\n` +
        `   Cores:       ${profile.cpuCores}\n` +
        `   RAM:         ${profile.totalMemoryGB}GB\n` +
        `   Platform:    ${profile.platform}/${profile.arch}\n` +
        `   Fingerprint: ${profile.fingerprint}\n` +
        `   Assuming baseline is safe. This run will be recorded for future comparisons.`,
    };
  }

  const tolerancePercent = baseline.tolerancePercent ?? DEFAULT_TOLERANCE_PERCENT;
  const upperThreshold = baseline.sanityDurationMs * (1 + tolerancePercent / 100);
  const lowerThreshold = baseline.sanityDurationMs * (1 - tolerancePercent / 100);

  if (actualMs >= lowerThreshold && actualMs <= upperThreshold) {
    return {
      status: 'pass',
      message:
        `✅ Sanity test duration ${fmtMs(actualMs)} is within tolerance\n` +
        `   Baseline:       ${fmtMs(baseline.sanityDurationMs)}\n` +
        `   Tolerance:      ${tolerancePercent}%\n` +
        `   Allowed range:  ${fmtMs(lowerThreshold)} - ${fmtMs(upperThreshold)}`,
    };
  }

  if (actualMs < lowerThreshold) {
    const underage = ((baseline.sanityDurationMs - actualMs) / baseline.sanityDurationMs) * 100;
    return {
      status: 'fail_speedup',
      message:
        `❌ PERFORMANCE BASELINE DRIFT DETECTED\n` +
        `   Sanity test duration: ${fmtMs(actualMs)}\n` +
        `   Baseline:             ${fmtMs(baseline.sanityDurationMs)}\n` +
        `   Tolerance:            ${tolerancePercent}%\n` +
        `   Minimum threshold:    ${fmtMs(lowerThreshold)}\n` +
        `   Underage:             -${underage.toFixed(1)}%\n` +
        `   Machine:              ${baseline.label} (${baseline.fingerprint})\n\n` +
        `   If this speedup is expected, update the baseline in perf-baselines.json.\n` +
        `   Otherwise verify the sanity suite still ran the expected work.`,
    };
  }

  const overage = ((actualMs - baseline.sanityDurationMs) / baseline.sanityDurationMs) * 100;
  return {
    status: 'fail_regression',
    message:
      `❌ PERFORMANCE REGRESSION DETECTED\n` +
      `   Sanity test duration: ${fmtMs(actualMs)}\n` +
      `   Baseline:             ${fmtMs(baseline.sanityDurationMs)}\n` +
      `   Tolerance:            ${tolerancePercent}%\n` +
      `   Maximum threshold:    ${fmtMs(upperThreshold)}\n` +
      `   Overage:              +${overage.toFixed(1)}%\n` +
      `   Machine:              ${baseline.label} (${baseline.fingerprint})\n\n` +
      `   If this increase is expected, update the baseline in perf-baselines.json\n` +
      `   or increase the tolerancePercent for this machine.`,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────

function fmtMs(ms) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(2)}s`;
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}m ${rem.toFixed(1)}s`;
}

// ── Main ────────────────────────────────────────────────────────────────

function main() {
  const profile = getMachineProfile();

  console.info(SEPARATOR);
  console.info('  SANITY TEST PERFORMANCE BASELINE CHECK');
  console.info(SEPARATOR);
  console.info(`  Machine:     ${profile.cpu}`);
  console.info(`  Cores:       ${profile.cpuCores}`);
  console.info(`  RAM:         ${profile.totalMemoryGB}GB`);
  console.info(`  Platform:    ${profile.platform}/${profile.arch}`);
  console.info(`  Fingerprint: ${profile.fingerprint}`);
  console.info(THIN_SEP);

  const baselines = loadBaselines();
  const existing = findBaseline(baselines, profile.fingerprint);

  if (existing) {
    console.info(`  Baseline:    ${fmtMs(existing.sanityDurationMs)} (tolerance: ${existing.tolerancePercent}%)`);
    console.info(`  Recorded:    ${existing.updatedAt}`);
  } else {
    console.info('  Baseline:    (none — first run on this machine)');
  }
  console.info(SEPARATOR);
  console.info('');

  for (let attempt = 1; attempt <= MAX_REGRESSION_ATTEMPTS; attempt += 1) {
    if (attempt > 1) {
      console.info(`  Retrying timing check (${attempt}/${MAX_REGRESSION_ATTEMPTS}) to exclude transient runner load.`);
      console.info('');
    }

    const startMs = performance.now();
    let testsExitCode = 0;

    try {
      execSync('npm run test:sanity', {
        stdio: 'inherit',
        env: { ...process.env },
        cwd: path.resolve(__dirname, '..'),
      });
    } catch (err) {
      testsExitCode = err.status ?? 1;
    }

    const durationMs = performance.now() - startMs;

    console.info('');
    console.info(SEPARATOR);
    console.info(`  SANITY TEST TIMING RESULTS (ATTEMPT ${attempt}/${MAX_REGRESSION_ATTEMPTS})`);
    console.info(SEPARATOR);
    console.info(`  Duration: ${fmtMs(durationMs)}`);
    console.info('');

    if (testsExitCode !== 0) {
      console.error(`  ❌ Sanity tests failed (exit code ${testsExitCode}).`);
      console.error('  Skipping performance baseline comparison and retries.');
      console.info(SEPARATOR);
      process.exit(1);
    }

    const result = compareToBaseline(existing, durationMs, profile);
    console.info(result.message);
    console.info('');

    if (result.status === 'warn_no_baseline') {
      const entry = {
        fingerprint: profile.fingerprint,
        label: `${profile.cpu} (${profile.cpuCores} cores, ${profile.totalMemoryGB}GB)`,
        cpu: profile.cpu,
        cpuCores: profile.cpuCores,
        totalMemoryGB: profile.totalMemoryGB,
        platform: profile.platform,
        arch: profile.arch,
        sanityDurationMs: Math.round(durationMs),
        tolerancePercent: DEFAULT_TOLERANCE_PERCENT,
        updatedAt: new Date().toISOString(),
      };
      baselines.baselines.push(entry);
      saveBaselines(baselines);
      console.info(`  📝 Baseline recorded: ${fmtMs(durationMs)}`);
      console.info('     Saved to perf-baselines.json — commit this file to track future runs.');
      console.info(SEPARATOR);
      process.exit(0);
    }

    if (result.status === 'pass') {
      console.info(SEPARATOR);
      process.exit(0);
    }

    if (result.status === 'fail_speedup' || attempt === MAX_REGRESSION_ATTEMPTS) {
      console.info(SEPARATOR);
      process.exit(2);
    }

    console.info('  The tests passed, but shared-runner load can inflate wall-clock timing.');
    console.info('  The baseline and tolerance remain unchanged; retrying the complete sanity suite.');
    console.info(SEPARATOR);
  }
}

main();
