import { describe, it, beforeEach, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

// These tests validate overall build timeout enforcement

describe.skip('build timeout', () => {
  beforeEach(() => {
    delete process.env.HSC_MAX_SECONDS_BEFORE_TIMEOUT;
  });

      it('fails when build exceeds maxSecondsBeforeTimeout (config)', async () => {
    const files: HsTestFile[] = [
      new HsTestFile('source/main.ts', `export function a(){ return 1 }`)
    ];
    // Set a very low threshold to force failure - use 0.1 seconds (100ms) which should be exceeded
    const maxSecondsBeforeTimeout = 0.1;
    const timeoutRefreshRateMs = 10; // Check every 10ms for fast testing

    // Expect the build to fail with a timeout error
    await expect(async () => {
      await transpileAndExpectBrsErrors(files, /BuildTimeoutExceeded:/, false, {
        maxSecondsBeforeTimeout,
        timeoutRefreshRateMs
      });
    }).rejects.toThrow(/Build exceeded maxSecondsBeforeTimeout/);
  });

  it('env var HSC_MAX_SECONDS_BEFORE_TIMEOUT overrides config', async () => {
    const files: HsTestFile[] = [
      new HsTestFile('source/main.ts', `export function a(){ return 1 }`)
    ];
    process.env.HSC_MAX_SECONDS_BEFORE_TIMEOUT = '0.1';
    process.env.HSC_TIMEOUT_REFRESH_RATE_MS = '10';

    // Expect the build to fail with a timeout error
    await expect(async () => {
      await transpileAndExpectBrsErrors(files, /BuildTimeoutExceeded:/);
    }).rejects.toThrow(/Build exceeded maxSecondsBeforeTimeout/);
  });

  it('periodic timeout checking catches long-running builds early', async () => {
    const files: HsTestFile[] = [
      new HsTestFile('source/main.ts', `export function a(){ return 1 }`)
    ];
    // Set a higher threshold but very fast refresh rate for testing
    // This should NOT timeout since the build completes in ~200ms
    const maxSecondsBeforeTimeout = 1.0; // 1 second threshold
    const timeoutRefreshRateMs = 10; // Check every 10ms for fast testing
    await transpileAndExpectBrsErrors(files, undefined, false, {
      maxSecondsBeforeTimeout,
      timeoutRefreshRateMs
    });
  });

  it('timeout refresh rate is configurable via environment variable', async () => {
    const files: HsTestFile[] = [
      new HsTestFile('source/main.ts', `export function a(){ return 1 }`)
    ];
    // Set environment variable for fast testing
    process.env.HSC_TIMEOUT_REFRESH_RATE_MS = '10';
    process.env.HSC_MAX_SECONDS_BEFORE_TIMEOUT = '1.0';

    try {
      // This should NOT timeout since the build completes in ~200ms
      await transpileAndExpectBrsErrors(files, undefined);
    } finally {
      // Clean up environment variables
      delete process.env.HSC_TIMEOUT_REFRESH_RATE_MS;
      delete process.env.HSC_MAX_SECONDS_BEFORE_TIMEOUT;
    }
  });

    it('timeout checking actually fires and throws error', async () => {
    const files: HsTestFile[] = [
      new HsTestFile('source/main.ts', `export function a(){ return 1 }`)
    ];
    // Use a very aggressive timeout that should definitely trigger
    const maxSecondsBeforeTimeout = 0.05; // 50ms - should definitely be exceeded
    const timeoutRefreshRateMs = 5; // Check every 5ms for very fast testing

    console.info('🧪 Testing timeout with 50ms limit and 5ms refresh rate');

    // Expect the build to fail with a timeout error
    await expect(async () => {
      await transpileAndExpectBrsErrors(files, undefined, false, {
        maxSecondsBeforeTimeout,
        timeoutRefreshRateMs
      });
    }).rejects.toThrow(/Build exceeded maxSecondsBeforeTimeout/);
  });
});