import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Test actual production code patterns to verify they work with our changes
 */
describe('Production code patterns verification', async () => {

  it('validateCodeFormat - RegExp object with match() and boolean coercion', async () => {
    // Pattern: const valid = !!code.match(re);
    // This tests: new RegExp(...).match() returns array/null, and !! converts to boolean
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          // Simulating: const re = new RegExp(/^[0-9]{6}$/);
          const re = new RegExp('^[0-9]{6}$');

          // Valid code
          const code1 = '123456';
          const valid1 = !!code1.match(re);

          // Invalid code
          const code2 = '12345';
          const valid2 = !!code2.match(re);

          // Invalid code (too long)
          const code3 = '1234567';
          const valid3 = !!code3.match(re);

          // Invalid code (non-numeric)
          const code4 = 'abc123';
          const valid4 = !!code4.match(re);

          ht_return([
            ht_testResult(valid1, true),
            ht_testResult(valid2, false),
            ht_testResult(valid3, false),
            ht_testResult(valid4, false)
          ]);
        }
      `)
    ]);
  });

  it('validateCodeFormat - RegExp with pattern from variable', async () => {
    // Pattern: const re = new RegExp(this.appSettings.otpFormat || /^[0-9]{6}$/);
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const otpFormat = '^[0-9]{6}$';
          const re = new RegExp(otpFormat);
          const code = '123456';
          const valid = !!code.match(re);

          ht_return([
            ht_testResult(valid, true)
          ]);
        }
      `)
    ]);
  });

  it('extractTabNameFromTabId - regex literal with capture group access', async () => {
    // Pattern: const match = tabId.match(regex); return match ? `tab.${match[1]}` : null;
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /-(\\w+)-tab$/;

          // Valid tab ID
          const tabId1 = 'some-home-tab';
          const match1 = tabId1.match(regex);
          const result1 = match1 ? 'tab.' + match1[1] : null;

          // Another valid tab ID
          const tabId2 = 'other-settings-tab';
          const match2 = tabId2.match(regex);
          const result2 = match2 ? 'tab.' + match2[1] : null;

          // Invalid tab ID (no match)
          const tabId3 = 'some-other-id';
          const match3 = tabId3.match(regex);
          const result3 = match3 ? 'tab.' + match3[1] : null;

          // Invalid tab ID (doesn't end with -tab)
          const tabId4 = 'some-home-button';
          const match4 = tabId4.match(regex);
          const result4 = match4 ? 'tab.' + match4[1] : null;

          ht_return([
            ht_testResult(result1, 'tab.home'),
            ht_testResult(result2, 'tab.settings'),
            ht_testResult(result3 === null, true),
            ht_testResult(result4 === null, true)
          ]);
        }
      `)
    ]);
  });

  it('extractTabNameFromTabId - null check before accessing match[1]', async () => {
    // Pattern: return match ? `tab.${match[1]}` : null;
    // Tests that accessing match[1] works when match is not null
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /-(\\w+)-tab$/;
          const tabId = 'nav-home-tab';
          const match = tabId.match(regex);

          // Test that match is not null
          const hasMatch = match !== null;

          // Test accessing capture group
          const captureGroup = hasMatch ? match[1] : null;

          // Test full pattern
          const result = match ? 'tab.' + match[1] : null;

          ht_return([
            ht_testResult(hasMatch, true),
            ht_testResult(captureGroup, 'home'),
            ht_testResult(result, 'tab.home')
          ]);
        }
      `)
    ]);
  });

  it('Combined pattern - match() with boolean coercion and capture group access', async () => {
    // Tests both patterns together
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          // Pattern 1: validateCodeFormat
          const re = new RegExp('^[0-9]{6}$');
          const code = '123456';
          const valid = !!code.match(re);

          // Pattern 2: extractTabNameFromTabId
          const regex = /-(\\w+)-tab$/;
          const tabId = 'nav-home-tab';
          const match = tabId.match(regex);
          const tabName = match ? 'tab.' + match[1] : null;

          ht_return([
            ht_testResult(valid, true),
            ht_testResult(tabName, 'tab.home')
          ]);
        }
      `)
    ]);
  });
});

