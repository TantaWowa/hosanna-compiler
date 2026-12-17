import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

describe('Control Flow diagnostics', async () => {

  it('emits error for too many if-else clauses', async () => {
    // Create a chain of 251 if-else statements
    let code = `
// hs:no-module
function _main(){
  let x = 0;
  `;

    // Add 251 if-else clauses (more than the 250 limit)
    for (let i = 0; i < 251; i++) {
      if (i === 0) {
        code += `if (x === ${i}) {\n`;
      } else {
        code += `} else if (x === ${i}) {\n`;
      }
      code += `    x = ${i + 1};\n`;
    }
    code += `  }\n  ht_return([ht_testResult(x, 251)]);\n}`;

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', code)
    ], /TooManyIfElseClauses/);
  });

  it('emits error for too many switch statements', async () => {
    // Create 251 switch statements
    let code = `
// hs:no-module
function _main(){
  let result = 0;
  `;

    // Add 251 switch statements (more than the 250 limit)
    for (let i = 0; i < 251; i++) {
      code += `switch (${i}) {\n`;
      code += `  case ${i}:\n`;
      code += `    result += 1;\n`;
      code += `    break;\n`;
      code += `}\n`;
    }

    code += `  ht_return([ht_testResult(result, 251)]);\n}`;

    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', code)
    ], /TooManySwitchStatements/);
  });

});
