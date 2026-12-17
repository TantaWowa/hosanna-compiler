import * as path from 'path';
import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe.skip('File generating tests', async () => {

  it('transpiles async test file', async () => {
    await transpileAndRunBrs([
      new HsTestFile(path.resolve(__dirname, '../hs_bridge_core.brs'), '', true),
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
        function _main(){
          console.info("Hello, World!");
            //  const promise = new Promise<boolean>((resolve) => {
    // executor function logic here
  // });
           console.info("<><<><><><");
          //  console.info("hello", promise);
       ht_return([
            ht_testResult(7, 7),
      ])
        }`),

      new HsTestFile('source/async.ts',
        `
        async function loadData() {
        }
        `),
    ]);

  });

});
