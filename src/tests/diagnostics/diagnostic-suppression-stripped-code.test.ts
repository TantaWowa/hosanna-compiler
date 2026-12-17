import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { getBridgeFiles, transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Diagnostic suppression for stripped/excluded code', () => {
  describe('Console logs stripped by log level', () => {
    it('should NOT emit vague field diagnostic for console.debug when logLevel strips debug', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('src/globals.d.ts', `
          interface Console {
            transpileError(description: string, sourceCode: string, transpiledCode?: string, workaround?: string): void;
          }
          declare var console: Console;
        `),
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            console.debug(instance.myStateField); // Stripped when logLevel=warn - should NOT warn
            ht_return([ht_testResult(1, 1)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {
        transpileOptions: { logLevel: 'warn' },
        buildFlags: {}
      });
      const diagnostics = builder.program.getDiagnostics();
      const vagueDiag = diagnostics.find(d => d.message?.includes('VagueStateFieldUsage'));
      expect(vagueDiag).toBeUndefined();
    });

    it('should STILL emit vague field diagnostic when console.log is NOT stripped', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('src/globals.d.ts', `
          interface Console {
            transpileError(description: string, sourceCode: string, transpiledCode?: string, workaround?: string): void;
          }
          declare var console: Console;
        `),
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            console.log(instance.myStateField); // NOT stripped at logLevel=warn - should warn
            ht_return([ht_testResult(1, 1)]);
          }
        `)
      ], /VagueStateFieldUsage.*/, false, {
        transpileOptions: { logLevel: 'warn' }
      });
    });
  });

  describe('Conditional compilation false-branches', () => {
    it('should NOT emit vague field diagnostic for code inside if(__DEV__) when DEV=false', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('src/globals.d.ts', `
          declare const __DEV__: boolean;
          declare const __PROD__: boolean;
          declare const __ROKU__: boolean;
          interface Console {
            transpileError(description: string, sourceCode: string, transpiledCode?: string, workaround?: string): void;
          }
          declare var console: Console;
        `),
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            if (__DEV__) {
              const value = instance.myStateField; // Inside stripped block - should NOT warn
            }
            ht_return([ht_testResult(1, 1)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, { buildFlags: { DEV: false } });
      const diagnostics = builder.program.getDiagnostics();
      const vagueDiag = diagnostics.find(d => d.message?.includes('VagueStateFieldUsage'));
      expect(vagueDiag).toBeUndefined();
    });

    it('should STILL emit vague field diagnostic for code inside if(__DEV__) when DEV=true', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('src/globals.d.ts', `
          declare const __DEV__: boolean;
          declare const __PROD__: boolean;
          declare const __ROKU__: boolean;
          interface Console {
            transpileError(description: string, sourceCode: string, transpiledCode?: string, workaround?: string): void;
          }
          declare var console: Console;
        `),
        new HsTestFile('source/IStateInterface.ts', `
          export interface IStateInterface {
            myStateField: string;
          }
        `),
        new HsTestFile('source/StateClass.ts', `
          import { IStateInterface } from './IStateInterface';
          export function state(target: any, propertyKey: string): void {}

          export class StateClass implements IStateInterface {
            @state myStateField: string = "test";
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { IStateInterface } from './IStateInterface';
          import { StateClass } from './StateClass';

          function _main() {
            const instance: IStateInterface = new StateClass();
            if (__DEV__) {
              const value = instance.myStateField; // Inside kept block - should warn
            }
            ht_return([ht_testResult(1, 1)]);
          }
        `)
      ], /VagueStateFieldUsage.*/, false, { buildFlags: { DEV: true } });
    });
  });
});
