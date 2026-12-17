import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Tests enforcing computed (bracket) member expressions for Record<string, *> and JsonData

describe('Record<string,*> & JsonData member expression handling', async () => {
  it('forces bracket access for Record<string, number> on read and write', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const rec: Record<string, number> = {} as any;
          rec.foo = 1;
          rec["bar"] = 2;
          rec.BazValue = 3;
          ht_return([
            ht_testResult(rec.foo, 1, 'rec.foo read'),
            ht_testResult(rec["bar"], 2, 'rec["bar"] read'),
            ht_testResult(rec.BazValue, 3, 'rec.BazValue read')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    // Ensure all property writes/reads used bracket notation
    expect(mainSource).toMatch(/rec\["foo"\] = 1/);
    expect(mainSource).toMatch(/rec\["bar"\] = 2/);
    expect(mainSource).toMatch(/rec\["BazValue"\] = 3/);
    expect(mainSource).not.toMatch(/rec\.foo =/);
    expect(mainSource).not.toMatch(/rec\.BazValue =/);
  });

  it('forces bracket access for JsonData alias', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/types.ts', `
        // hs:no-module
        export type JsonData = Record<string, any>;
      `),
      new HsTestFile('source/main.ts', `
        import { JsonData } from './types';
        // hs:no-module
        function _main() {
          const data: JsonData = {} as any;
          data.FieldName = 'x';
          data.otherField = 'y';
          ht_return([
            ht_testResult(data.FieldName, 'x'),
            ht_testResult(data.otherField, 'y')
          ]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    expect(mainSource).toMatch(/data\["FieldName"\] = "x"/);
    expect(mainSource).toMatch(/data\["otherField"\] = "y"/);
    expect(mainSource).not.toMatch(/data\.FieldName/);
  });

  it('should not add & suffix to property name when converting roLongInteger property to bracket notation', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/sg-api.ts', `
        export type roLongInteger = number & { __brand: 'roLongInteger' };
      `),
      new HsTestFile('source/main.ts', `
        import { roLongInteger } from './sg-api';
        // hs:no-module
        interface ISettings {
          epgStartTimeInSeconds?: roLongInteger;
        }
        type JsonData = Record<string, any>;
        function _main() {
          const settings: ISettings & JsonData = {} as any;
          settings.epgStartTimeInSeconds = 1234567890 as roLongInteger;
          const value = settings.epgStartTimeInSeconds;
          ht_return([ht_testResult(value, 1234567890)]);
        }
      `)
    ]);
    const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
    // Should use bracket notation with correct property name (no & suffix in key)
    expect(mainSource).toMatch(/settings\["epgStartTimeInSeconds"\]/);
    // Should NOT have & suffix in the bracket key
    expect(mainSource).not.toMatch(/settings\["epgStartTimeInSeconds&"\]/);
    // The value itself should still have & suffix (variable name, not key)
    expect(mainSource).toMatch(/value&/);
  });
});
