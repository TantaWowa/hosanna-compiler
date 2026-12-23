import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { expect } from 'vitest';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

export const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };
export const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');

export async function compareTrace(source: string, expected: string[]) {
  const events: string[] = [];
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  runInNewContext(js + '\ndriveCase(events);', { events });
  await new Promise(resolve => setImmediate(resolve));
  expect(events).toEqual(expected);

  const suite = await transpileAndRunBrs([
    new HsTestFile('source/promises.ts', promises),
    new HsTestFile('source/main.ts', `
      // hs:no-module
      import { HsPromise } from './promises';
      ${source}
      function _main() {
        const events: string[] = [];
        driveCase(events);
        ht_asyncDrain();
        ht_return(events);
      }
    `),
  ], events, true, undefined, false, ASYNC_ON);
  expect(suite.result.returnValue).toEqual(events);
}
