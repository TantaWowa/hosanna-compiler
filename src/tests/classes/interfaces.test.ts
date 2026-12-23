import { describe, expect, it, vi } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { ClassManager } from '../../babel/ClassManager';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';
describe('interface tests', async () => {

  it('checks a structural reader once per interface, including failed matches on inherited fields', async () => {
    const file = new HsTestFile('source/measurements.ts', `
      export interface Size { width: number; height: number; }
      export interface LabeledSize extends Size { label: string; }
      export class Dimensions {
        get width() { return 10; }
        get height() { return 20; }
      }
      export function area(size: Size) { return size.width * size.height; }
      export function labeledArea(item: LabeledSize) { return item.width * item.height; }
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
