import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Regressions for two BrightScript codegen bugs found in the Roku game build:
//
//   BUG 1 - missing statement separator: a bare module-level expression
//           statement whose result is lifted to a temp (e.g. `X.seal()`)
//           was emitted without a trailing newline, so the next module-init
//           assignment (`m["..."] = ...`) joined onto the same line, producing
//           invalid BrightScript (`hs_tmp = X.seal()    m["X"] = ...`).
//
//   BUG 2 - duplicate module emission: two sibling source files whose names
//           differ only by an intermediate dot segment (e.g. `Foo.ts` and
//           `Foo.generated.ts`) collapsed to the same module-name dedup key,
//           so both were emitted with the same `__hs_m_create_*` function name,
//           causing a duplicate-function compile error.

describe('module codegen regressions', () => {
  it('BUG1: separates a module-level method-call statement from the following module assignment', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/gear.ts', `
          class Catalog {
            private sealed = false;
            seal(): void { this.sealed = true; }
            defineSlot(name: string): string { return name; }
          }
          export const CATALOG = new Catalog();
          // bare expression statement whose result is discarded; the transpiler
          // lifts it to a temp assignment. It must be newline-terminated so the
          // following module-const assignment starts on its own line.
          CATALOG.seal();
          export const SLOT_MELEE = CATALOG.defineSlot('melee');
        `),
      ], false);

      const gear = Object.values((builder.program as any).files)
        .find((f: any) => /gear\.ts$/.test(f.srcPath));
      const brs: string = (gear as any).transpiledCode;
      expect(brs, 'transpiled gear.ts should have code').toBeTruthy();

      // No line should end a call `)` and then immediately start an `m[...]`
      // assignment (or any second statement) on the same physical line.
      const joined = brs
        .split('\n')
        .filter((line) => /\)\s{2,}m\[/.test(line) || /\.seal\(\)\s{2,}\S/.test(line));
      expect(joined, `joined statements found:\n${joined.join('\n')}`).toHaveLength(0);

      // Positively assert seal() and the slot assignment land on separate lines.
      expect(/\.seal\(\)\s*\n/.test(brs), 'seal() call should be newline-terminated').toBe(true);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG1 runtime: a lifted bare-expression statement followed by a module const runs', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { SLOT_MELEE, sealed } from './gear';
        function _main() {
          ht_return([
            ht_testResult(SLOT_MELEE, 'melee', 'slot const set after the bare statement'),
            ht_testResult(sealed(), true, 'bare statement executed at module init')
          ]);
        }
      `),
      new HsTestFile('source/gear.ts', `
        let didSeal = false;
        function markSealed(): string { didSeal = true; return 'sealed'; }
        function slot(name: string): string { return name; }
        // bare call statement whose non-void result is discarded -> the transpiler
        // lifts it into a temp assignment (hs_tmp = markSealed()). That temp line
        // must be newline-terminated before the following module-const assignment,
        // otherwise it joins onto the same line and BrightScript fails to compile.
        markSealed();
        export const SLOT_MELEE = slot('melee');
        export function sealed(): boolean { return didSeal; }
      `),
    ]);
  });

  it('BUG2: sibling files differing only by a dotted name segment get distinct module names', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/CourseData.ts', `
          export interface CourseDef { name: string; }
          export const COURSE_KIND = 'base';
        `),
        new HsTestFile('source/CourseData.generated.ts', `
          export const COURSES = ['a', 'b'];
          export const TERRAIN = ['x'];
        `),
      ], false);

      const allBrs = Object.values((builder.program as any).files)
        .map((f: any) => f.transpiledCode || '')
        .join('\n');

      const createFns = allBrs.match(/function __hs_m_create_[A-Za-z0-9_]+\(/g) || [];
      const counts = new Map<string, number>();
      for (const fn of createFns) {
        counts.set(fn, (counts.get(fn) ?? 0) + 1);
      }
      const dups = [...counts.entries()].filter(([, c]) => c > 1);
      expect(dups, `duplicate __hs_m_create functions:\n${dups.map(([n, c]) => `${n} x${c}`).join('\n')}`).toHaveLength(0);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG2 runtime: both a base file and its .generated sibling are importable', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { COURSE_KIND } from './CourseData';
        import { COURSES } from './CourseData.generated';
        function _main() {
          ht_return([
            ht_testResult(COURSE_KIND, 'base', 'base module const'),
            ht_testResult(COURSES.length, 2, 'generated module const'),
            ht_testResult(COURSES[0], 'a', 'generated module element')
          ]);
        }
      `),
      new HsTestFile('source/CourseData.ts', `
        export const COURSE_KIND = 'base';
      `),
      new HsTestFile('source/CourseData.generated.ts', `
        export const COURSES: string[] = ['a', 'b'];
      `),
    ]);
  });

  it('BUG3: a non-exported module const derived from earlier NON-inlinable module consts reads locally during init', async () => {
    // NOTE (perf/inline-module-consts): the original BUG3 repro used literal consts
    // (WIDTH = 10, HEIGHT = 20). Those are now inlined to their literal values at
    // reference sites, so `CELL_COUNT = WIDTH * HEIGHT` folds to `10 * 20` and there
    // is no m.WIDTH read to guard anymore. To keep exercising the original
    // init-local-read path (m.X, NOT the self accessor __hs_m_X().X which is Invalid
    // mid-init), the source consts here are NON-inlinable (array-length derived), so
    // they are still read from `m` during init rather than folded to a literal.
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/board.ts', `
          export const COLS: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
          export const WIDTH = COLS.length;
          export const HEIGHT = COLS.length * 2;
          // Non-exported module-scope const derived from earlier module-scope
          // consts. Its RHS must read m.WIDTH / m.HEIGHT during init, NOT the
          // self accessor __hs_m_board_*().WIDTH (which is Invalid mid-init).
          const CELL_COUNT = WIDTH * HEIGHT;
          export function cellCount(): number { return CELL_COUNT; }
        `),
      ], false);

      const board = Object.values((builder.program as any).files)
        .find((f: any) => /board\.ts$/.test(f.srcPath));
      const brs: string = (board as any).transpiledCode;
      expect(brs, 'transpiled board.ts should have code').toBeTruthy();

      // The CELL_COUNT init line must not read this module's own accessor.
      const cellLine = brs.split('\n').find((l) => /m\.CELL_COUNT\s*=/.test(l)) ?? '';
      expect(cellLine, 'CELL_COUNT init line found').toBeTruthy();
      expect(/__hs_m_[A-Za-z0-9_]+\(\)\.(WIDTH|HEIGHT)/.test(cellLine),
        `CELL_COUNT init still reads a self accessor: ${cellLine}`).toBe(false);
      expect(/m\.WIDTH/.test(cellLine) && /m\.HEIGHT/.test(cellLine),
        `CELL_COUNT init should read m.WIDTH * m.HEIGHT: ${cellLine}`).toBe(true);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG3 runtime: derived non-exported module const has the correct value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { cellCount } from './board';
        function _main() {
          ht_return([
            ht_testResult(cellCount(), 200, 'derived module const = WIDTH * HEIGHT')
          ]);
        }
      `),
      new HsTestFile('source/board.ts', `
        export const WIDTH = 10;
        export const HEIGHT = 20;
        const CELL_COUNT = WIDTH * HEIGHT;
        export function cellCount(): number { return CELL_COUNT; }
      `),
    ]);
  });
});
