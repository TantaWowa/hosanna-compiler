import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Test actual production code patterns to verify they work with our changes
 */
describe('Production code verification - base64ToArrayBuffer and base64ToBytes', async () => {

  it('base64ToArrayBuffer - exact production code pattern', async () => {
    // Exact pattern from production: b64.replace(/-/g, '+').replace(/_/g, '/')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          // Simulating: const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
          const b64 = 'SGVsbG8gV29ybGQ-'; // URL-safe base64 ending with -
          const replaced = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(replaced, 'SGVsbG8gV29ybGQ+')
          ]);
        }
      `)
    ]);
  });

  it('base64ToArrayBuffer - with underscores', async () => {
    // Exact pattern from production: b64.replace(/-/g, '+').replace(/_/g, '/')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'SGVsbG8gV29ybGQ_'; // URL-safe base64 ending with _
          const replaced = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(replaced, 'SGVsbG8gV29ybGQ/')
          ]);
        }
      `)
    ]);
  });

  it('base64ToArrayBuffer - with both hyphens and underscores', async () => {
    // Exact pattern from production: b64.replace(/-/g, '+').replace(/_/g, '/')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'SGVsbG8gV29ybGQ-VGVzdA_'; // URL-safe base64 with both - and _
          const replaced = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(replaced, 'SGVsbG8gV29ybGQ+VGVzdA/')
          ]);
        }
      `)
    ]);
  });

  it('base64ToBytes - exact production code pattern', async () => {
    // Exact pattern from production: b64.replace(/-/g, '+').replace(/_/g, '/')
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'SGVsbG8gV29ybGQ-';
          const replaced = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(replaced, 'SGVsbG8gV29ybGQ+')
          ]);
        }
      `)
    ]);
  });

  it('Multiple replacements in sequence - production pattern', async () => {
    // Testing the exact chained pattern used in production
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const b64 = 'a-b_c-d_e-f';
          const result = b64.replace(/-/g, '+').replace(/_/g, '/');
          ht_return([
            ht_testResult(result, 'a+b/c+d/e+f')
          ]);
        }
      `)
    ]);
  });
});

