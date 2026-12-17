import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getMainBrs(files: HsTestFile[]): string {
  return files.find((file) => file.path === 'source/main.brs')?.contents ?? '';
}

describe('destructured callback parameters', () => {
  it('emits nested array access for destructured callback arguments', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const pairs = [
            ['model', 'GetModel'],
            ['version', 'GetVersion']
          ];
          const values = [];

          pairs.forEach(([key, method]) => values.push(key + ':' + method));

          ht_return([
            ht_testResult(values, ['model:GetModel', 'version:GetVersion'])
          ]);
        }
      `),
    ]);

    const mainBrs = getMainBrs(suite.files);
    expect(mainBrs).toContain('arguments[0][0]');
    expect(mainBrs).toContain('arguments[0][1]');
    expect(mainBrs).not.toContain('arguments[0,0]');
    expect(mainBrs).not.toContain('arguments[0,1]');
  });

  it('captures destructured callback arguments in nested closures', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const pairs = [['model', 'GetModel']];
          const values = [];

          pairs.forEach(([key, method]) => {
            const appendPair = () => values.push(key + ':' + method);
            appendPair();
          });

          ht_return([
            ht_testResult(values, ['model:GetModel'])
          ]);
        }
      `),
    ]);

    const mainBrs = getMainBrs(suite.files);
    expect(mainBrs).toContain('key: arguments[0][0]');
    expect(mainBrs).toContain('method: arguments[0][1]');
    expect(mainBrs).not.toContain('arguments[0,0]');
    expect(mainBrs).not.toContain('arguments[0,1]');
  });
});
