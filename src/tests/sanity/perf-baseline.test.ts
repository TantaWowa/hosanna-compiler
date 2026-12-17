import { describe, it, expect } from 'vitest';
import {
  getMachineProfile,
  loadBaselines,
  findBaseline,
  compareToBaseline,
  buildBaselineEntry,
  upsertBaseline,
  type MachineProfile,
  type BaselineEntry,
  type BaselineFile,
} from '../../perf-baseline';

describe('sanity: perf-baseline', () => {
  it('sanity: getMachineProfile returns valid profile', () => {
    const profile = getMachineProfile();

    expect(profile.fingerprint).toBeDefined();
    expect(profile.fingerprint.length).toBe(16);
    expect(profile.cpu).toBeDefined();
    expect(profile.cpuCores).toBeGreaterThan(0);
    expect(profile.totalMemoryGB).toBeGreaterThan(0);
    expect(profile.platform).toBeDefined();
    expect(profile.arch).toBeDefined();
  });

  it('sanity: getMachineProfile fingerprint is deterministic', () => {
    const p1 = getMachineProfile();
    const p2 = getMachineProfile();
    expect(p1.fingerprint).toBe(p2.fingerprint);
    expect(p1.cpu).toBe(p2.cpu);
  });

  it('sanity: compareToBaseline warns when no baseline exists', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };

    const result = compareToBaseline(undefined, 5000, profile);
    expect(result.status).toBe('warn_no_baseline');
    expect(result.message).toContain('No performance baseline found');
    expect(result.actualDurationMs).toBe(5000);
  });

  it('sanity: compareToBaseline passes within tolerance', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const result = compareToBaseline(baseline, 12000, profile);
    expect(result.status).toBe('pass');
    expect(result.message).toContain('within tolerance');
  });

  it('sanity: compareToBaseline fails when unexpectedly faster than tolerance', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const result = compareToBaseline(baseline, 6000, profile);
    expect(result.status).toBe('fail_speedup');
    expect(result.message).toContain('PERFORMANCE BASELINE DRIFT');
    expect(result.underagePercent).toBe(40);
  });

  it('sanity: compareToBaseline fails on regression', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const result = compareToBaseline(baseline, 15000, profile);
    expect(result.status).toBe('fail_regression');
    expect(result.message).toContain('PERFORMANCE REGRESSION');
    expect(result.overagePercent).toBe(50);
  });

  it('sanity: compareToBaseline exact threshold boundary passes', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const exactThreshold = 13000;
    const result = compareToBaseline(baseline, exactThreshold, profile);
    expect(result.status).toBe('pass');
  });

  it('sanity: compareToBaseline exact lower threshold boundary passes', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const exactLowerThreshold = 7000;
    const result = compareToBaseline(baseline, exactLowerThreshold, profile);
    expect(result.status).toBe('pass');
  });

  it('sanity: compareToBaseline just over threshold fails', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const justOver = 13001;
    const result = compareToBaseline(baseline, justOver, profile);
    expect(result.status).toBe('fail_regression');
  });

  it('sanity: compareToBaseline just under lower threshold fails', () => {
    const profile: MachineProfile = {
      fingerprint: 'abc123',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
    };
    const baseline: BaselineEntry = {
      fingerprint: 'abc123',
      label: 'Test CPU (4 cores, 16GB)',
      cpu: 'Test CPU',
      cpuCores: 4,
      totalMemoryGB: 16,
      platform: 'linux',
      arch: 'x64',
      sanityDurationMs: 10000,
      tolerancePercent: 30,
      updatedAt: '2025-01-01T00:00:00.000Z',
    };

    const justUnder = 6999;
    const result = compareToBaseline(baseline, justUnder, profile);
    expect(result.status).toBe('fail_speedup');
  });

  it('sanity: buildBaselineEntry creates correct shape', () => {
    const profile: MachineProfile = {
      fingerprint: 'test123',
      cpu: 'Apple M2 Ultra',
      cpuCores: 24,
      totalMemoryGB: 192,
      platform: 'darwin',
      arch: 'arm64',
    };

    const entry = buildBaselineEntry(profile, 8500, 25);
    expect(entry.fingerprint).toBe('test123');
    expect(entry.cpu).toBe('Apple M2 Ultra');
    expect(entry.cpuCores).toBe(24);
    expect(entry.totalMemoryGB).toBe(192);
    expect(entry.sanityDurationMs).toBe(8500);
    expect(entry.tolerancePercent).toBe(25);
    expect(entry.updatedAt).toBeDefined();
    expect(entry.label).toContain('Apple M2 Ultra');
  });

  it('sanity: findBaseline returns correct entry', () => {
    const baselines: BaselineFile = {
      _comment: 'test',
      baselines: [
        {
          fingerprint: 'aaa',
          label: 'Machine A',
          cpu: 'CPU A',
          cpuCores: 8,
          totalMemoryGB: 32,
          platform: 'darwin',
          arch: 'arm64',
          sanityDurationMs: 5000,
          tolerancePercent: 30,
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
        {
          fingerprint: 'bbb',
          label: 'Machine B',
          cpu: 'CPU B',
          cpuCores: 16,
          totalMemoryGB: 64,
          platform: 'linux',
          arch: 'x64',
          sanityDurationMs: 8000,
          tolerancePercent: 20,
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
    };

    const found = findBaseline(baselines, 'bbb');
    expect(found).toBeDefined();
    expect(found?.cpu).toBe('CPU B');
    expect(found?.sanityDurationMs).toBe(8000);

    const notFound = findBaseline(baselines, 'ccc');
    expect(notFound).toBeUndefined();
  });

  it('sanity: upsertBaseline inserts new entry', () => {
    const baselines: BaselineFile = { _comment: 'test', baselines: [] };
    const entry = buildBaselineEntry(
      { fingerprint: 'new', cpu: 'New', cpuCores: 4, totalMemoryGB: 16, platform: 'linux', arch: 'x64' },
      5000,
    );
    upsertBaseline(baselines, entry);
    expect(baselines.baselines.length).toBe(1);
    expect(baselines.baselines[0].fingerprint).toBe('new');
  });

  it('sanity: upsertBaseline updates existing entry', () => {
    const baselines: BaselineFile = {
      _comment: 'test',
      baselines: [
        {
          fingerprint: 'existing',
          label: 'Old',
          cpu: 'Old CPU',
          cpuCores: 4,
          totalMemoryGB: 16,
          platform: 'linux',
          arch: 'x64',
          sanityDurationMs: 5000,
          tolerancePercent: 30,
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ],
    };
    const entry = buildBaselineEntry(
      { fingerprint: 'existing', cpu: 'Old CPU', cpuCores: 4, totalMemoryGB: 16, platform: 'linux', arch: 'x64' },
      6000,
    );
    upsertBaseline(baselines, entry);
    expect(baselines.baselines.length).toBe(1);
    expect(baselines.baselines[0].sanityDurationMs).toBe(6000);
  });

  it('sanity: loadBaselines returns empty file if path does not exist', () => {
    const result = loadBaselines();
    expect(result).toBeDefined();
    expect(result.baselines).toBeDefined();
    expect(Array.isArray(result.baselines)).toBe(true);
  });
});
