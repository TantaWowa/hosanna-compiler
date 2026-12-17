/* eslint-env node */
import { defineConfig } from 'vitest/config';
import process from 'node:process';

// Force a consistent timezone for all test runs to avoid machine-dependent
// differences in date formatting/serialization (e.g., toISOString/toString)
process.env.TZ = 'UTC'

export default defineConfig({
  test: {
    // Ensure coverage is completely disabled in all environments
    coverage: {
      enabled: false
    },
    // Avoid browser runner hooks that may attempt coverage RPC
    browser: {
      enabled: false
    }
  }
});


