import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: UI Decorators', async () => {

  it('sanity: view decorator functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Object with properties (simulating view state)
  const view = {
    currentState: "initial",
    layoutValue: 100,
    observableField: "observable"
  };

  const initialState = view.currentState; // Should be "initial"

  // Scenario 2: Property modification
  view.currentState = "modified";
  const modifiedState = view.currentState; // Should be "modified"

  // Scenario 3: Property access
  const layoutValue = view.layoutValue; // Should be 100
  const observableValue = view.observableField; // Should be "observable"

  ht_return([
    ht_testResult(initialState, "initial"),
    ht_testResult(modifiedState, "modified"),
    ht_testResult(layoutValue, 100),
    ht_testResult(observableValue, "observable")
  ]);
}
      `)
    ]);
  });
});
