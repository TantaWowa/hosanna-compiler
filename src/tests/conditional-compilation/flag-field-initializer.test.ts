import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Replicates the HosanarioLevelScene shape: a class field initializer using a
// build flag in a ternary with a typed CreateObject call. The flag must be
// substituted as a literal and the lowered IIFE must not pass uninitialized
// identifiers (type names, __hsScope, arguments) at constructor level.

describe('build flag in class field initializer ternary', async () => {
  it('substitutes the flag and runs the lowered field initializer', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __TELEMETRY__: boolean;
      `),
      new HsTestFile('source/scene.ts', `
        declare const __TELEMETRY__: boolean;
        interface Timespan { totalMilliseconds(): number; }
        declare function CreateObject<T>(name: string): T;
        export class Telemetry {
          constructor(public timespan: object | undefined) {}
          hasTimespan(): boolean {
            return this.timespan !== undefined;
          }
        }
        export class Scene {
          readonly telemetry = new Telemetry(__TELEMETRY__ ? { kind: 'timespan' } : undefined);
          readonly timer = __TELEMETRY__ ? CreateObject<Timespan>('roTimespan') : undefined;
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Scene } from './scene';
        function _main() {
          const s = new Scene();
          ht_return([
            ht_testResult(s.telemetry.hasTimespan(), true, 'flag-ternary field initializer evaluates with substituted flag'),
            ht_testResult(s.timer !== undefined, true, 'flag-ternary with typed CreateObject evaluates without uninitialized args'),
          ]);
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { TELEMETRY: true } });
  });
});
