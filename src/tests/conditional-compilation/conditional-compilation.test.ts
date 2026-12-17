import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

// Tests for conditional compilation using buildFlags and __FLAG__ identifiers

describe('conditional compilation', async () => {
  it('removes simple debug if when flag is false', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (__DEV__) {
            a = 1
          }
          ht_return([ht_testResult(a, 0, 'a should remain 0 when DEV is false')])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: false } });
    return result;
  });

  it('keeps simple debug if when flag is true', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (__DEV__) {
            a = 1
          }
          ht_return([ht_testResult(a, 1, 'a should be set to 1 when DEV is true')])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: true } });
    return result;
  });

  it('supports AND of two flags', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (__DEV__ && __ROKU__) { a = 2 }
          ht_return([ht_testResult(a, 2)])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: true, ROKU: true } });

    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (__DEV__ && __ROKU__) { a = 2 }
          ht_return([ht_testResult(a, 0)])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: true, ROKU: false } });
  });

  it('supports OR of two flags', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (__DEV__ || __ROKU__) { a = 3 }
          ht_return([ht_testResult(a, 3)])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: false, ROKU: true } });
  });

  it('supports NOT of a flag', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (!__DEV__) { a = 4 }
          ht_return([ht_testResult(a, 4)])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: false } });
  });

  it('supports NOT of a flag with multiple statements', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0;
          b = 2;
          if (!__DEV__) {
          a = 4;
          b = 5;
          }
          ht_return([
            ht_testResult(b, 5),
            ht_testResult(a, 4)
          ])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: false } });
  });

  it('removes if body when flag is false (without negation)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0;
          b = 2;
          if (__DEV__) {
            a = 4;
            b = 5;
          }
          ht_return([
            ht_testResult(b, 2),
            ht_testResult(a, 0)
          ])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: false } });
  });

  it('mixing flags with runtime values emits HS-1011 error', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        let x = true
        function _main(){
          a = 0
          if (__DEV__ && x) { a = 5 }
          ht_return([ht_testResult(a, 5)])
        }
      `)
    ], /MixedConditionalCompilation:.*Conditional contains debug flags mixed with runtime expressions/, false, { buildFlags: { DEV: true } });
  });

  it('negated and complex expressions reduce to empty when false', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
        declare const __PROD__: boolean;
        declare const __ROKU__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (!(__DEV__ || __ROKU__)) { a = 6 }
          ht_return([ht_testResult(a, 0)])
        }
      `)
    ], undefined, true, undefined, false, { buildFlags: { DEV: false }, sourceGenerationOptions: { platform: 'roku', sourceMode: 'individual', maxLines: 60000, maxKb: 800, bundlePath: 'components', bundleFileTemplate: 'source-${index}.brs' } });
  });

  it('errors when else/elseif used with flag-only condition', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('src/globals.d.ts', `
        declare const __DEV__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          a = 0
          if (__DEV__) { a = 1 } else { a = 2 }
          ht_return([])
        }
      `)
    ], /ConditionalCompilationElseNotSupported/, false, { buildFlags: { DEV: true } });
  });

  it('prunes Roku render loop mode branches for both boolean flag values', async () => {
    async function transpileForFlag(isEventMode: boolean) {
      const mainLoopFile = new HsTestFile('source/main-loop.ts', `
        // hs:no-module
        function hs_run_main_loop(launchArgs: object): void {
          if (__ROKU_RENDER_LOOP_EVENT__) {
            hs_run_main_loop_event(launchArgs);
            return;
          }
          if (!__ROKU_RENDER_LOOP_EVENT__) {
            hs_run_main_loop_timer(launchArgs);
            return;
          }
        }
      `);
      const builder = new ProgramBuilder();
      await builder.runTestFiles([
        new HsTestFile('src/globals.d.ts', `
          declare const __ROKU_RENDER_LOOP_EVENT__: boolean;
          declare function hs_run_main_loop_event(launchArgs: object): void;
          declare function hs_run_main_loop_timer(launchArgs: object): void;
        `),
        mainLoopFile,
      ], undefined, {
        buildFlags: { ROKU_RENDER_LOOP_EVENT: isEventMode },
        sourceGenerationOptions: {
          platform: 'roku',
          sourceMode: 'individual',
          maxLines: 60000,
          maxKb: 800,
          bundlePath: 'components',
          bundleFileTemplate: 'source-${index}.brs',
          xmlScriptTemplates: [],
        }
      });
      expect(builder.program.getDiagnostics().filter((diagnostic) => diagnostic.severity === 1)).toHaveLength(0);
      const brs = mainLoopFile.hsFile?.transpiledCode ?? '';
      builder.program.cleanup();
      return brs;
    }

    const eventModeBrs = await transpileForFlag(true);
    expect(eventModeBrs).toContain('hs_run_main_loop_event(launchArgs)');
    expect(eventModeBrs).not.toContain('hs_run_main_loop_timer(launchArgs)');

    const timerModeBrs = await transpileForFlag(false);
    expect(timerModeBrs).toContain('hs_run_main_loop_timer(launchArgs)');
    expect(timerModeBrs).not.toContain('hs_run_main_loop_event(launchArgs)');
  });

  it.each([
    ['omitted', undefined],
    ['false', false],
    ['true', true],
  ] as const)('compiles the Main-thread flag when %s', async (_mode, mainThread) => {
    const file = new HsTestFile('source/main-loop.ts', `
      // hs:no-module
      function hs_run_main_loop(): void {
        if (__ROKU_RENDER_LOOP_MAIN_THREAD__) {
          hs_run_main_thread();
        }
        if (!__ROKU_RENDER_LOOP_MAIN_THREAD__) {
          hs_run_scene_thread();
        }
      }
    `);
    const builder = new ProgramBuilder();
    await builder.runTestFiles([
      new HsTestFile('src/globals.d.ts', `
        declare const __ROKU_RENDER_LOOP_MAIN_THREAD__: boolean;
        declare function hs_run_main_thread(): void;
        declare function hs_run_scene_thread(): void;
      `),
      file,
    ], undefined, {
      buildFlags: mainThread === undefined ? {} : { ROKU_RENDER_LOOP_MAIN_THREAD: mainThread },
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'individual',
        maxLines: 60000,
        maxKb: 800,
        bundlePath: 'components',
        bundleFileTemplate: 'source-${index}.brs',
        xmlScriptTemplates: [],
      },
    });
    expect(builder.program.getDiagnostics().filter(diagnostic => diagnostic.severity === 1)).toHaveLength(0);
    const brs = file.hsFile?.transpiledCode ?? '';
    expect(brs).toContain(mainThread ? 'hs_run_main_thread()' : 'hs_run_scene_thread()');
    expect(brs).not.toContain(mainThread ? 'hs_run_scene_thread()' : 'hs_run_main_thread()');
    builder.program.cleanup();
  });

  it('handles nested if statements with try-catch when __ROKU__ is true and __WEB__ is false', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __ROKU__: boolean;
        declare const __WEB__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          let a = 0
          if (__ROKU__) {
            a = 1
          }
          if (__WEB__) {
            try {
              a = 2
            } catch (error) {
              a = 3
            }
          }
          ht_return([ht_testResult(a, 1, 'a should be 1 when ROKU is true and WEB is false, __WEB__ block should be removed')])
        }
      `)
    ], undefined, true, undefined, false, {
      buildFlags: { ROKU: true, WEB: false },
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'individual',
        maxLines: 60000,
        maxKb: 800,
        bundlePath: 'components',
        bundleFileTemplate: 'source-${index}.brs'
      }
    });
  });

  it('handles buildFlags with correct convention (FLAG in buildFlags maps to __FLAG__ in code)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('src/globals.d.ts', `
        declare const __ROKU__: boolean;
        declare const __WEB__: boolean;
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          let a = 0
          if (__ROKU__) {
            a = 1
          }
          if (__WEB__) {
            try {
              a = 2
            } catch (error) {
              a = 3
            }
          }
          ht_return([ht_testResult(a, 1, 'a should be 1 when ROKU is true and WEB is false, __WEB__ block should be removed')])
        }
      `)
    ], undefined, true, undefined, false, {
      buildFlags: { ROKU: true, WEB: false },
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'individual',
        maxLines: 60000,
        maxKb: 800,
        bundlePath: 'components',
        bundleFileTemplate: 'source-${index}.brs'
      }
    });
  });

  describe('flags in expression positions', async () => {
    it('substitutes a true flag in ternary, negation, and argument positions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('src/globals.d.ts', `
          declare const __TELEMETRY__: boolean;
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function pick(enabled: boolean): number {
            return enabled ? 1 : 0;
          }
          function _main(){
            const a = __TELEMETRY__ ? 1 : 0;
            const b = !__TELEMETRY__;
            const c = pick(__TELEMETRY__);
            ht_return([
              ht_testResult(a, 1, 'ternary on true flag picks consequent'),
              ht_testResult(b, false, 'negated true flag is false'),
              ht_testResult(c, 1, 'flag passed as argument is substituted'),
            ])
          }
        `)
      ], undefined, true, undefined, false, { buildFlags: { TELEMETRY: true } });
    });

    it('substitutes a false flag in expression positions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('src/globals.d.ts', `
          declare const __TELEMETRY__: boolean;
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main(){
            const a = __TELEMETRY__ ? 1 : 0;
            const b = __TELEMETRY__ || true;
            ht_return([
              ht_testResult(a, 0, 'ternary on false flag picks alternate'),
              ht_testResult(b, true, 'false flag in logical-or falls through'),
            ])
          }
        `)
      ], undefined, true, undefined, false, { buildFlags: { TELEMETRY: false } });
    });

    it('errors when a flag with no buildFlags value is used in an expression position', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('src/globals.d.ts', `
          declare const __MYSTERY__: boolean;
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main(){
            const a = __MYSTERY__ ? 1 : 0;
            ht_return([ht_testResult(a, 0, 'unreached')])
          }
        `)
      ], [/BuildFlagHasNoValue/]);
    });
  });
});

