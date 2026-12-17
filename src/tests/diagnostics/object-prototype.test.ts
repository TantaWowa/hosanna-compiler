import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Object.prototype usage diagnostics', async () => {

  it('errors on Object.prototype direct access', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          const p = Object.prototype; // disallowed
          ht_return([]);
        }
      `)
    ], /ObjectPrototypeMethodNotSupported/);
  });

  it('errors on Object.prototype.hasOwnProperty call style', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          const obj: any = { a: 1 };
          // typical pattern: Object.prototype.hasOwnProperty.call(obj, 'a')
          const has = (Object.prototype as any).hasOwnProperty.call(obj, 'a');
          ht_return([]);
        }
      `)
    ], /ObjectPrototypeMethodNotSupported/);
  });

});
