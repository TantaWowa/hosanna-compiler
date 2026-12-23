import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('General member expression tests', async () => {
  describe('problematic member expressions', async () => {

    it('allows assingment to member expression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IProfile {
            id: string;
            isGuest? : boolean;
          }
            function _main() {
              const profile: IProfile = {
                id: 'a',
              };

              profile.isGuest = true;
              ht_return([
                ht_testResult(profile.id, 'a'),
                ht_testResult(profile.isGuest, true),
              ]);
            }
          `),
      ]);
    });

    it('allows assignment to member expression on a class instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Profile } from './Profile';
            function _main() {
              const profile = new Profile('a');

              profile.isGuest = true;
              ht_return([
                ht_testResult(profile.id, 'a'),
                ht_testResult(profile.isGuest, true),
              ]);
            }
          `),
        new HsTestFile('source/Profile.ts',
          `
           export class Profile {
            id: string;
            isGuest: boolean;
            constructor(id: string) {
              this.id = id;
            }
          }
        `),
      ]);
    });

    it('allows assignment to member expression on this, on a class instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Profile, IProfile } from './Profile';
            function _main() {
              const profile: IProfile = new Profile('a');
              const profile2: IProfile = new Profile('b')
              profile2.isGuest = true;
              profile.setOtherProfile(profile2);
              ht_return([
                ht_testResult(profile.id, 'a', 'profile.id'),
                ht_testResult(profile2.id, 'b', 'profile2.id'),
                ht_testResult(profile.isGuest, true, 'profile.isGuest'),
              ]);
            }
          `),
        new HsTestFile('source/Profile.ts',
          `
          export interface IProfile {
            id: string;
            isGuest?: boolean;
            setOtherProfile(otherProfile: IProfile);
          }
           export class Profile implements IProfile {
            id: string;
            isGuest: boolean;
            otherProfile: IProfile | null = null;
            constructor(id: string) {
              this.id = id;
              this.isGuest = false;
            }

            setOtherProfile(otherProfile: IProfile) {
              this.otherProfile = otherProfile;
              this.isGuest = this.otherProfile.isGuest;
            }

            setOtherProfileGuestSetting(otherProfile: IProfile) {
              this.otherProfile = otherProfile;
              if (this.otherProfile.isGuest) {
                this.otherProfile.isGuest = false;
              }
            }
          }
        `),
      ]);
    });
    it('allows assignment to member expression on this, on a class instance with optional function call', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Profile, IProfile } from './Profile';
            function _main() {
              const profile: IProfile = new Profile('a');
              const profile2: IProfile = new Profile('b')
              profile2.isGuest = true;
              profile.setOtherProfile(profile2);
              ht_return([
                ht_testResult(profile.isValid, true, 'profile.isValid'),
              ]);
            }
          `),
        new HsTestFile('source/Profile.ts',
          `
          export interface IProfile {
            id: string;
            isGuest?: boolean;
            isValid: boolean;
            getTrue(): boolean;
            setOtherProfile(otherProfile: IProfile);
          }
           export class Profile implements IProfile {
            id: string;
            isGuest: boolean;
            otherProfile: IProfile | null = null;
            isValid = false;

            constructor(id: string) {
              this.id = id;
              this.isGuest = false;
            }

            setOtherProfile(otherProfile: IProfile) {
              this.otherProfile = otherProfile;
              const isValid: boolean = !this.otherProfile?.getTrue?.() && true;
              this.isValid = isValid;
            }

            getTrue(): boolean {
              return null;
            }

            setOtherProfileGuestSetting(otherProfile: IProfile) {
              this.otherProfile = otherProfile;
            }
          }
        `),
      ]);
    });

    it('Safely transpiles illegal chains (i.e. that mix optional expressions, or do funCall().thing.funcCall(), which is illegal in BRS', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              // hs:disable-next-line HS-1163
              getBeaconModule().firedBeacons.add('testBeacon');
              // hs:disable-next-line HS-1163
              getBeaconModule()?.firedBeacons?.add?.('testBeacon');

              ht_return([
                ht_testResult(true, true, 'compiled'),
              ]);
            }

            function getBeaconModule() : any{
              hs_native_roku(\`return {
                  firedBeacons: {
                      add: function(bt)
                          print "Beacon added in real module: " + bt
                      end function
                  }
              }\`);
            }
          `),
      ]);
    });

    it('Safely transpiles illegal chains that stem from chained call on an object that was IMPORTED from another file', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { getBeaconModule, someBeaconModule } from './BeaconModule';

            function _main() {
              // getBeaconModule().firedBeacons.add('testBeacon');
              // getBeaconModule()?.firedBeacons?.add?.('testBeacon');
              someBeaconModule.firedBeacons.add('testBeacon');
              // someBeaconModule?.firedBeacons?.add?.('testBeacon');

              ht_return([
                ht_testResult(true, true, 'compiled'),
              ]);
            }
          `),
        new HsTestFile('source/BeaconModule.ts',
          `
            export function getBeaconModule() : any{
              hs_native_roku(\`return {
                  firedBeacons: {
                      add: function(bt)
                          print "Beacon added in real module: " + bt
                      end function
                  }
              }\`);
            }

            export const someBeaconModule: { firedBeacons: { add(name: string): void } } = getBeaconModule();
          `),
      ]);
    });
    // WRITE TEST FOR true || this.someFunc()
  });
});