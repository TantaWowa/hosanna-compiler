import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Disallow Buffer and crypto APIs', async () => {
  it('errors on Buffer identifier usage', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          const b = Buffer; // disallowed
          ht_return([]);
        }
      `)
    ], /BufferApiNotSupported/, false, {
      // Avoid TS type errors for missing Node types so we can surface our diagnostic
      tsCompilerOptions: {
        skipLibCheck: true,
        types: []
      },
      ignoreErrorCodes: [2304]
    });
  });

  it('errors on new Buffer(...)', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          const b = new Buffer(10); // disallowed
          ht_return([]);
        }
      `)
    ], /BufferApiNotSupported/, false, {
      tsCompilerOptions: {
        skipLibCheck: true,
        types: []
      },
      ignoreErrorCodes: [2304]
    });
  });

  it('errors on Buffer.from(...) member access', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          const b = (Buffer as any).from('abc'); // disallowed
          ht_return([]);
        }
      `)
    ], /BufferApiNotSupported/, false, {
      tsCompilerOptions: {
        skipLibCheck: true,
        types: []
      },
      ignoreErrorCodes: [2304]
    });
  });

  it('errors on crypto.randomUUID()', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main(){
          const id = (crypto as any).randomUUID(); // disallowed
          ht_return([]);
        }
      `)
    ], /CryptoApiNotSupported/);
  });
});


