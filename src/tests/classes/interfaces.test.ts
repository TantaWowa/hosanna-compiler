import { describe, expect, it, vi } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { ClassManager } from '../../emitter/ClassManager';
import { TranspileState } from '../../emitter/TranspileState';
import type { HsTSNode } from '../../interfaces';
import { isSceneGraphNodeType } from '../../TypeUtils';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';
describe('interface tests', async () => {

  it('classifies a repeated SceneGraph type once for each active interface', async () => {
    const test = new HsTestFile('source/views.ts', `export interface View { id: string; }
      export interface ISGROSGNode { id: string; }
      export interface Other { x: number; }`);
    const builder = new ProgramBuilder();
    await builder.runTestFiles([test]);
    const state = new TranspileState(builder.program);
    state.file = test.hsFile;
    const [view, scene, other] = state.file.tsSourceFile.statements;
    const node = (view as HsTSNode).irNode;
    const stringify = vi.spyOn(state.file.typeChecker, 'typeToString');
    try {
      const classify = () => isSceneGraphNodeType(state, node);
      expect([classify(), classify()]).toEqual([false, false]);
      state.tsInfo.interfaces.ISGROSGNode = scene;
      expect([classify(), classify()]).toEqual([true, true]);
      state.tsInfo.interfaces.ISGROSGNode = other;
      expect([classify(), classify()]).toEqual([false, false]);
      expect(stringify.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      stringify.mockRestore();
      builder.program.cleanup();
    }
  });

  it('skips impossible structural readers and checks each remaining class and interface pair once', async () => {
    const file = new HsTestFile('source/measurements.ts', `
      export interface Size { width: number; height: number; }
      export interface LabeledSize extends Size { label: string; }
      export interface NamedSize extends Size { name: string; }
      export interface PositionedSize extends Size { origin?: [number, number]; }
      export class Dimensions {
        label = 1;
        origin: number[] = [1, 2];
        get width() { return 10; }
        get height() { return 20; }
      }
      export function area(size: Size) { return size.width * size.height; }
      export function labeledArea(item: LabeledSize) { return item.width * item.height; }
      export function namedArea(named: NamedSize) { return named.width * named.height; }
      export function positionedArea(placed: PositionedSize) { return placed.width * placed.height; }
    `);
    const builder = new ProgramBuilder();
    const validate = ClassManager.prototype.validateAndFinishProcessingClassesAndInterfaces;
    const targets: string[] = [];
    const pass = vi.spyOn(ClassManager.prototype, 'validateAndFinishProcessingClassesAndInterfaces')
      .mockImplementation(function (this: ClassManager, state) {
        const check = vi.spyOn(state.file.typeChecker, 'isTypeAssignableTo');
        try {
          validate.call(this, state);
          for (const [source, target] of check.mock.calls) {
            if (source.symbol?.name === 'Dimensions') targets.push(target.symbol.name);
          }
        } finally {
          check.mockRestore();
        }
      });
    try {
      await builder.runTestFiles([file]);
      expect(targets.sort()).toEqual(['LabeledSize', 'Size']);
      const code = file.hsFile.transpiledCode;
      for (const field of ['width', 'height']) {
        expect(code).toContain(`hs_read_interface_field(size, "${field}")`);
        expect(code).toContain(`item.${field}`);
        expect(code).toContain(`named.${field}`);
        expect(code).toContain(`placed.${field}`);
      }
    } finally {
      pass.mockRestore();
      builder.program?.cleanup();
    }
  });

  it('Handles getter and on interface returned from function', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/NavController.ts',
        `
      export interface INavController {
        get numberOfViews(): number;
        set numberOfViews(v: number);
      }
      export class NavController implements INavController {
        constructor() {
        }

        get numberOfViews(): number {
          return 5;
        }
        set numberOfViews(v: number) {
        }
      }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
      import { INavController, NavController } from './NavController';

      function _main() {
        const navController = getNavController();
        ht_return([
          ht_testResult(navController.numberOfViews, 5),
        ]);
      }

      function getNavController(): INavController {
        return new NavController();
      }
      `),
    ]);
  });
  it('Handles getter and on interface returned from function, with hieararchy', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/NavController.ts',
        `
      export interface IAggregateViewController {
        get numberOfViews(): number;
        set numberOfViews(v: number);
      }
      export interface INavController extends IAggregateViewController{
      }

      export class NavController implements INavController {
        constructor() {
        }

        get numberOfViews(): number {
          return 5;
        }
        set numberOfViews(v: number) {
        }
      }
      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
      import { INavController, NavController } from './NavController';

      function _main() {
        const navController = getNavController();
        ht_return([
          ht_testResult(navController.numberOfViews, 5),
        ]);
      }

      function getNavController(): INavController {
        return new NavController();
      }
      `),
    ]);
  });

  it('throws error when enum is used as interface field type', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/NavController.ts',
        `
      export enum NavType {
        Type1,
        Type2
      }
      export interface INavController {
       [NavType.Type1]: number;
       [NavType.Type2]: number;
      }

      `),
      new HsTestFile('source/main.ts',
        `// hs:no-module
      import { INavController } from './NavController';
      function _main() {

        ht_return([
          ht_testResult(true, true),
        ]);
      }

      `),
    ], /InterfaceFieldNameIsNotAllowed.*/);
  });
});
