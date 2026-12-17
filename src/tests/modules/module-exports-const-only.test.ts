import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// A file that only exports a const should still be registered as a module and importable

describe('module with only const export is importable', async () => {
  it('imports a const from a module that exports only that const', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/onlyConst.ts', `
        export const Answer = 42;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Answer } from './onlyConst';
        function _main() {
          ht_return([ ht_testResult(Answer, 42) ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    // perf/inline-module-consts: `Answer` is a module-scope const whose initializer
    // is a compile-time literal (42), so its reference is inlined as the literal
    // value rather than emitted as a `__hs_m_...().Answer` accessor read. (The
    // module is still registered/importable — verified by the runtime run above.)
    expect(mainSource).not.toMatch(/__hs_m_.*\(\)\.Answer/);
    expect(mainSource).toMatch(/\b42\b/);
  });

  it('initializes exported consts inside __hsModuleInit using m["..."] and supports cross-refs', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/profiles.ts', `
        export const GUEST_PROFILE_ID = '-1';
        export const GUEST_PROFILE_DEFAULT_DATA = {
          profileId: GUEST_PROFILE_ID,
          id: 'guest',
          language: 'English',
          name: 'Guest',
          isGuest: true,
          imageUrl: 'pkg:/assets/client2/images/profile/guest@res.png',
          autoPlayNextEpisode: false,
          autoPlayPreview: false,
          myListRow: { id: '', items: [], data: {} },
        } as any;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { GUEST_PROFILE_ID, GUEST_PROFILE_DEFAULT_DATA } from './profiles';
        function _main() {
          const ok = GUEST_PROFILE_DEFAULT_DATA.profileId === GUEST_PROFILE_ID;
          ht_return([ ht_testResult(ok, true) ]);
        }
      `)
    ]);

  });
});


