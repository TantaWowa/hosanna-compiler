import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Control Flow', async () => {

  it('sanity: control flow constructs', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: If-else statements
  const condition = true;
  let ifResult = 0;
  if (condition) {
    ifResult = 1;
  } else {
    ifResult = 2;
  }

  // Scenario 2: Switch statements
  const switchValue: number = 2;
  let switchResult = 0;
  switch (switchValue) {
    case 1:
      switchResult = 10;
      break;
    case 2:
      switchResult = 20;
      break;
    case 3:
      switchResult = 30;
      break;
    default:
      switchResult = 0;
  }

  // Scenario 3: For loops
  let forResult = 0;
  for (let i = 0; i < 5; i++) {
    forResult += i; // 0+1+2+3+4 = 10
  }

  // Scenario 4: While loops
  let whileResult = 0;
  let counter = 0;
  while (counter < 3) {
    whileResult += counter; // 0+1+2 = 3
    counter++;
  }

  // Scenario 5: For-of loops (if supported)
  const array = [1, 2, 3];
  let forOfResult = 0;
  for (const item of array) {
    forOfResult += item; // 1+2+3 = 6
  }

  // Scenario 6: Basic variable operations
  let basicVar = "test";
  const basicConst = 42;

  ht_return([
    ht_testResult(ifResult, 1),
    ht_testResult(switchResult, 20),
    ht_testResult(forResult, 10),
    ht_testResult(whileResult, 3),
    ht_testResult(forOfResult, 6),
    ht_testResult(basicVar, "test")
  ]);
}
      `)
    ]);
  });
});
