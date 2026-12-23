import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Regression tests for the ?? IIFE lowering when the LEFT operand is a bare local identifier.
 *
 * Bug 1 (closure capture): collectUsedVariablesAndCalls used path.traverse, which only visits
 * descendants — so a bare-identifier operand (the root node itself) was never collected and
 * the generated IIFE did not receive it as a parameter. Inside the IIFE the local was
 * uninitialized, crashing at runtime (&he9 on device). Member-expression operands
 * (e.g. binding.zIndex) were unaffected because their inner identifiers ARE descendants.
 *
 * Bug 2 (semantics): the IIFE tested hs_truthy(__hsCondition), so falsy-but-valid left
 * values (0, '', false) wrongly took the fallback. ?? must only fall through on
 * invalid/undefined — matching hs_coalesce and the optimized statement form, which both
 * use `<> invalid`.
 */
describe('?? IIFE - bare local left operand capture', () => {

  it('bareLocal ?? call() in object literal - undefined left takes fallback (crash repro)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function fallbackColor(): string { return "#000000"; }
function _main() {
  const skyClearColor = maybe();
  const props = { clearColor: skyClearColor ?? fallbackColor() };
  ht_return([
    ht_testResult(props.clearColor, "#000000")
  ]);
}
`)
    ]);
  });

  it('bareLocal ?? call() in object literal - defined left keeps left value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return "#ff0000"; }
function fallbackColor(): string { return "#000000"; }
function _main() {
  const skyClearColor = maybe();
  const props = { clearColor: skyClearColor ?? fallbackColor() };
  ht_return([
    ht_testResult(props.clearColor, "#ff0000")
  ]);
}
`)
    ]);
  });

  it('bareLocal ?? this.method() in class method object literal (Hs2dWorldBuilder repro)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/WorldBuilder.ts', `
export class WorldBuilder {
  resolveClearColor(): string {
    return "#112233";
  }

  build(skyClearColor: string | undefined): { clearColor: string } {
    return {
      clearColor: skyClearColor ?? this.resolveClearColor()
    };
  }
}
`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { WorldBuilder } from './WorldBuilder';
function _main() {
  const builder = new WorldBuilder();
  const fromFallback = builder.build(undefined);
  const fromValue = builder.build("#aabbcc");
  ht_return([
    ht_testResult(fromFallback.clearColor, "#112233"),
    ht_testResult(fromValue.clearColor, "#aabbcc")
  ]);
}
`)
    ]);
  });

  it('generated IIFE captures the bare local as a parameter', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function maybe(): any { return undefined; }
function fallbackColor(): string { return "#000000"; }
function _main() {
  const skyClearColor = maybe();
  const props = { clearColor: skyClearColor ?? fallbackColor() };
  ht_return([ht_testResult(props.clearColor, "#000000")]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // Roku rejects an anonymous literal invoked directly from an expression.
    // The slow-path function must be hoisted into a temporary statement first.
    const helperName = mainSource.match(/(hs_tmp_\d+) = function\s*\(m,[^)]*\bskyClearColor\b[^)]*\)/)?.[1];
    expect(helperName).toBeTruthy();
    expect(mainSource).toMatch(new RegExp(`${helperName}\\(m,[^)]*\\bskyClearColor\\b[^)]*\\)`));
    expect(mainSource).not.toMatch(/end function\)\s*\(/);
    // ?? must fall through on invalid only - never hs_truthy
    expect(mainSource).toMatch(/if __hsCondition <> invalid then/);
    expect(mainSource).not.toMatch(/hs_truthy\(__hsCondition\)/);
  });

  it('passes a nested nullish helper into the outer helper (GameInput repro)', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
class GameInput {
  public button: string;

  constructor(options: any) {
    const BUTTONS = { "1": "primary" };
    // hs:disable-next-line HS-1163
    this.button = options.button
      // hs:disable-next-line HS-1163
      ?? BUTTONS[String(options.buttonCode)]
      ?? 'unknown';
  }
}

function _main() {
  const explicit = new GameInput({ button: "secondary", buttonCode: 1 });
  const lookup = new GameInput({ button: undefined, buttonCode: 1 });
  const unknown = new GameInput({ button: undefined, buttonCode: 99 });
  ht_return([
    ht_testResult(explicit.button, "secondary"),
    ht_testResult(lookup.button, "primary"),
    ht_testResult(unknown.button, "unknown"),
  ]);
}
`),
    ], undefined, false);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    const helperNames = [...mainSource.matchAll(/(hs_tmp_\d+) = function/g)].map(match => match[1]);
    expect(helperNames).toHaveLength(2);
    const [innerHelper, outerHelper] = helperNames;
    expect(mainSource).toMatch(new RegExp(`${outerHelper} = function\\(m, ${innerHelper}(?:,|\\))`));
    expect(mainSource).toMatch(new RegExp(`${outerHelper}\\(m, ${innerHelper}(?:,|\\))`));
    expect(mainSource).toMatch(new RegExp(`__hsCondition = ${innerHelper}\\(m`));
    expect(mainSource).not.toMatch(/end function\)\s*\(/);
  });

  it('bareLocal ?? call() inside a closure captures the local correctly', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function fallbackName(): string { return "anon"; }
function _main() {
  const makeLabel = (name: any) => {
    const trimmed = name;
    return { label: trimmed ?? fallbackName() };
  };
  const a = makeLabel("zombie");
  const b = makeLabel(undefined);
  ht_return([
    ht_testResult(a.label, "zombie"),
    ht_testResult(b.label, "anon")
  ]);
}
`)
    ]);
  });

  it('keeps a slow-path helper inside a concise arrow closure (ExampleGamesController repro)', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function loadAssetBundles(id: string): string { return id; }
function _main() {
  const definition: { assetBundleId?: string; id: string } = { id: "dungeon" };
  const load = () => loadAssetBundles(definition.assetBundleId ?? definition.id);
  const fallback = load();
  definition.assetBundleId = "bundle";
  ht_return([ht_testResult(fallback, "dungeon"), ht_testResult(load(), "bundle")]);
}
`)
    ]);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    const helperName = mainSource.match(/(hs_tmp_\d+) = function\(m, __hsScope, arguments\)/)?.[1];
    expect(helperName).toBeTruthy();
    const closureStart = mainSource.lastIndexOf('hs_function_create(function', mainSource.indexOf(`${helperName} = function`));
    const closureEnd = mainSource.indexOf('hs_function_scope_create', mainSource.indexOf(`${helperName} = function`));
    expect(closureStart).toBeGreaterThanOrEqual(0);
    expect(closureEnd).toBeGreaterThan(closureStart);
    const closure = mainSource.slice(closureStart, closureEnd);
    expect(closure).toContain('__hsScope.vars["definition"].assetBundleId');
    expect(closure).toContain('__hsScope.vars["definition"].id');
    expect(closure).toContain(`return loadAssetBundles(${helperName}(m, __hsScope, arguments))`);
    expect(mainSource).not.toMatch(/end function\)\s*\(/);
  });
});

