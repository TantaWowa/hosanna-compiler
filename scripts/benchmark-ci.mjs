import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const { runBenchmarkCli } = require('../dist/benchmarks/cli.js');
const [baseDir, baseSha, ...args] = process.argv.slice(2);
const { executeWorkload } = require(path.resolve(baseDir, 'dist/benchmarks/executor.js'));
let baseMs = 0;
const start = performance.now();
const result = await runBenchmarkCli(args, {
  baselineGitRef: baseSha,
  failOnMissingBaseline: true,
  async executeBaselineFn(workload, params) {
    const before = performance.now();
    const measurements = await executeWorkload(workload, params);
    baseMs += performance.now() - before;
    return measurements;
  },
});
const elapsed = performance.now() - start;
console.log(result.output);
console.log(`Paired benchmark wall time: ${elapsed.toFixed(0)} ms, including ${baseMs.toFixed(0)} ms for base ${baseSha}`);
process.exitCode = result.exitCode;
