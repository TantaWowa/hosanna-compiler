import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Regex exec() with global flag', async () => {

  it('exec() with global flag advances through matches (prevents infinite loop)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /\\{\\{([^}]*)\\}\\}/g;
          const template = "{{name}} and {{value}}";
          const matches = [];
          let match = regex.exec(template);
          while (match !== null) {
            matches.push(match[0]);
            match = regex.exec(template);
          }
          ht_return([
            ht_testResult(matches.length, 2),
            ht_testResult(matches[0], "{{name}}"),
            ht_testResult(matches[1], "{{value}}")
          ]);
        }
      `)
    ]);
  });

  it('exec() with global flag captures groups correctly', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /\\{\\{([^}]*)\\}\\}/g;
          const template = "{{name}} and {{value}}";
          const captureGroups = [];
          let match = regex.exec(template);
          while (match !== null) {
            captureGroups.push(match[1]);
            match = regex.exec(template);
          }
          ht_return([
            ht_testResult(captureGroups.length, 2),
            ht_testResult(captureGroups[0], "name"),
            ht_testResult(captureGroups[1], "value")
          ]);
        }
      `)
    ]);
  });

  it('exec() without global flag returns single match', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /\\{\\{([^}]*)\\}\\}/;
          const template = "{{name}} and {{value}}";
          const match1 = regex.exec(template);
          const match2 = regex.exec(template);
          ht_return([
            ht_testResult(match1 !== null, true),
            ht_testResult(match1[0], "{{name}}"),
            ht_testResult(match1[1], "name"),
            ht_testResult(match2 !== null, true),
            ht_testResult(match2[0], "{{name}}")
          ]);
        }
      `)
    ]);
  });

  it('exec() with global flag resets when text changes', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /\\{\\{([^}]*)\\}\\}/g;
          const template1 = "{{first}}";
          const template2 = "{{second}}";

          const match1 = regex.exec(template1);
          const match2 = regex.exec(template2);

          ht_return([
            ht_testResult(match1 !== null, true),
            ht_testResult(match1[0], "{{first}}"),
            ht_testResult(match2 !== null, true),
            ht_testResult(match2[0], "{{second}}")
          ]);
        }
      `)
    ]);
  });

  it('exec() with global flag returns null when no more matches', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        function _main() {
          const regex = /a/g;
          const text = "aaa";
          const matches = [];
          let match = regex.exec(text);
          let count = 0;
          while (match !== null && count < 10) {
            matches.push(match[0]);
            match = regex.exec(text);
            count++;
          }
          ht_return([
            ht_testResult(matches.length, 3),
            ht_testResult(count, 3),
            ht_testResult(match === null, true)
          ]);
        }
      `)
    ]);
  });
});

