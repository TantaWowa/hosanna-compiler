/* eslint-env node */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'src/tests/benchmarks/benchmark-runner.test.ts',
      'src/tests/benchmarks/benchmark-workloads.test.ts',
      'src/tests/comments/comments.test.ts',
      'src/tests/functions/functions.test.ts',
      'src/tests/loops/for-of.test.ts',
      'src/tests/operators/operator.test.ts',
      'src/tests/sanity/*.test.ts',
      'src/tests/package-metadata.test.ts',
      'src/tests/update-check.test.ts',
    ],
    server: {
      deps: {
        inline: ['@tantawowa/hosanna-supported-apis'],
      },
    },
  },
});
