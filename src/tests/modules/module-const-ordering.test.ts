import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Repro for const ordering bug: exported const assigned to a later non-exported const.
// Expect: module init should honor source order so RHS is defined before assignment.

describe('module const ordering with non-exported RHS', () => {
  it('exports ENV that references later-declared exported ENV_DEV_OLD', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/config.ts', `
        export const ENV_DEV = {
          CLIENT_ID: 'A',
          API_KEY: 'B',
          NPAW_ACCOUNT_CODE: 'C',
          ROKU_DEV_ID: "D",
          ROKU_DEV_PASSWORD: 'D',
          ROKU_PKG_NAME: 'E'
        };

        export const ENV_PROD = {
          CLIENT_ID: 'A',
          API_KEY: 'B',
          NPAW_ACCOUNT_CODE: 'C',
          ROKU_DEV_ID: "D",
          ROKU_DEV_PASSWORD: 'D',
          ROKU_PKG_NAME: 'E'
        };

        export const ENV_DEV_OLD = {
          CLIENT_ID: 'F',
          API_KEY: 'G',
          NPAW_ACCOUNT_CODE: 'C',
          ROKU_DEV_ID: 'D',
          ROKU_DEV_PASSWORD: 'D',
          ROKU_PKG_NAME: 'E'
        };

        export const ENV = ENV_DEV_OLD;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { ENV } from './config';
        function _main() {
          ht_return(
            [
              ht_testResult(ENV.CLIENT_ID, 'F', 'ENV uses later non-exported const'),
              ht_testResult(ENV.CLIENT_ID !== 'A', true, 'not DEV/PROD value')
            ]
          );
        }
      `)
    ]);
  });
  it('exports ENV that references later-declared non-exported ENV_DEV_OLD', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/config.ts', `
        export const ENV_DEV = {
          CLIENT_ID: 'A',
          API_KEY: 'B',
          NPAW_ACCOUNT_CODE: 'C',
          ROKU_DEV_ID: "D",
          ROKU_DEV_PASSWORD: 'D',
          ROKU_PKG_NAME: 'E'
        };

        export const ENV_PROD = {
          CLIENT_ID: 'A',
          API_KEY: 'B',
          NPAW_ACCOUNT_CODE: 'C',
          ROKU_DEV_ID: "D",
          ROKU_DEV_PASSWORD: 'D',
          ROKU_PKG_NAME: 'E'
        };

        const ENV_DEV_OLD = {
          CLIENT_ID: 'F',
          API_KEY: 'G',
          NPAW_ACCOUNT_CODE: 'C',
          ROKU_DEV_ID: 'D',
          ROKU_DEV_PASSWORD: 'D',
          ROKU_PKG_NAME: 'E'
        };

        export const ENV = ENV_DEV_OLD;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { ENV } from './config';
        function _main() {
          ht_return(
            [
              ht_testResult(ENV.CLIENT_ID, 'F', 'ENV uses later non-exported const'),
              ht_testResult(ENV.CLIENT_ID !== 'A', true, 'not DEV/PROD value')
            ]
          );
        }
      `)
    ]);
  });
});