describe('?? IIFE - invalid-only semantics (falsy-but-valid left values)', () => {

  it('0 ?? call() keeps 0', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function maybeZero(): any { return 0; }
function fallbackNum(): number { return 99; }
function _main() {
  const count = maybeZero();
  const props = { value: count ?? fallbackNum() };
  ht_return([ht_testResult(props.value, 0)]);
}
`)
    ]);
  });

  it("'' ?? call() keeps empty string", async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function maybeEmpty(): any { return ""; }
function fallbackStr(): string { return "fallback"; }
function _main() {
  const text = maybeEmpty();
  const props = { value: text ?? fallbackStr() };
  ht_return([ht_testResult(props.value, "")]);
}
`)
    ]);
  });

  it('false ?? call() keeps false', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function maybeFalse(): any { return false; }
function fallbackBool(): boolean { return true; }
function _main() {
  const flag = maybeFalse();
  const props = { value: flag ?? fallbackBool() };
  ht_return([ht_testResult(props.value, false)]);
}
`)
    ]);
  });

  it('member expression left: this-less object member 0 ?? call() keeps 0', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function fallbackNum(): number { return 99; }
function _main() {
  const config = { count: 0 };
  const props = { value: config.count ?? fallbackNum() };
  ht_return([ht_testResult(props.value, 0)]);
}
`)
    ]);
  });
});

