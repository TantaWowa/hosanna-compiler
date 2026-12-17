import { describe, expect, it } from 'vitest'
import { BrsExitReason, HsTestResult, HsTestScenario } from './brs-runner';
import { HsTestFile } from '../HsFile';
import { transpileAndRunBrs } from './test-utils';

/**
 * FIXME ON CI!!
 */
describe('Brs runner', async () => {
  it('tests the simple bs file', () => {
    const suite = new HsTestScenario(
      expect.getState().currentTestName,
      [new HsTestFile('source/main.brs',
        `sub main()
          print "Hello, World!"
        end sub`)
      ],
      new HsTestResult(BrsExitReason.Ok, 'Hello, World!\r\n')
    )
    suite.run('tests the files in brs');
  });
  it('tests multiple brs fils', () => {
    const suite = new HsTestScenario(
      expect.getState().currentTestName,
      [new HsTestFile('source/main.brs',
        `sub main()
          sayHello()
        end sub`),
      new HsTestFile('source/lib.brs',
        `function sayHello()
            print "Hello, From another script"
          end function`)
      ],
      new HsTestResult(BrsExitReason.Ok, 'Hello, From another script\r\n')
    )
    suite.run('tests the files in brs');
  });

  it(`fails if there was no output`, async () => {
    const willFail = async function() {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

      function main(){
        console.info('what');
        // ht_return([ht_testResult(sum(1, 2), 3, "Sum test")]);
      }

      function sum(v1, v2) {
        return v1+v2;
      }`),
      ])
    };
    await expect(willFail).rejects.toThrow('No return value returned from test. Did you use ht_return(...) !?');
  });
});