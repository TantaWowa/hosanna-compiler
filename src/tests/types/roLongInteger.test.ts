import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('roLongInteger transpilation', async () => {

  const apiFile = new HsTestFile('source/sg-api.ts', `
    export type roLongInteger = number & { __brand: 'roLongInteger' };
  `);

  describe('Constants', async () => {
    it('should append & to roLongInteger const', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const a: roLongInteger = 1234567890123456 * 999 as roLongInteger;
            ht_return([
              ht_testResult(a, 1234567890123456 * 999 as roLongInteger)
            ]);
          }
        `)
      ]);
      //check that the result has the & where expected=
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/a&/);
    });
    it('should append & to roLongInteger as implicit type', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const a = 1234567890123456 * 999 as roLongInteger;
            ht_return([
              ht_testResult(a, 1234567890123456 * 999 as roLongInteger)
            ]);
          }
        `)
      ]);
      //check that the result has the & where expected=
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/a&/);
    });

    it('does not incorrectly append & to non-roLongInteger constants', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const b = 1234567890123456 * 999;
            ht_return([
              ht_testResult(b, 1234567890123456 * 999)
            ]);
          }
        `)
      ]);
      //check that the result does not have & where it shouldn't
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toMatch(/b&/);
    });
  });

  describe('hs_makeLong wrapping for plain-slot assignments', async () => {
    it('should wrap object literal value when property is roLongInteger (Integer RHS)', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          interface IEPGProgramItem {
            id: string;
            endSec: roLongInteger;
          }
          // hs:no-module
          function _main() {
            const prog: IEPGProgramItem = {
              id: 'p0',
              endSec: 15 as roLongInteger
            };
            ht_return([ht_testResult(prog.endSec, 15)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/hs_makeLong\s*\(/);
    });
    it('should wrap member assignment when function returning number assigned to roLongInteger field', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          interface IEPGProgramItem {
            id: string;
            endSec: roLongInteger;
          }
          function getInt(): number { return 15; }
          // hs:no-module
          function _main() {
            const prog: IEPGProgramItem = { id: 'p0', endSec: 0 as roLongInteger };
            prog.endSec = getInt() as roLongInteger;
            ht_return([ht_testResult(prog.endSec, 15)]);
          }
        `)
      ], undefined, true, undefined, false, {
        transpileOptions: { preserveObjectKeyCase: true }
      });
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // preserveObjectKeyCase (opt-in): interface-typed camelCase writes emit bracket
      // notation to keep the stored AA key's exact spelling; hs_makeLong wrapping is unchanged.
      expect(mainSource).toMatch(/prog\["endSec"\]\s*=\s*hs_makeLong\s*\(/);
    });
    it('should wrap assignment of (prog.endSec + 60) to roLongInteger field', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          interface IEPGProgramItem {
            id: string;
            endSec: roLongInteger;
          }
          // hs:no-module
          function _main() {
            const prog: IEPGProgramItem = { id: 'p0', endSec: 100 as roLongInteger };
            prog.endSec = (prog.endSec + 60) as roLongInteger;
            ht_return([ht_testResult(prog.endSec, 160)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/hs_makeLong\s*\(/);
      expect(mainSource).toMatch(/prog\.endSec\s*\+\s*60/);
    });
    it('should wrap class field init with hs_makeLong', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/MyClass.ts', `
          import { roLongInteger } from './sg-api';
          export class MyClass {
            longField: roLongInteger = 15 as roLongInteger;
          }
        `),
        new HsTestFile('source/main.ts', `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const x = new MyClass();
            ht_return([ht_testResult(x.longField, 15)]);
          }
        `)
      ]);
      const classSource = result.files.find(f => f.path.endsWith('MyClass.brs')).contents;
      expect(classSource).toMatch(/m\.longField\s*=\s*hs_makeLong\s*\(/);
    });
  });

  describe('Dotted get (member expression property)', async () => {
    it('should never add & to dotted get - prog.endSec + 60 must not become prog.endSec&', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          interface IEPGProgramItem {
            id: string;
            endSec: roLongInteger;
          }
          // hs:no-module
          function _main() {
            const prog: IEPGProgramItem = {
              id: 'p0',
              endSec: 100 as roLongInteger
            };
            const cursor = prog.endSec + 60;
            ht_return([ht_testResult(cursor, 160)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // Must NOT add & to dotted get - prog.endSec is property access, key is "endSec"
      expect(mainSource).not.toMatch(/prog\.endSec&/);
      // Should correctly emit prog.endSec + 60
      expect(mainSource).toMatch(/prog\.endSec\s*\+\s*60/);
    });
  });

  describe('Object fields', async () => {
    it('should append & in object literal field value, use plain key for AA lookup', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const obj = { x: 9876543219876543 as roLongInteger };
            ht_return([ht_testResult(obj.x, 9876543219876543)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // AA key must be "x" (string), value wrapped with hs_makeLong for roLongInteger
      expect(mainSource).toMatch(/"x":\s*hs_makeLong\s*\(/);
      // Property access must use obj.x (not obj.x&) — AA keys are strings
      expect(mainSource).toMatch(/obj\.x\b/);
      expect(mainSource).not.toMatch(/obj\.x&/);
    });
  });

  describe('Arrays of roLongInteger', async () => {
    it('should handle arrays with roLongInteger elements', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const arr: roLongInteger[] = [
              1111111111111111 as roLongInteger,
              2222222222222222 as roLongInteger
            ];
            ht_return([
              ht_testResult(arr[0], 1111111111111111),
              ht_testResult(arr[1], 2222222222222222)
            ]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/1&/);
      expect(mainSource).toMatch(/2&/);
    });
    it('should handle arrays with values cast as roLongInteger', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const arr: roLongInteger[] = [
              50 as roLongInteger
            ];
            ht_return([
              ht_testResult(arr[0], 50)
            ]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/50&/);
    });
  });

  describe('Function parameters', async () => {
    it('should pass roLongInteger as param and use &', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function double(x: roLongInteger): roLongInteger {
            return x * 2 as roLongInteger;
          }

          function _main() {
            const result = double(6000000000000000 as roLongInteger);
            ht_return([ht_testResult(result, 12000000000000000)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/x&/);
      expect(mainSource).toMatch(/result&/);
    });

    it('should append & to roLongInteger param with default value in invalid check', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function getProgramTimeInSeconds(
            programTime: string | undefined,
            defaultValue: roLongInteger = 0 as roLongInteger
          ): roLongInteger {
            return defaultValue;
          }

          function _main() {
            const result = getProgramTimeInSeconds(undefined);
            ht_return([ht_testResult(result, 0)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // The invalid check should use defaultValue& (with &) not defaultValue
      expect(mainSource).toMatch(/if defaultValue& = invalid then defaultValue& = /);
      // The parameter signature should also have &
      expect(mainSource).toMatch(/defaultValue& = 0&\)/);
    });
  });

  describe('Class fields', async () => {
    it('should append & for class field typed as roLongInteger', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/MyClass.ts', `
          import { roLongInteger } from './sg-api';
          export class MyClass {
            longField: roLongInteger = 1010101010101010 as roLongInteger;
          }
        `),
        new HsTestFile('source/main.ts', `
          import { MyClass } from './MyClass';
          // hs:no-module
          function _main() {
            const x = new MyClass();
            ht_return([ht_testResult(x.longField, 1010101010101010)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('MyClass.brs')).contents;
      // Class stores with plain key m.longField = value&; dotted get uses x.longField (no &)
      expect(mainSource).toMatch(/m\.longField\s*=/);
      expect(mainSource).toMatch(/\d+&/);
    });
  });

  describe('Interface fields', async () => {
    it('should emit & when accessing interface field typed as roLongInteger', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/ILong.ts', `
          import { roLongInteger } from './sg-api';
          export interface ILong {
            longy: roLongInteger;
          }
        `),
        new HsTestFile('source/Impl.ts', `
          import { ILong } from './ILong';
          import { roLongInteger } from './sg-api';
          export class Impl implements ILong {
            longy = 3333333333333333 as roLongInteger;
          }
        `),
        new HsTestFile('source/main.ts', `
          import { ILong } from './ILong';
          import { Impl } from './Impl';
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const val: ILong = new Impl();
            ht_return([ht_testResult(val.longy, 3333333333333333)]);
          }
        `)
      ]);
      const implSource = result.files.find(f => f.path.endsWith('Impl.brs')).contents;
      // Class stores with plain key m.longy = value&; dotted get uses val.longy (no &)
      expect(implSource).toMatch(/m\.longy\s*=/);
      expect(implSource).toMatch(/\d+&/);
    });
  });

  describe('Record<string, roLongInteger>', async () => {
    it('should emit & in Record values typed as roLongInteger', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const record: Record<string, roLongInteger> = {
              "a": 1 as roLongInteger,
              "b": 4444444444444444 as roLongInteger
            };
            ht_return([
              ht_testResult(record["a"], 1),
              ht_testResult(record["b"], 4444444444444444)
            ]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/4&/);
    });
  });

  describe('Does not affect regular integers', async () => {
    it('should not append & to regular integers', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const regularInt = 1234567890;
            ht_return([ht_testResult(regularInt, 1234567890)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toMatch(/regularInt&/);
    });
  });

  describe('String conversion', async () => {
    it('should preserve full decimal text for roLongInteger stringification', async () => {
      await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const runId = 1775193886818 as roLongInteger;
            const asString = runId.toString();
            const concatenated = '' + runId;
            ht_return([
              ht_testResult(asString, '1775193886818'),
              ht_testResult(concatenated, '1775193886818')
            ]);
          }
        `)
      ]);
    });
  });

  describe('Closure capture of roLongInteger', async () => {
    it('should use runId& in closure scope when capturing roLongInteger from enclosing function', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const runId = 1234567 as roLongInteger;
            const fn = () => {
              return runId;
            };
            ht_return([ht_testResult(fn(), 1234567)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // Closure scope must use runId& (not runId) to capture the Long variable correctly
      expect(mainSource).toMatch(/runId:\s*runId&/);
    });

    it('should use runId& in closure scope when runId is inferred from function return type (e.g. HsDate.now())', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/date-util.ts', `
          import { roLongInteger } from './sg-api';
          export function now(): roLongInteger {
            return 1234567 as roLongInteger;
          }
        `),
        new HsTestFile('source/main.ts', `
          import { now } from './date-util';
          // hs:no-module
          function _main() {
            const runId = now();
            const fn = () => runId;
            ht_return([ht_testResult(fn(), 1234567)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // Scope must use runId& to capture the Long variable (runId and runId& are different in BRS)
      expect(mainSource).toMatch(/runId:\s*runId&/);
    });

    it('should use setRootViewTime& in closure scope when captured from class method try block (HsDate.now())', async () => {
      // Reproduces: class method with try block, const setRootViewTime = HsDate.now(), closure captures it.
      // Babel node for setRootViewTime may be missing flags to identify as roLongInteger when building closure scope.
      const result = await transpileAndRunBrs(
        [
        apiFile,
        new HsTestFile('source/hsdate.ts', `
          import { roLongInteger } from './sg-api';
          export class HsDate {
            static now(): roLongInteger {
              return 1234567 as roLongInteger;
            }
          }
        `),
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          import { HsDate } from './hsdate';
          // hs:no-module
          class App {
            startAppWithProfileSelector() {
              try {
                const setRootViewTime = HsDate.now();
                const fn = () => setRootViewTime;
                return fn();
              } catch (e) {
                return 0 as roLongInteger;
              }
            }
          }
          function _main() {
            const app = new App();
            const result = app.startAppWithProfileSelector();
            ht_return([ht_testResult(result, 1234567)]);
          }
        `)
        ],
        undefined,
        false // skip runtime verify - we only assert on transpiled source
      );
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/setRootViewTime:\s*setRootViewTime&/);
    });

    it('should NOT append & in closure scope for plain variable initialized from large numeric literal', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const baseNow = 1794132000000;
            const offset = { ms: 500 };
            const now = () => baseNow + offset.ms;
            ht_return([ht_testResult(now(), 1794132000500)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/baseNow = 1794132000000&/);
      expect(mainSource).toMatch(/baseNow:\s*baseNow,/);
      expect(mainSource).not.toMatch(/baseNow:\s*baseNow&/);
    });
  });

  describe('Optional member access to roLongInteger property', async () => {
    it('should NOT append & to property name in optional chaining member expression', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          interface IGuide {
            now: roLongInteger;
          }
          // hs:no-module
          function readNow(guide?: IGuide) {
            return guide?.now;
          }
          function _main() {
            const guide: IGuide = { now: 1794132000000 as roLongInteger };
            ht_return([ht_testResult(readNow(guide), 1794132000000)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toMatch(/now&/);
    });
  });

  describe('Object literal keys with roLongInteger values', async () => {
    it('should use "runId" not "runId&" as object literal property key', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const runId = 1234567 as roLongInteger;
            const obj = { runId };
            ht_return([ht_testResult(obj.runId, 1234567)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // Key must be "runId" not "runId&" - AA keys are strings. Value wrapped with hs_makeLong for roLongInteger.
      expect(mainSource).toMatch(/"runId":\s*(?:runId&|hs_makeLong\s*\(\s*runId&)/);
      expect(mainSource).not.toMatch(/"runId&":/);
    });

    it('shorthand { runId } must emit key "runId" not "runId&"', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const runId = 1234567 as roLongInteger;
            const obj = { runId };
            ht_return([ht_testResult(true, true)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toMatch(/"runId&":/);
    });
  });

  describe('casting', async () => {
    it('should optimize cast-wrapped ternary assignment and preserve roLongInteger target', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          interface IEventTime {
            unix?: number;
          }
          interface ILiveEventData {
            startDate?: IEventTime;
            endDate?: IEventTime;
          }
          // hs:no-module
          class Schedule {
            epgStartTimeInSeconds = 200 as roLongInteger;
            secondsToPixels = 1;

            create(program: ILiveEventData): number {
              const programStartSec = (program.startDate?.unix || 0) as roLongInteger;
              const startSec = (programStartSec < this.epgStartTimeInSeconds ? this.epgStartTimeInSeconds : programStartSec) as roLongInteger;
              const endSec = (program.endDate?.unix || 0) as roLongInteger;
              return (endSec - startSec) * this.secondsToPixels;
            }
          }

          function _main() {
            const schedule = new Schedule();
            const width = schedule.create({
              startDate: { unix: 260 },
              endDate: { unix: 320 }
            });
            ht_return([ht_testResult(width, 60)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).not.toMatch(/function\(__hsCondition/);
      expect(mainSource).toMatch(/if (?:hs_truthy\(programStartSec& < m\.epgStartTimeInSeconds\)|programStartSec& < m\.epgStartTimeInSeconds) then/);
      expect(mainSource).toMatch(/startSec& = m\.epgStartTimeInSeconds/);
      expect(mainSource).toMatch(/else\s+startSec& = programStartSec&\s+end if/);
    });

    it('should auto-cast number to roLongInteger when larger than MAX_ROKU_SAFE_INT (2147483647)', async () => {
      const result = await transpileAndRunBrs([
        apiFile,
        new HsTestFile('source/main.ts', `
          import { roLongInteger } from './sg-api';
          // hs:no-module
          function _main() {
            const largeNum = 3000000000; // larger than MAX_ROKU_SAFE_INT
            const casted: roLongInteger = largeNum as roLongInteger;
            ht_return([ht_testResult(casted, 3000000000)]);
          }
        `)
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/casted&/);
    });
  });
});