describe('ternary IIFE - bare local branch capture (shared collectUsedVariablesAndCalls)', () => {

  it('cond ? bareLocal : call() captures the bare local', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function fallbackName(): string { return "anon"; }
function _main() {
  const name = "zombie";
  const useNameA: any = true;
  const useNameB: any = false;
  const a = { label: useNameA ? name : fallbackName() };
  const b = { label: useNameB ? name : fallbackName() };
  ht_return([
    ht_testResult(a.label, "zombie"),
    ht_testResult(b.label, "anon")
  ]);
}
`)
    ]);
  });
});

describe('ternary dependency collection treats callbacks as deferred', () => {
  it('does not lift an arrow parameter or its imported handler call into the ternary helper', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/handlers.ts', `
          export function handleImportedEvent(prefix: string, event: string): string {
            return prefix + event;
          }
        `),
        new HsTestFile('source/configure.ts', `
          import { handleImportedEvent } from './handlers';

          interface InputAdapterManager {
            setSystemKeyHandler?: (handler?: (event: string) => string) => void;
          }

          export function configure(
            manager: InputAdapterManager | undefined,
            enabled: boolean,
            prefix: string
          ): void {
            manager?.setSystemKeyHandler?.(
              enabled ? (event: string) => handleImportedEvent(prefix, event) : undefined
            );
          }
        `),
      ], false);

      const configure = Object.values((builder.program as any).files)
        .find((file: any) => /configure\.ts$/.test(file.srcPath));
      const brs: string = (configure as any).transpiledCode;
      expect(brs, 'transpiled configure.ts should have code').toBeTruthy();

      expect(brs).toContain('hs_ternary(');
      expect(brs).not.toMatch(/hs_tmp_\d+\s*=\s*function\([^)]*\bevent\b/);
      expect(brs).toMatch(/hs_function_scope_create\(\{[\s\S]*\bprefix:\s*prefix/);
      expect(brs).toContain('handleImportedEvent');
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('stores and invokes the conditional arrow without reading its parameter early', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { configure, InputAdapterManager } from './input-adapter';

        function _main() {
          const active = new InputAdapterManager();
          const disabled = new InputAdapterManager();

          configure(active, true, 'debug:');
          configure(disabled, false, 'ignored:');
          configure(undefined, true, 'optional:');

          ht_return([
            ht_testResult(active.handle('select'), 'debug:select', 'outer prefix captured by callback'),
            ht_testResult(disabled.handle('select'), 'unhandled', 'false branch stores no callback')
          ]);
        }
      `),
      new HsTestFile('source/handlers.ts', `
        export function handleImportedEvent(prefix: string, event: string): string {
          return prefix + event;
        }
      `),
      new HsTestFile('source/input-adapter.ts', `
        import { handleImportedEvent } from './handlers';

        export class InputAdapterManager {
          private systemKeyHandler?: (event: string) => string;

          setSystemKeyHandler(handler?: (event: string) => string): void {
            this.systemKeyHandler = handler;
          }

          handle(event: string): string {
            return this.systemKeyHandler?.(event) ?? 'unhandled';
          }
        }

        export function configure(
          manager: InputAdapterManager | undefined,
          enabled: boolean,
          prefix: string
        ): void {
          manager?.setSystemKeyHandler?.(
            enabled ? (event: string) => handleImportedEvent(prefix, event) : undefined
          );
        }
      `),
    ]);
  });

  it('keeps immediate branch calls slow while capturing only deferred outer dependencies', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { handleImportedEvent } from './handlers';

        function install(handler: (event: string) => string): (event: string) => string {
          return handler;
        }

        function choose(enabled: boolean, prefix: string): ((event: string) => string) | undefined {
          return {
            handler: enabled
              ? install((event: string) => handleImportedEvent(prefix, event))
              : undefined
          }.handler;
        }

        function _main() {
          const handler = choose(true, 'slow:');
          ht_return([
            ht_testResult(handler?.('play'), 'slow:play', 'immediate branch call remains lazy')
          ]);
        }
      `),
      new HsTestFile('source/handlers.ts', `
        export function handleImportedEvent(prefix: string, event: string): string {
          return prefix + event;
        }
      `),
    ], undefined, false);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/hs_tmp_\d+\s*=\s*function\([^)]*\bprefix\b/);
    expect(mainSource).not.toMatch(/hs_tmp_\d+\s*=\s*function\([^)]*\bevent\b/);
  });
});
