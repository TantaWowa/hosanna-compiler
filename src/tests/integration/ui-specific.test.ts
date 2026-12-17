import * as path from 'path';
import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';
import { normalizeConfig } from '../../config-utils';
import { transpileBrsToDisk } from '../../test-utils/test-file-generation-utils';
import { BrsProjectRunner } from '../../test-utils/brs-runner';

const currentFileList = [
  '**/*.ts',
];

const transpileFileList = [
  // '**/*.ts',
  '**/hosanna-ui/views/lib/BaseView.ts',
];

const excludes = [
  'node_modules',
  'node_modules/**/*',
  '**/*.test.ts',
  'src/**/*.test.ts',
  '**/*.spec.ts',
  'src/**/*.spec.ts',
  '**/tests',
  'src/tests/**/*.ts',
  'src/brs-tests/*/*.ts',
  '**/hosanna-list/*.*',
  '**/hosanna-list/**/*.*',
  '**/LaunchSequence.*', // Promise handling is not covered by this integration fixture.
  '**/ComboBox.*', // getView() is not supported by this integration fixture.
  '**/DynamicCellRig.*', // getView() is not supported by this integration fixture.
  '**/CollectionViewRig.*', // getView() is not supported by this integration fixture.
  '**/ListRig.*', // getView() is not supported by this integration fixture.

  //Do not include web targets
  '**/web/*',
  '**/web/*.*',
  '**/web/**/*.*',
  "**/web/**/*",
  "**/VideoRig.*"
];

const uiBuildPath = path.resolve(process.cwd(), 'test-sg-project/src');
const uiGeneratedFilesPath = path.resolve(uiBuildPath, 'components');
// const uiGeneratedFilesPath = path.resolve(uiBuildPath, 'components/generated');

describe.skip('hosanna ui tests', async () => {

  describe('Real hosana project sources', async () => {
    it(`Build and write files`, async () => {

      // const options: HsConfig = {
      //       isWritingSourceFiles: true,
      //       sourceGenerationOptions: {
      //         platform: 'roku',
      //         sourceMode: 'bundle',
      //         maxLines: 80,
      //         maxKb: 100,
      //         bundlePath: 'components',
      //         bundleFileTemplate: 'source_${index}.brs',
      //       }
      // }

      const options = normalizeConfig({
        isVirtualBuild: false,
        isWritingFiles: true,
        rootDir: 'src',
        logLevel: 'info',
        outDir: uiGeneratedFilesPath,
        files: currentFileList,
        transpileFiles: transpileFileList,
        tsConfig: path.resolve(process.cwd(), '../hosanna-ui/tsconfig-wip-build.json'),
        cwd: path.resolve(process.cwd(), '../hosanna-ui'),

        excludedFiles: excludes,
        transpileOptions: {
          indent: true,
          generateIndividualSourceWhenBundling: true,
          includeComments: false,
        },
        sourceGenerationOptions: {
          platform: 'roku',
          sourceMode: 'bundle',
          maxLines: 40000,
          maxKb: 200,
          bundlePath: '',
          bundleFileTemplate: 'source_${index}.brs',
        }
      });
      options.sourceGenerationOptions.xmlScriptTemplates = [
        {
          path: 'hosanna-ui/app-roku/HosannaApp.xml',
          scriptPlaceholder: '<!-- HOSANNA_SCRIPT_IMPORTS -->',
          scope: ['all']
        },
        {
          path: 'hosanna-ui/app-roku/AsyncManagerTask.xml',
          scriptPlaceholder: '<!-- HOSANNA_SCRIPT_IMPORTS -->',
          scope: ['all']
        }
      ];

      try {

        const builder = new ProgramBuilder();
        await builder.run(<any>options);
        //wait for a second to allow logs to clean up
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const runner = new BrsProjectRunner(uiBuildPath);
        await runner.run();

      } catch (e) {
        console.error(e);
        expect(false).toBe(true);
      }
    });

    it.skip(`Tranpsile and ensure compilation of code`, async () => {
      // await transpileAndRunBrs([
      //   // new HsTestFile('source/main.ts',
      //   //   `// hs:no-module
      //   // function _main(){
      //   //   ht_return([
      //   //     // @ts-expect-error
      //   //     ht_testResult(true, true)
      //   //   ]);
      //   // }`),
      //   ...createHsTestFilesWithRealSource(currentFileList)
      // ]);

      const testFiles = createHsTestFilesWithRealSource(currentFileList);
      await transpileBrsToDisk(testFiles);
    });
  });

  describe('NOW', async () => {


    //placeholder for working on something now
    it('Handles unassigned statics', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {Person} from './Person';
          function _main(){
          ht_return([
            ht_testResult(true, true)
            ]);
          }
        `),
        new HsTestFile('source/Person.ts',
          `
          export class Person {
            static sharedInstance: Person;
          }
        `),
      ]);
    });

  });
});


function createHsTestFilesWithRealSource(filePaths: string[]): HsTestFile[] {
  return filePaths.map((filePath) => {
    const p = path.join(process.cwd(), '../ui/src', filePath);
    return new HsTestFile(p, '', true, filePath)
  });
}
