import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';
import { HsConfig } from '../../HsConfig.js';
import { HsTestFile } from '../../HsFile.js';
import { Program } from '../../Program.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { normalizeAndResolveConfig } from '../../config-utils.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

async function compileVirtual(
  files: HsTestFile[],
  configOverrides: Partial<HsConfig> = {}
) {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, {
      diagnosticFilters: [],
      diagnosticExcludePaths: [],
      ...configOverrides,
    });
    return builder.program.getDiagnostics();
  } finally {
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

function expectBrsMatchesTs(suite: any, expected: unknown[]) {
  const items = suite.result.returnValue as Array<{ v: unknown; e: unknown; d?: string }>;
  expect(Array.isArray(items)).toBe(true);
  expect(items.map((item) => item.v)).toEqual(expected);
  for (const item of items) {
    expect(item.v, item.d).toEqual(item.e);
  }
}

describe('HS-1053 implements type alias resolution and diagnostic location', () => {
  it('compiles the ticket type-alias example and interface equivalent without HS-1053 and matches TypeScript at runtime', async () => {
    const typeAliasSource = [
      'type Tickable = { tick(): void };',
      'export class Player implements Tickable {',
      '  tick() {}',
      '}',
      'export function closeView(dispose: () => void) { dispose(); }',
    ].join('\n');

    const interfaceSource = [
      'interface Tickable { tick(): void }',
      'export class Player implements Tickable {',
      '  tick() {}',
      '}',
      'export function closeView(dispose: () => void) { dispose(); }',
    ].join('\n');

    const typeAliasDiagnostics = await compileVirtual([
      new HsTestFile('source/main.ts', typeAliasSource),
    ]);
    expect(typeAliasDiagnostics.filter((d) => d.code === HsDiagnosticCode.InterfaceNotFound)).toEqual([]);
    expect(typeAliasDiagnostics).toEqual([]);

    const interfaceDiagnostics = await compileVirtual([
      new HsTestFile('source/main.ts', interfaceSource),
    ]);
    expect(interfaceDiagnostics.filter((d) => d.code === HsDiagnosticCode.InterfaceNotFound)).toEqual([]);
    expect(interfaceDiagnostics).toEqual([]);

    const runTs = () => {
      type Tickable = { tick(): number };
      class AliasPlayer implements Tickable {
        ticks = 0;
        tick() {
          this.ticks += 1;
          return this.ticks;
        }
      }
      interface ITickable {
        tick(): number;
      }
      class InterfacePlayer implements ITickable {
        ticks = 0;
        tick() {
          this.ticks += 1;
          return this.ticks;
        }
      }
      const closeView = (dispose: () => void) => {
        dispose();
      };

      const aliasPlayer = new AliasPlayer();
      const interfacePlayer = new InterfacePlayer();
      const driveAlias = (item: Tickable) => item.tick();
      const driveInterface = (item: ITickable) => item.tick();

      const aliasFirst = aliasPlayer.tick();
      const aliasSecond = driveAlias(aliasPlayer);
      const ifaceFirst = interfacePlayer.tick();
      const ifaceSecond = driveInterface(interfacePlayer);
      let closed = 0;
      closeView(() => {
        closed += 1;
      });
      return [aliasFirst, aliasSecond, ifaceFirst, ifaceSecond, closed];
    };

    const tsResult = runTs();
    expect(tsResult).toEqual([1, 2, 1, 2, 1]);

    const brsSuite = await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        type Tickable = { tick(): number };
        class AliasPlayer implements Tickable {
          ticks = 0;
          tick() {
            this.ticks = this.ticks + 1;
            return this.ticks;
          }
        }
        interface ITickable {
          tick(): number;
        }
        class InterfacePlayer implements ITickable {
          ticks = 0;
          tick() {
            this.ticks = this.ticks + 1;
            return this.ticks;
          }
        }
        function driveAlias(item: Tickable): number {
          return item.tick();
        }
        function driveInterface(item: ITickable): number {
          return item.tick();
        }
        function closeView(dispose: () => void) {
          dispose();
        }
        function _main() {
          const aliasPlayer = new AliasPlayer();
          const interfacePlayer = new InterfacePlayer();
          const aliasFirst = aliasPlayer.tick();
          const aliasSecond = driveAlias(aliasPlayer);
          const ifaceFirst = interfacePlayer.tick();
          const ifaceSecond = driveInterface(interfacePlayer);
          let closed = 0;
          closeView(() => {
            closed = closed + 1;
          });
          ht_return([
            ht_testResult(aliasFirst, ${tsResult[0]}, 'alias direct method call'),
            ht_testResult(aliasSecond, ${tsResult[1]}, 'alias typed dispatch'),
            ht_testResult(ifaceFirst, ${tsResult[2]}, 'interface direct method call'),
            ht_testResult(ifaceSecond, ${tsResult[3]}, 'interface typed dispatch'),
            ht_testResult(closed, ${tsResult[4]}, 'closeView callback runs'),
          ]);
        }`
      ),
    ]);

    expectBrsMatchesTs(brsSuite, tsResult);
  });

  it('compiles a valid imported type alias without HS-1053 and preserves method behavior', async () => {
    const runTs = () => {
      type Tickable = { tick(step: number): number };
      class StepPlayer implements Tickable {
        total = 0;
        tick(step: number) {
          this.total += step;
          return this.total;
        }
      }
      class NarrowPlayer implements Tickable {
        ticks = 0;
        tick() {
          this.ticks += 1;
          return this.ticks;
        }
      }
      const step = new StepPlayer();
      const narrow = new NarrowPlayer();
      const runAll = (items: Tickable[], delta: number) => items.map((item) => item.tick(delta));
      const first = runAll([step, narrow], 5);
      const second = runAll([step, narrow], 3);
      return [first[0], first[1], second[0], second[1]];
    };

    const tsResult = runTs();
    expect(tsResult).toEqual([5, 1, 8, 2]);

    const brsSuite = await transpileAndRunBrs([
      new HsTestFile(
        'source/types.ts',
        `export type Tickable = { tick(step: number): number };`
      ),
      new HsTestFile(
        'source/player.ts',
        `import type { Tickable, Tickable as RenamedTickable } from './types';
        import * as Types from './types';

        export class StepPlayer implements Tickable {
          total = 0;
          tick(step: number): number {
            this.total = this.total + step;
            return this.total;
          }
        }

        export class NarrowPlayer implements RenamedTickable {
          ticks = 0;
          tick(): number {
            this.ticks = this.ticks + 1;
            return this.ticks;
          }
        }

        export class NamespacePlayer implements Types.Tickable {
          total = 10;
          tick(step: number): number {
            this.total = this.total + step;
            return this.total;
          }
        }`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
        import type { Tickable } from './types';
        import { StepPlayer, NarrowPlayer, NamespacePlayer } from './player';

        function drive(item: Tickable, delta: number): number {
          return item.tick(delta);
        }

        function _main() {
          const step = new StepPlayer();
          const narrow = new NarrowPlayer();
          const ns = new NamespacePlayer();
          const a = drive(step, 5);
          const b = drive(narrow, 5);
          const c = drive(step, 3);
          const d = drive(narrow, 3);
          const e = drive(ns, 2);
          ht_return([
            ht_testResult(a, ${tsResult[0]}, 'imported type alias first tick'),
            ht_testResult(b, ${tsResult[1]}, 'renamed imported type alias narrower method first tick'),
            ht_testResult(c, ${tsResult[2]}, 'imported type alias second tick'),
            ht_testResult(d, ${tsResult[3]}, 'renamed imported type alias narrower method second tick'),
            ht_testResult(e, 12, 'namespace-qualified imported type alias tick'),
          ]);
        }`
      ),
    ]);

    const importedDiagnostics = await compileVirtual([
      new HsTestFile('source/types.ts', `export type Tickable = { tick(step: number): number };`),
      new HsTestFile(
        'source/player.ts',
        `import type { Tickable, Tickable as RenamedTickable } from './types';
        import * as Types from './types';

        export class StepPlayer implements Tickable {
          total = 0;
          tick(step: number): number { return this.total + step; }
        }
        export class NarrowPlayer implements RenamedTickable {
          ticks = 0;
          tick(): number { return this.ticks + 1; }
        }
        export class NamespacePlayer implements Types.Tickable {
          total = 10;
          tick(step: number): number { return this.total + step; }
        }`
      ),
      new HsTestFile(
        'source/main.ts',
        `export function closeView(dispose: () => void) { dispose(); }`
      ),
    ]);
    expect(
      importedDiagnostics.filter((d) => d.code === HsDiagnosticCode.InterfaceNotFound)
    ).toEqual([]);

    expectBrsMatchesTs(brsSuite, [...tsResult, 12]);
  });

  it('identifies the unresolved implemented type and highlights its implements reference in the owning file', async () => {
    const playerSource = [
      'export class Player implements MissingTickable {',
      '  tick() {}',
      '}',
    ].join('\n');
    const mainSource = [
      'export function closeView(dispose: () => void) {',
      '  // hs:ignore',
      '  dispose();',
      '}',
    ].join('\n');

    const diagnostics = await compileVirtual([
      new HsTestFile('source/player.ts', playerSource),
      new HsTestFile('source/main.ts', mainSource),
    ]);

    const hs1053 = diagnostics.filter((d) => d.code === HsDiagnosticCode.InterfaceNotFound);
    expect(hs1053).toHaveLength(1);
    expect(hs1053[0].message).toContain('"MissingTickable"');
    expect(hs1053[0].message).not.toContain('"Player"');
    expect(hs1053[0].file?.srcPath).toBe('source/player.ts');
    expect(hs1053[0].range).toEqual({
      start: {
        line: 1,
        character: playerSource.indexOf('MissingTickable'),
      },
      end: {
        line: 1,
        character: playerSource.indexOf('MissingTickable') + 'MissingTickable'.length,
      },
    });
    expect(diagnostics.filter((d) => d.file?.srcPath === 'source/main.ts')).toEqual([]);
  });

  it('reports each unresolved type in a multi-implements clause at its own reference and honors owning-file suppression', async () => {
    const multiSource = [
      'export class Multi implements MissingFirst, MissingSecond {',
      '  tick() {}',
      '}',
    ].join('\n');

    const diagnostics = await compileVirtual([
      new HsTestFile('source/multi.ts', multiSource),
      new HsTestFile('source/main.ts', 'export function closeView(dispose: () => void) { dispose(); }'),
    ]);

    const hs1053 = diagnostics.filter((d) => d.code === HsDiagnosticCode.InterfaceNotFound);
    expect(hs1053).toHaveLength(2);
    expect(hs1053.map((d) => d.message)).toEqual([
      expect.stringContaining('"MissingFirst"'),
      expect.stringContaining('"MissingSecond"'),
    ]);
    expect(hs1053.map((d) => d.file?.srcPath)).toEqual(['source/multi.ts', 'source/multi.ts']);
    expect(hs1053[0].range).toEqual({
      start: { line: 1, character: multiSource.indexOf('MissingFirst') },
      end: { line: 1, character: multiSource.indexOf('MissingFirst') + 'MissingFirst'.length },
    });
    expect(hs1053[1].range).toEqual({
      start: { line: 1, character: multiSource.indexOf('MissingSecond') },
      end: { line: 1, character: multiSource.indexOf('MissingSecond') + 'MissingSecond'.length },
    });

    const suppressedDiagnostics = await compileVirtual([
      new HsTestFile(
        'source/suppressed.ts',
        [
          '// hs:disable-next-line HS-1053',
          'export class Suppressed implements MissingTickable {',
          '  tick() {}',
          '}',
        ].join('\n')
      ),
      new HsTestFile('source/main.ts', 'export function closeView(dispose: () => void) { dispose(); }'),
    ]);
    expect(
      suppressedDiagnostics.filter((d) => d.code === HsDiagnosticCode.InterfaceNotFound)
    ).toEqual([]);
  });

  it('preserves TypeScript errors for missing declarations in real builds and incomplete implementations', async () => {
    // 1. Missing declaration in a real (non-virtual) build surfaces TS2304.
    const cwd = mkdtempSync(path.join(tmpdir(), 'hsc-hs1053-missing-'));
    tempDirs.push(cwd);
    mkdirSync(path.join(cwd, 'source'), { recursive: true });
    writeFileSync(
      path.join(cwd, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2020',
          module: 'CommonJS',
          strict: true,
          noEmit: true,
        },
        include: ['source/**/*.ts'],
      }),
      'utf8'
    );
    writeFileSync(
      path.join(cwd, 'source/player.ts'),
      ['export class Player implements MissingTickable {', '  tick() {}', '}'].join('\n'),
      'utf8'
    );

    const realProgram = new Program(
      normalizeAndResolveConfig({
        cwd,
        rootDir: cwd,
        outDir: path.join(cwd, 'out'),
        tsConfig: path.join(cwd, 'tsconfig.json'),
        files: ['source/player.ts'],
        isWritingFiles: false,
        diagnosticFilters: [],
        diagnosticExcludePaths: [],
      })
    );
    try {
      await realProgram.run();
      const realDiagnostics = realProgram.getDiagnostics();
      expect(realDiagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'TS2304',
            message: expect.stringContaining("Cannot find name 'MissingTickable'"),
            file: expect.objectContaining({
              srcPath: 'source/player.ts',
            }),
          }),
        ])
      );
    } finally {
      realProgram.cleanup();
    }

    // 2. Incomplete implementation of a type alias surfaces TS2420.
    const incompleteDiagnostics = await compileVirtual([
      new HsTestFile(
        'source/incomplete.ts',
        [
          'type Tickable = { tick(): void };',
          'export class IncompletePlayer implements Tickable {}',
        ].join('\n')
      ),
    ]);
    expect(incompleteDiagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'TS2420',
          message: expect.stringContaining("Class 'IncompletePlayer' incorrectly implements interface 'Tickable'"),
          file: expect.objectContaining({
            srcPath: 'source/incomplete.ts',
          }),
        }),
      ])
    );
  });

  it('keeps GetterSetterMismatch enforcement working for type aliases in the owning file', async () => {
    const diagnostics = await compileVirtual([
      new HsTestFile(
        'source/mismatch.ts',
        [
          'type WithValue = { value: number };',
          'export class Mismatched implements WithValue {',
          '  private _value = 0;',
          '  get value(): number { return this._value; }',
          '  set value(v: number) { this._value = v; }',
          '}',
        ].join('\n')
      ),
      new HsTestFile('source/main.ts', 'export function closeView(dispose: () => void) { dispose(); }'),
    ]);

    const mismatch = diagnostics.filter((d) => d.code === HsDiagnosticCode.GetterSetterMismatch);
    expect(mismatch).toHaveLength(1);
    expect(mismatch[0].file?.srcPath).toBe('source/mismatch.ts');
    expect(mismatch[0].range?.start.line).toBe(5);
  });
});
