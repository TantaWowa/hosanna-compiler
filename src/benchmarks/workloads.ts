import { HsTestFile } from '../HsFile';
import type {
  BenchmarkGroupFilter,
  BenchmarkWorkload,
  WorkloadRunParams,
} from './types';
import { CORE_WORKLOADS } from './workloads-core';
import { OPT_IN_WORKLOADS } from './workloads-opt-in';

/**
 * Minimal built-in smoke workload proving end-to-end transpilation,
 * isolated BrightScript roTimespan timing, warmup filtering, and checksum validation.
 */
export const smokeLoopWorkload: BenchmarkWorkload = {
  id: 'smoke-loop',
  group: 'core',
  description: 'Minimal arithmetic and function-call loop smoke benchmark',
  features: ['smoke-loop'],
  canaryIterations: 2000,
  inDepthIterations: 8000,
  createFiles: (params: WorkloadRunParams) => [
    new HsTestFile(
      'source/main.ts',
      `
      // hs:no-module
      function stepValue(acc: number, i: number): number {
        return acc + (i % 7) + 1;
      }

      function runLoop(n: number): number {
        let total = 0;
        for (let i = 0; i < n; i++) {
          total = stepValue(total, i);
        }
        return total;
      }

      function computeExpected(n: number): number {
        const fullCycles = Math.floor(n / 7);
        const rem = n - fullCycles * 7;
        // Sum of (0..6) + 7*1 = 21 + 7 = 28 per full cycle of 7
        let expected = fullCycles * 28;
        for (let r = 0; r < rem; r++) {
          expected = expected + r + 1;
        }
        return expected;
      }

      function _main() {
        const iterations = ${params.iterations};
        const expected = computeExpected(iterations);
        const entry = ht_benchMeasure(
          'smoke-loop',
          iterations,
          ${params.warmupRuns},
          ${params.sampleRuns},
          expected,
          () => runLoop(iterations)
        );
        ht_return([entry]);
      }
      `,
    ),
  ],
};

export { CORE_WORKLOADS, OPT_IN_WORKLOADS };

export const ALL_WORKLOADS: BenchmarkWorkload[] = [...CORE_WORKLOADS, ...OPT_IN_WORKLOADS];

/** Default workloads run apples-to-apples on both pre-async baseline tags and main. */
export const DEFAULT_WORKLOADS: BenchmarkWorkload[] = CORE_WORKLOADS;

export function getWorkloadsByGroup(group: BenchmarkGroupFilter = 'core'): BenchmarkWorkload[] {
  switch (group) {
    case 'core':
      return CORE_WORKLOADS;
    case 'opt-in':
      return OPT_IN_WORKLOADS;
    case 'all':
      return ALL_WORKLOADS;
  }
}

export function filterWorkloads(
  workloads: BenchmarkWorkload[],
  featureFilter?: string[],
): BenchmarkWorkload[] {
  if (!featureFilter || featureFilter.length === 0) {
    return workloads;
  }
  const wanted = new Set(featureFilter.map(item => item.trim()).filter(Boolean));
  if (wanted.size === 0) {
    return workloads;
  }
  return workloads.filter(workload => {
    if (wanted.has(workload.id)) {
      return true;
    }
    const features = workload.features ?? [workload.id];
    return features.some(feature => wanted.has(feature));
  });
}
