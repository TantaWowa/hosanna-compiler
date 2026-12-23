import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function runTypeScriptLaunch(probeSource: string, dateClassSource: string): unknown {
  const jsDate = ts.transpileModule(
    dateClassSource.replace(/\bexport\s+/g, ''),
    { compilerOptions: { target: ts.ScriptTarget.ES2020 } },
  ).outputText;
  const jsProbe = ts.transpileModule(
    probeSource.replace(/\bexport\s+/g, ''),
    { compilerOptions: { target: ts.ScriptTarget.ES2020 } },
  ).outputText;
  return runInNewContext(`${jsDate}\nconst Date = HsDate;\n${jsProbe}\nlaunch();`, {});
}

describe('hyphenated module constructor lookup before first import', () => {
  it('resolves cold new Date() in hs-date.ts without direct HsDate import (TS vs BRS)', async () => {
    const hsDateSource = `export class HsDate { getTime() { return 9; } }`;
    const probeSource = `export function launch() { return new Date().getTime(); }`;

    const tsResult = runTypeScriptLaunch(probeSource, hsDateSource);
    expect(tsResult).toBe(9);

    const suite = await transpileAndRunBrs([
      new HsTestFile('source/hs-date.ts', hsDateSource),
      new HsTestFile('source/probe.ts', probeSource),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { launch } from './probe';

        function _main() {
          ht_return({ result: launch() });
        }
      `),
    ], { result: 9 }, true, undefined, true);

    expect(suite.result.returnValue).toEqual({ result: tsResult });
  });

  it('resolves cold Date static methods in hs-date.ts without direct HsDate import (TS vs BRS)', async () => {
    const hsDateSource = `
      export class HsDate {
        static now(): number { return 101; }
        static parse(input: string): number { return input.length * 10; }
        static UTC(year: number, month: number): number { return year + month; }
        getTime(): number { return 9; }
      }
    `;
    const probeSource = `
      export function launch() {
        return {
          now: Date.now(),
          parsed: Date.parse('2024-01-15'),
          utc: Date.UTC(2024, 5),
          inst: new Date().getTime(),
        };
      }
    `;

    const tsResult = runTypeScriptLaunch(probeSource, hsDateSource);
    expect(tsResult).toEqual({ now: 101, parsed: 100, utc: 2029, inst: 9 });

    const suite = await transpileAndRunBrs([
      new HsTestFile('source/hs-date.ts', hsDateSource),
      new HsTestFile('source/probe.ts', probeSource),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { launch } from './probe';

        function _main() {
          ht_return(launch());
        }
      `),
    ], tsResult as Record<string, any>, true, undefined, true);

    expect(suite.result.returnValue).toEqual(tsResult);
  });

  it('resolves cold roDateTime-backed HsDate in hs-date.ts matching real JS Date', async () => {
    const iso = '2024-01-15T12:30:00Z';
    const jsExpected = {
      ms: new Date(iso).getTime(),
      year: new Date(iso).getUTCFullYear(),
      parsed: Date.parse(iso),
    };

    const suite = await transpileAndRunBrs([
      new HsTestFile('source/hs-date.ts', `
        type roLongInteger = number & { __brand: 'roLongInteger' };
        interface IRoDateTime {
          FromISO8601String(iso: string): void;
          AsSeconds(): number;
          GetYear(): number;
        }
        declare function CreateObject(name: 'roDateTime'): IRoDateTime;

        export class HsDate {
          private dt: IRoDateTime;
          constructor(input?: string) {
            this.dt = CreateObject('roDateTime');
            if (typeof input === 'string') {
              this.dt.FromISO8601String(input);
            }
          }
          getTime(): roLongInteger {
            const seconds = this.dt.AsSeconds() as roLongInteger;
            return (seconds * 1000) as roLongInteger;
          }
          getUTCFullYear(): number {
            return this.dt.GetYear();
          }
          static parse(input: string): roLongInteger {
            return new HsDate(input).getTime();
          }
        }
      `),
      new HsTestFile('source/probe.ts', `
        export function launch() {
          const d = new Date('${iso}');
          return {
            ms: d.getTime(),
            year: d.getUTCFullYear(),
            parsed: Date.parse('${iso}'),
          };
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { launch } from './probe';

        function _main() {
          ht_return(launch());
        }
      `),
    ], jsExpected, true, undefined, true);

    expect(suite.result.returnValue).toEqual(jsExpected);
  });

  it.each([
    ['hyphenated before underscore', false],
    ['underscore before hyphenated', true],
  ])('preserves aliases and avoids collisions between hs-date.ts and hs_date.ts (%s)', async (_label, underscoreFirst) => {
    const hyphenFile = new HsTestFile('source/hs-date.ts', `
      export const moduleTag = 'hyphen';
      export class HsDate {
        getTime(): number { return 9; }
      }
    `);
    const underscoreFile = new HsTestFile('source/hs_date.ts', `
      export const moduleTag = 'underscore';
      export class UnderscoreDate {
        getTime(): number { return 42; }
      }
    `);
    const moduleFiles = underscoreFirst
      ? [underscoreFile, hyphenFile]
      : [hyphenFile, underscoreFile];

    const expected = {
      coldDate: 9,
      coldUnderscore: 42,
      hyphenAlias: 'hyphen',
      underscoreAlias: 'underscore',
    };

    const suite = await transpileAndRunBrs([
      ...moduleFiles,
      new HsTestFile('source/probe.ts', `
        declare function hs_getModuleByName(name: string): { moduleTag: string } | undefined;

        export function launch() {
          const coldDate = new Date().getTime();
          const UnderscoreCtor: () => { getTime(): number } = hs_getClassByName('UnderscoreDate');
          const coldUnderscore = UnderscoreCtor().getTime();
          const hyphenMod = hs_getModuleByName('hs-date');
          const underscoreMod = hs_getModuleByName('hs_date');

          return {
            coldDate,
            coldUnderscore,
            hyphenAlias: hyphenMod ? hyphenMod.moduleTag : 'missing',
            underscoreAlias: underscoreMod ? underscoreMod.moduleTag : 'missing',
          };
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { launch } from './probe';

        function _main() {
          ht_return(launch());
        }
      `),
    ], expected, true, undefined, true);

    expect(suite.result.returnValue).toEqual(expected);
  });

  it('does not let a basename alias overwrite another module exact generated name', async () => {
    // First registered module hs-date.ts gets generated moduleName "hs_date_1".
    // A second file named hs_date_1.ts has basename "hs_date_1" and moduleName "hs_date_1_2".
    // The alias for hs_date_1.ts must not overwrite hs-date.ts's exact "hs_date_1" key.
    const expected = {
      coldDate: 9,
      coldSecond: 77,
      hyphenAlias: 'hyphen',
    };

    const suite = await transpileAndRunBrs([
      new HsTestFile('source/hs-date.ts', `
        export const tag = 'hyphen';
        export class HsDate {
          getTime(): number { return 9; }
        }
      `),
      new HsTestFile('source/hs_date_1.ts', `
        export const tag = 'suffixed';
        export class SuffixedDate {
          getTime(): number { return 77; }
        }
      `),
      new HsTestFile('source/probe.ts', `
        declare function hs_getModuleByName(name: string): any;

        export function launch() {
          const coldDate = new Date().getTime();
          const SecondCtor = hs_getClassByName('SuffixedDate');
          // hs:disable-next-line HS-1163
          const coldSecond = SecondCtor().getTime();
          const hyphenMod = hs_getModuleByName('hs-date');
          return {
            coldDate,
            coldSecond,
            // hs:disable-next-line HS-1163
            hyphenAlias: hyphenMod ? hyphenMod.tag : 'missing',
          };
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { launch } from './probe';

        function _main() {
          ht_return(launch());
        }
      `),
    ], expected, true, undefined, true);

    expect(suite.result.returnValue).toEqual(expected);
  });

  it('registers exact prefixed module keys alongside aliases in code library mode', async () => {
    const generationOptions: HsConfig = {
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'individual',
        maxLines: 20000,
        maxKb: 400,
        bundlePath: '',
        bundleFileTemplate: 'source_${index}.brs',
        xmlScriptTemplates: [],
      },
      libraryMode: 'code',
      libraryName: 'MyLib',
    };

    const builder = new ProgramBuilder();
    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/hs-date.ts', `export class HsDate { getTime() { return 9; } }`),
      new HsTestFile('source/hs_date.ts', `export class UnderscoreDate { getTime() { return 42; } }`),
    ], generationOptions);

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const init = readFileSync(path.join(builder.options.outDir, 'MyLib_lib_init.brs'), 'utf8');
    expect(init).toMatch(/"MyLib_hs_date_1": __hs_m_MyLib_hs_date_1/);
    expect(init).toMatch(/"MyLib_hs_date_2": __hs_m_MyLib_hs_date_2/);
    expect(init).toMatch(/"MyLib_hs_date": __hs_m_MyLib_hs_date_\d+/);
  });
});
