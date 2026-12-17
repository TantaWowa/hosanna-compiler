import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';
describe('interface tests', async () => {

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