import { describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsConfig } from '../../HsConfig.js';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, './promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

async function transpileCapturingErrors(
  files: HsTestFile[],
  configOverrides: Partial<HsConfig> = {}
): Promise<{
  consoleErrors: string[];
  diagnostics: Array<{ code?: string | number; message?: string }>;
  brsByPath: Map<string, string>;
}> {
  const consoleErrors: string[] = [];
  const errorSpy = vi.spyOn(console, 'error').mockImplementation((...args: any[]) => {
    consoleErrors.push(args.map(String).join(' '));
  });
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, configOverrides);
    const brsByPath = new Map<string, string>();
    for (const file of files) {
      if (file.hsFile?.transpiledCode) {
        brsByPath.set(file.path, file.hsFile.transpiledCode);
      }
    }
    const diagnostics = files.flatMap((file) =>
      (file.hsFile?.diagnostics ?? []).map((diag: any) => ({
        code: diag.code,
        message: diag.message,
      }))
    );
    return { consoleErrors, diagnostics, brsByPath };
  } finally {
    errorSpy.mockRestore();
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

describe('shorthand module functions inside closures', () => {
  it('compiles shorthand and longhand module functions without closure warnings and matches TypeScript', async () => {
    const runTs = () => {
      function pick(value: string) {
        return value;
      }
      function runShorthand() {
        const build = () => ({ pick });
        return build().pick('label');
      }
      function runLonghand() {
        const build = () => ({ pick: pick });
        return build().pick('label');
      }
      return {
        shorthand: runShorthand(),
        longhand: runLonghand(),
      };
    };

    const tsResult = runTs();
    expect(tsResult).toEqual({ shorthand: 'label', longhand: 'label' });

    const shorthandSrc = `
      function pick(value: string) { return value; }
      export function runSample() { const build = () => ({ pick }); return build().pick('label'); }
    `;
    const longhandSrc = `
      function pick(value: string) { return value; }
      export function runSample() { const build = () => ({ pick: pick }); return build().pick('label'); }
    `;

    const shorthandCompile = await transpileCapturingErrors([
      new HsTestFile('source/sample.ts', shorthandSrc),
    ]);
    const longhandCompile = await transpileCapturingErrors([
      new HsTestFile('source/sample.ts', longhandSrc),
    ]);

    expect(shorthandCompile.consoleErrors).toEqual([]);
    expect(longhandCompile.consoleErrors).toEqual([]);
    expect(shorthandCompile.diagnostics).toEqual([]);
    expect(longhandCompile.diagnostics).toEqual([]);

    const shorthandBrs = shorthandCompile.brsByPath.get('source/sample.ts') ?? '';
    const longhandBrs = longhandCompile.brsByPath.get('source/sample.ts') ?? '';

    expect(shorthandBrs).toBe(longhandBrs);
    expect(shorthandBrs).toMatch(/"pick":\s*hs_function_create\(function\(arguments\)\s*\n\s*return __hs_m_sample_\d+\(\)\.pick\(arguments\[0\]\)/);
    expect(shorthandBrs).not.toContain('hs_function_scope_create');

    await transpileAndRunBrs([
      new HsTestFile('source/shorthand.ts', shorthandSrc),
      new HsTestFile('source/longhand.ts', longhandSrc),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { runSample as runShorthand } from './shorthand';
        import { runSample as runLonghand } from './longhand';

        function _main() {
          ht_return([
            ht_testResult(runShorthand(), '${tsResult.shorthand}', 'shorthand module function in closure returns label'),
            ht_testResult(runLonghand(), '${tsResult.longhand}', 'longhand module function in closure returns label'),
          ]);
        }
      `),
    ]);
  });

  it('does not wrap the shorthand property key as a closure in @reuseClosures methods', async () => {
    const buildClassSource = (objectExpr: string) => `
      function reuseClosures(..._args: any[]) {}
      function pick(value: string) { return value; }

      @reuseClosures
      export class MyView {
        destroy() {}
        render() {
          const obj = ${objectExpr};
          return obj.pick('label');
        }
      }
    `;

    const shorthandCompile = await transpileCapturingErrors([
      new HsTestFile('source/MyView.ts', buildClassSource('{ pick }')),
    ]);
    const longhandCompile = await transpileCapturingErrors([
      new HsTestFile('source/MyView.ts', buildClassSource('{ pick: pick }')),
    ]);

    expect(shorthandCompile.consoleErrors).toEqual([]);
    expect(longhandCompile.consoleErrors).toEqual([]);

    const shorthandBrs = shorthandCompile.brsByPath.get('source/MyView.ts') ?? '';
    const longhandBrs = longhandCompile.brsByPath.get('source/MyView.ts') ?? '';

    expect(shorthandBrs).toBe(longhandBrs);
    expect(shorthandBrs).toContain('"MyView_render_0"');
    expect(shorthandBrs).not.toContain('"MyView_render_1"');

    await transpileAndRunBrs([
      new HsTestFile('source/MyView.ts', buildClassSource('{ pick }')),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { MyView } from './MyView';

        function _main() {
          const view = new MyView();
          const result = view.render();
          view.destroy();
          ht_return([
            ht_testResult(result, 'label', '@reuseClosures shorthand module function invokes module pick'),
          ]);
        }
      `),
    ]);
  });

  it('handles exported, imported, nested, spread, and no-module shorthand module functions without warnings', async () => {
    const runTs = () => {
      function localModPick(value: string) {
        return `mod:${value}`;
      }
      function importedPick(value: string) {
        return `imp:${value}`;
      }
      const nested = () => () => ({ localModPick });
      const withImport = () => ({ importedPick });
      const base = { tag: 'base' };
      const withSpread = () => ({ ...base, localModPick });
      return {
        nested: nested()().localModPick('a'),
        imported: withImport().importedPick('b'),
        spread: `${withSpread().tag}:${withSpread().localModPick('c')}`,
      };
    };

    const tsResult = runTs();
    expect(tsResult).toEqual({
      nested: 'mod:a',
      imported: 'imp:b',
      spread: 'base:mod:c',
    });

    const helpersFile = `
      export function importedPick(value: string) {
        return 'imp:' + value;
      }
    `;
    const casesFile = `
      import { importedPick } from './helpers';

      export function localModPick(value: string) {
        return 'mod:' + value;
      }

      export function runCases() {
        const nested = () => () => ({ localModPick });
        const withImport = () => ({ importedPick });
        const base = { tag: 'base' };
        const withSpread = () => ({ ...base, localModPick });
        const spreadObj = withSpread();
        return {
          nested: nested()().localModPick('a'),
          imported: withImport().importedPick('b'),
          spread: spreadObj.tag + ':' + spreadObj.localModPick('c'),
        };
      }
    `;

    const compile = await transpileCapturingErrors([
      new HsTestFile('source/helpers.ts', helpersFile),
      new HsTestFile('source/cases.ts', casesFile),
    ]);
    expect(compile.consoleErrors).toEqual([]);
    expect(compile.diagnostics).toEqual([]);

    await transpileAndRunBrs([
      new HsTestFile('source/helpers.ts', helpersFile),
      new HsTestFile('source/cases.ts', casesFile),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { runCases } from './cases';

        function globalPick(value: string) {
          return 'global:' + value;
        }

        function _main() {
          const r = runCases();
          const buildGlobal = () => ({ globalPick });
          ht_return([
            ht_testResult(r.nested, '${tsResult.nested}', 'nested closure shorthand module function'),
            ht_testResult(r.imported, '${tsResult.imported}', 'imported shorthand module function'),
            ht_testResult(r.spread, '${tsResult.spread}', 'spread shorthand module function'),
            ht_testResult(buildGlobal().globalPick('d'), 'global:d', 'no-module shorthand global function'),
          ]);
        }
      `),
    ]);
  });

  it('keeps real captures of surrounding local callbacks working and avoids capturing sibling locals for module shorthand', async () => {
    const runTs = () => {
      function pick(value: string) {
        return `module:${value}`;
      }
      function runMixed(prefix: string) {
        const localCb = (value: string) => `${prefix}:${value}`;
        let mutableCb = (value: string) => `v1:${value}`;
        const build = () => ({ pick, localCb, mutableCb });
        mutableCb = (value: string) => `v2:${value}`;
        const obj = build();
        return `${obj.pick('label')}|${obj.localCb('item')}|${obj.mutableCb('live')}`;
      }
      function runSiblingShadow(useLocal: boolean) {
        if (useLocal) {
          const pick = (value: string) => `local:${value}`;
          const fromLocal = () => ({ pick });
          return fromLocal().pick('label');
        }
        const fromModule = () => ({ pick });
        return fromModule().pick('label');
      }
      return {
        mixed: runMixed('ctx'),
        shadowTrue: runSiblingShadow(true),
        shadowFalse: runSiblingShadow(false),
      };
    };

    const tsResult = runTs();
    expect(tsResult).toEqual({
      mixed: 'module:label|ctx:item|v2:live',
      shadowTrue: 'local:label',
      shadowFalse: 'module:label',
    });

    const moduleSrc = `
      function pick(value: string) {
        return 'module:' + value;
      }

      export function runMixed(prefix: string) {
        const localCb = (value: string) => prefix + ':' + value;
        let mutableCb = (value: string) => 'v1:' + value;
        const build = () => ({ pick, localCb, mutableCb });
        mutableCb = (value: string) => 'v2:' + value;
        const obj = build();
        return obj.pick('label') + '|' + obj.localCb('item') + '|' + obj.mutableCb('live');
      }

      export function runSiblingShadow(useLocal: boolean) {
        if (useLocal) {
          const pick = (value: string) => 'local:' + value;
          const fromLocal = () => ({ pick });
          return fromLocal().pick('label');
        }
        const fromModule = () => ({ pick });
        return fromModule().pick('label');
      }
    `;

    const compile = await transpileCapturingErrors([
      new HsTestFile('source/mixed.ts', moduleSrc),
    ]);
    expect(compile.consoleErrors).toEqual([]);
    expect(compile.diagnostics).toEqual([]);

    const mixedBrs = compile.brsByPath.get('source/mixed.ts') ?? '';
    // Only `fromLocal` should capture the block-local `pick`; `fromModule` must not create a scope for `pick`.
    const fromModuleIdx = mixedBrs.indexOf('fromModule = hs_function_create(');
    expect(fromModuleIdx).toBeGreaterThan(-1);
    const fromModuleSlice = mixedBrs.slice(fromModuleIdx, fromModuleIdx + 450);
    expect(fromModuleSlice).not.toContain('hs_function_scope_create');

    await transpileAndRunBrs([
      new HsTestFile('source/mixed.ts', moduleSrc),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { runMixed, runSiblingShadow } from './mixed';

        function _main() {
          ht_return([
            ht_testResult(runMixed('ctx'), '${tsResult.mixed}', 'module shorthand and captured local callbacks agree with TS'),
            ht_testResult(runSiblingShadow(true), '${tsResult.shadowTrue}', 'block-local shadowed shorthand callback works'),
            ht_testResult(runSiblingShadow(false), '${tsResult.shadowFalse}', 'module shorthand skips sibling branch local'),
          ]);
        }
      `),
    ]);
  });

  it('preserves diagnostics for unresolved shorthand names', async () => {
    const compile = await transpileCapturingErrors([
      new HsTestFile('source/unresolved.ts', `
        export function runSample() {
          const build = () => ({ missingName });
          return build();
        }
      `),
    ]);

    expect(compile.diagnostics.some((d) =>
      String(d.code) === 'TS18004' && /missingName/.test(String(d.message))
    )).toBe(true);
  });

  it('keeps opt-in async mode working with shorthand module functions in closures', async () => {
    const sampleSrc = `
      function pick(value: string) {
        return value;
      }

      export function runSyncSample() {
        const build = () => ({ pick });
        return build().pick('label');
      }

      export async function runAsyncSample(): Promise<string> {
        const build = () => ({ pick });
        const suffix = await Promise.resolve('-async');
        return build().pick('label') + suffix;
      }
    `;

    const compile = await transpileCapturingErrors([
      getPromisesCode(),
      new HsTestFile('source/asyncSample.ts', sampleSrc),
    ], ASYNC_ON);

    expect(compile.consoleErrors).toEqual([]);
    const nonInfoDiagnostics = compile.diagnostics.filter(
      (d) => d.code !== 'HS-1054' && d.code !== 'HS-1100'
    );
    expect(nonInfoDiagnostics).toEqual([]);

    await transpileAndRunBrs([
      getPromisesCode(),
      new HsTestFile('source/asyncSample.ts', sampleSrc),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { runSyncSample, runAsyncSample } from './asyncSample';

        function _main() {
          let asyncResult = '';
          runAsyncSample().then((value) => {
            asyncResult = value;
          });
          hs_native_roku(\`hs_async_drain()\`);
          ht_return([
            ht_testResult(runSyncSample(), 'label', 'opt-in async mode sync shorthand returns label'),
            ht_testResult(asyncResult, 'label-async', 'opt-in async mode async shorthand returns label-async'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, ASYNC_ON);
  });
});
