import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('callable function values with assigned static members', () => {
  it('wraps asserted function value as closure and agrees with TypeScript for direct and aliased calls', async () => {
    // TypeScript baseline evaluation for the ticket reproduction
    function tsData() {
      return 4;
    }
    const tsFactory = tsData as typeof tsData & { error: () => number };
    tsFactory.error = () => -1;
    const tsCheck = () => tsFactory() + tsFactory.error();
    const tsAlias = tsFactory;
    const expectedDirect = tsCheck();
    const expectedAliased = tsAlias() + tsAlias.error();
    expect(expectedDirect).toBe(3);
    expect(expectedAliased).toBe(3);

    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/factory.ts', `
          function data() { return 4; }
          export const Factory = data as typeof data & { error: () => number };
          Factory.error = () => -1;
          export function check() { return Factory() + Factory.error(); }
        `),
      ], false);

      const file = Object.values((builder.program as any).files)
        .find((f: any) => /factory\.ts$/.test(f.srcPath));
      const brs: string = (file as any).transpiledCode;
      expect(brs, 'transpiled factory.ts should have code').toBeTruthy();

      expect(brs).toMatch(/m\["Factory"\]\s*=\s*hs_function_create\(/);
      expect(brs).not.toMatch(/m\["Factory"\]\s*=\s*__hs_m_[A-Za-z0-9_]+\(\)\.data\s*$/m);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }

    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { check, Factory, runThroughParam, checkSameModuleAlias } from './factory';

        function _main() {
          const alias = Factory;
          const secondAlias = alias;
          let reassigned: typeof Factory;
          reassigned = alias;

          ht_return([
            ht_testResult(check(), ${expectedDirect}, 'check() matches TypeScript result'),
            ht_testResult(checkSameModuleAlias(), ${expectedAliased}, 'same-module alias preserves callable and static member'),
            ht_testResult(alias() + alias.error(), ${expectedAliased}, 'cross-module alias preserves callable and static member'),
            ht_testResult(secondAlias() + secondAlias.error(), ${expectedAliased}, 'chained alias preserves callable and static member'),
            ht_testResult(reassigned() + reassigned.error(), ${expectedAliased}, 'reassigned variable preserves callable and static member'),
            ht_testResult(runThroughParam(Factory), ${expectedAliased}, 'parameter passing preserves callable and static member'),
          ]);
        }
      `),
      new HsTestFile('source/factory.ts', `
        function data() { return 4; }
        export const Factory = data as typeof data & { error: () => number };
        Factory.error = () => -1;

        export function check() {
          return Factory() + Factory.error();
        }

        export function checkSameModuleAlias() {
          const localAlias = Factory;
          return localAlias() + localAlias.error();
        }

        export function runThroughParam(fn: typeof Factory) {
          const copy = fn;
          return copy() + copy.error();
        }
      `),
    ]);
  });

  it('preserves captured module and closure state and static members across aliases', async () => {
    // TypeScript baseline for module-style and closure-style state
    let tsModuleCount = 0;
    function tsInc(step: number) {
      tsModuleCount += step;
      return tsModuleCount;
    }
    const tsCounter = tsInc as typeof tsInc & { error: () => number; code: number };
    tsCounter.error = () => -tsModuleCount;
    tsCounter.code = 200;
    const tsFirst = tsCounter(4);
    const tsFirstErr = tsCounter.error();
    const tsCounterAlias = tsCounter;
    const tsSecond = tsCounterAlias(3);
    const tsSecondErr = tsCounterAlias.error();

    const makeTsStateful = (seed: number) => {
      let total = seed;
      const fn = (delta: number) => {
        total += delta;
        return total;
      };
      const wrapped = fn as typeof fn & { error: () => number };
      wrapped.error = () => -total;
      return wrapped;
    };
    const tsLocal = makeTsStateful(10);
    const tsLocalFirst = tsLocal(4);
    const tsLocalAlias = tsLocal;
    const tsLocalSecond = tsLocalAlias(1) + tsLocalAlias.error();

    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { Counter, makeStatefulFactory, NamedStaticFactory } from './stateful';

        function _main() {
          const first = Counter(4);
          const firstErr = Counter.error();
          const counterAlias = Counter;
          const second = counterAlias(3);
          const secondErr = counterAlias.error();

          const local = makeStatefulFactory(10);
          const localFirst = local(4);
          const localAlias = local;
          const localSecond = localAlias(1) + localAlias.error();

          const namedAlias = NamedStaticFactory;

          ht_return([
            ht_testResult(first, ${tsFirst}, 'module state call increments count'),
            ht_testResult(firstErr, ${tsFirstErr}, 'static member reads updated module state'),
            ht_testResult(second, ${tsSecond}, 'aliased module callable continues updating state'),
            ht_testResult(secondErr, ${tsSecondErr}, 'aliased static member reads updated module state'),
            ht_testResult(counterAlias.code, 200, 'non-function static property preserved across alias'),
            ht_testResult(localFirst, ${tsLocalFirst}, 'local closure callable mutates captured state'),
            ht_testResult(localSecond, ${tsLocalSecond}, 'aliased local closure callable and static member share state'),
            ht_testResult(namedAlias(10) + namedAlias.error(), 13, 'named function attached as static member via assertion'),
          ]);
        }
      `),
      new HsTestFile('source/stateful.ts', `
        let count = 0;
        function inc(delta: number) {
          count += delta;
          return count;
        }
        export const Counter = inc as typeof inc & { error: () => number; code: number };
        Counter.error = () => -count;
        Counter.code = 200;

        export function makeStatefulFactory(seed: number) {
          let total = seed;
          const fn = (delta: number) => {
            total += delta;
            return total;
          };
          const wrapped = fn as typeof fn & { error: () => number };
          wrapped.error = () => -total;
          return wrapped;
        }

        function base(x: number) {
          return x + 4;
        }
        function fail() {
          return -1;
        }
        export const NamedStaticFactory = (base as unknown) as typeof base & { error: () => number };
        NamedStaticFactory.error = fail as typeof fail;
      `),
    ]);
  });

  it('keeps imported callbacks and same-type asserted variables callable across aliases', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { ImportedFactory, SameTypeAsserted, SameTypePlain, ReAliased, checkLateAssignedChain, configureAndRun } from './consumer';

        function _main() {
          const importedAlias = ImportedFactory;
          const assertedAlias = SameTypeAsserted;
          const plainAlias = SameTypePlain;

          ht_return([
            ht_testResult(importedAlias() + importedAlias.error(), 6, 'imported function asserted with static member'),
            ht_testResult(SameTypeAsserted() + assertedAlias(), 14, 'same-type assertion remains callable through alias'),
            ht_testResult(SameTypePlain() + plainAlias(), 14, 'unasserted function variable remains callable through alias'),
            ht_testResult(ReAliased(), 7, 're-exported alias of asserted function remains callable'),
            ht_testResult(checkLateAssignedChain(), 7, 'late-assigned variable aliased twice remains callable'),
            ht_testResult(configureAndRun(true, 'ok'), 'handled:ok', 'asserted imported callback in conditional argument'),
            ht_testResult(configureAndRun(false, 'ok'), 'unhandled', 'falsy branch in conditional callback argument'),
          ]);
        }
      `),
      new HsTestFile('source/source-fn.ts', `
        export function importedData(): number {
          return 7;
        }
        export function handleImportedEvent(event: string): string {
          return 'handled:' + event;
        }
      `),
      new HsTestFile('source/consumer.ts', `
        import { importedData, handleImportedEvent } from './source-fn';

        export const ImportedFactory = importedData as typeof importedData & { error: () => number };
        ImportedFactory.error = () => -1;

        export const SameTypeAsserted = importedData as typeof importedData;
        export const SameTypePlain = importedData;
        export const ReAliased = SameTypeAsserted;

        export function checkLateAssignedChain(): number {
          let late: typeof importedData;
          late = importedData as typeof importedData;
          const first = late;
          const second = first;
          return second();
        }

        class Adapter {
          private handler?: (event: string) => string;
          setHandler(handler?: (event: string) => string): void {
            this.handler = handler;
          }
          run(event: string): string {
            return this.handler?.(event) ?? 'unhandled';
          }
        }

        export function configureAndRun(enabled: boolean, event: string): string {
          const adapter = new Adapter();
          adapter.setHandler(enabled ? (handleImportedEvent as typeof handleImportedEvent) : undefined);
          return adapter.run(event);
        }
      `),
    ]);
  });

  it('keeps type assertions runtime-neutral for direct calls, conditionals, generated structs, and object members', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/generated/SampleScreen-generated-struct.ts', `
          export class SampleScreenViewStruct {
            constructor(public id = '') {}
          }
          export function SampleScreen(state?: { id?: string }): SampleScreenViewStruct {
            return new SampleScreenViewStruct(state?.id);
          }
        `),
        new HsTestFile('source/neutral.ts', `
          import { SampleScreen } from './generated/SampleScreen-generated-struct';

          export interface MethodHolder {
            make(): number;
          }
          export interface PropHolder {
            getTile: (gid: number, extra?: unknown) => string;
          }

          function directFn(): number {
            return 42;
          }
          function getPixel(): string {
            return 'pixel.png';
          }

          export const METHOD_HOLDER: MethodHolder = {
            make: directFn as typeof directFn,
          };
          export const PROP_HOLDER: PropHolder = {
            getTile: getPixel as typeof getPixel,
          };
          export const REGISTRY: Record<string, any> = {
            SampleScreen: SampleScreen as typeof SampleScreen,
          };

          export function invokeDirect(): number {
            if (directFn as unknown) {
              return (directFn as typeof directFn)();
            }
            return 0;
          }
        `),
      ], false);

      const neutral = Object.values((builder.program as any).files)
        .find((f: any) => /neutral\.ts$/.test(f.srcPath));
      const brs: string = (neutral as any).transpiledCode;
      expect(brs, 'transpiled neutral.ts should have code').toBeTruthy();

      const makeIdx = brs.indexOf('"make":');
      expect(makeIdx).toBeGreaterThan(-1);
      expect(brs.slice(makeIdx, makeIdx + 160).split('\n')[0]).not.toContain('hs_function_create(');

      const tileIdx = brs.indexOf('"getTile":');
      expect(tileIdx).toBeGreaterThan(-1);
      expect(brs.slice(tileIdx, tileIdx + 200)).toContain('hs_function_create(');

      const structIdx = brs.indexOf('"SampleScreen":');
      expect(structIdx).toBeGreaterThan(-1);
      expect(brs.slice(structIdx, structIdx + 180).split('\n')[0]).not.toContain('hs_function_create(');

      const invokeIdx = brs.indexOf('module.invokeDirect =');
      expect(invokeIdx).toBeGreaterThan(-1);
      const invokeBody = brs.slice(invokeIdx, invokeIdx + 260);
      expect(invokeBody).not.toContain('hs_function_create(');
      expect(invokeBody).toMatch(/__hs_m_[A-Za-z0-9_]+\(\)\.directFn\(\)/);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }

    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { invokeDirect, METHOD_HOLDER, PROP_HOLDER, REGISTRY } from './neutral';

        function _main() {
          const ctor = REGISTRY['SampleScreen'];
          const screen = ctor({ id: 'ok' });
          ht_return([
            ht_testResult(invokeDirect(), 42, 'asserted direct call and condition behave like unasserted code'),
            ht_testResult(METHOD_HOLDER.make(), 42, 'asserted method-signature property remains directly callable'),
            ht_testResult(PROP_HOLDER.getTile(1, { extra: true }), 'pixel.png', 'asserted function-typed property accepts extra args'),
            ht_testResult(screen.id, 'ok', 'asserted generated-struct factory remains directly callable'),
          ]);
        }
      `),
      new HsTestFile('source/generated/SampleScreen-generated-struct.ts', `
        export class SampleScreenViewStruct {
          constructor(public id = '') {}
        }
        export function SampleScreen(state?: { id?: string }): SampleScreenViewStruct {
          return new SampleScreenViewStruct(state?.id);
        }
      `),
      new HsTestFile('source/neutral.ts', `
        import { SampleScreen } from './generated/SampleScreen-generated-struct';

        export interface MethodHolder {
          make(): number;
        }
        export interface PropHolder {
          getTile: (gid: number, extra?: unknown) => string;
        }

        function directFn(): number {
          return 42;
        }
        function getPixel(): string {
          return 'pixel.png';
        }

        export const METHOD_HOLDER: MethodHolder = {
          make: directFn as typeof directFn,
        };
        export const PROP_HOLDER: PropHolder = {
          getTile: getPixel as typeof getPixel,
        };
        export const REGISTRY: Record<string, any> = {
          SampleScreen: SampleScreen as typeof SampleScreen,
        };

        export function invokeDirect(): number {
          if (directFn as unknown) {
            return (directFn as typeof directFn)();
          }
          return 0;
        }
      `),
    ]);
  });
});
