import { describe, it } from 'vitest'
import { expect } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('diagnostics', async () => {

  describe('filtering diagnostics', async () => {
    it('reports error diagnostic for object === comparison', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            }
        function _main(){
          let a = {};
          let b = {};
          let c = a === b;
          if (c === b){
          }
          ht_return([
            ht_testResult(a, undefined)
          ]);
        }
        `)
      ], /.*OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    //END filtering
  });

  describe('Diagnostic Suppression', () => {
    it('ignores diagnostics with hs:exclude-from-platform when platform matches', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             // hs:exclude-from-platform roku
             let c = a === b;

             // hs:exclude-from-platform roku
             if (a === b) {
              // hs:exclude-from-platform roku
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });

    it('does not report diagnostics for files with // hs:exclude-from-platform roku at the top', async () => {
      // File-level exclusion: entire file is excluded from Roku platform, so no diagnostics
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface IHsIdentifiable { id: string; }
           function _main() {
             ht_return([ht_testResult(true, true)]);
           }
          `),
        new HsTestFile('source/web-only.ts',
          `// hs:exclude-from-platform roku
           // This file would normally emit HS-1019 for object reference comparison
           export function webOnlyHelper() {
             let a = {};
             let b = {};
             let c = a === b;
             return c;
           }
          `)
      ]);
      // If we reported diagnostics for web-only.ts, the test would fail (verify checks for 0 errors)
    });

    it('ignores specific diagnostics with hs:disable-next-line', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             if (false) {//don't actially run this
               // hs:disable-next-line HS-1019
               let c = a === b;
               // hs:disable-next-line HS-1019
               if (a === b) {
               }
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });
    it('ignores specific diagnostics with hs: SPACES disable-next-line', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             if (false) {//don't actially run this
               // hs: disable-next-line HS-1019
               let c = a === b;
               // hs: disable-next-line HS-1019
               if (a === b) {
               }
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });

    it('observes hs:disable-next-line on else if line', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             if (false) {//don't actially run this
               if (false) {
                // hs:disable-next-line HS-1019
               } else if (a === b) {
               }
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });

    it('ignores SgnodeEqualityUsesHsEqual (HS-1114) with hs:disable-next-line', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface ISGROSGNode { id: string; }
           declare function CreateObject(type: string, subtype?: string): any;
           function _main() {
             const node1: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
             const node2: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
             // hs:disable-next-line HS-1114
             const result = node1 === node2;
             ht_return([ht_testResult(typeof result === "boolean", true)]);
           }
          `)
      ]);
    });

    // New test for comment above array item
    it('observes hs:disable-next-line above array item', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
         interface IHsIdentifiable {
           id: string;
         }
         function _main() {
           let a = {};
           let b = {};
           if (false) {//don't actially run this
            let arr = [
              true,
              // hs:disable-next-line HS-1019
              a === b
            ];
          }
           ht_return([
             ht_testResult(true, true)
           ]);
         }
        `)
      ]);
    });

    // New test for comment above dictionary key
    it('observes hs:disable-next-line above dictionary key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
         interface IHsIdentifiable {
           id: string;
         }
         function _main() {
           let a = {};
           let b = {};
           if (false) {//don't actially run this
            let obj = {
              x: true,
              // hs:disable-next-line HS-1019
              c: a === b
              };
            }
           ht_return([
             ht_testResult(true, true)
           ]);
         }
        `)
      ]);
    });



    it('emits a FindNodeMethodUsage warning for .findNode() call', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts', `
      // hs:no-module
      function _main() {
        const node: any= {};
        const result = node.findNode("some-id");
        ht_return([ht_testResult(true, true, "executed")]);
      }
    `)
      ], /FindNodeMethodUsage.*/);
    });

    it('observes hs:disable-next-line above dictionary key- case insensitive', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
         interface IHsIdentifiable {
           id: string;
         }
         function _main() {
           let a = {};
           let b = {};
           if (false) {//don't actially run this
            let obj = {
              x: true,
              // hs:disable-next-line hs-1019
              c: a === b
              };
            }
           ht_return([
             ht_testResult(true, true)
           ]);
         }
        `)
      ]);
    });

    it('does not ignore diagnostics when hs:disable-next-line specifies different codes', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             // hs:disable-next-line HS-1005, HS-1002
             let c = a === b;
             if (c === b) {
             }
             ht_return([
               ht_testResult(a, undefined)
             ]);
           }
          `)
      ], /.*OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    it('file-level disable with // hs:disable HS-1019 at top of file', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           // hs:disable HS-1019
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             let c = a === b;
             if (c === b) {
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });

    it('file-level disable with /* hs:disable HS-1019 */ at top of file', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           /* hs:disable HS-1019 */
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             let c = a === b;
             if (c === b) {
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });

    it('file-level disable with /* hs:disable HS-1019, HS-1005 */ block comment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           /* hs:disable HS-1019, HS-1005 */
           interface IHsIdentifiable {
             id: string;
           }
           function _main() {
             let a = {};
             let b = {};
             let c = a === b;
             if (c === b) {
             }
             ht_return([
               ht_testResult(true, true)
             ]);
           }
          `)
      ]);
    });

    it('file-level disable with hs:disable ThisInNonArrowClosure (enum name)', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('source/main.ts',
          `// hs:no-module
           // hs:disable ThisInNonArrowClosure
           function _main() {
             const obj = {
               fn() { return this; }
             };
             ht_return([ht_testResult(true, true)]);
           }
          `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const thisDiag = diagnostics.find(d => String(d.code) === 'HS-1098' || d.message?.includes('ThisInNonArrowClosure'));
      expect(thisDiag).toBeUndefined();
    });

    it('hs:enable re-enables mid-file', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           // hs:disable HS-1019
           interface IHsIdentifiable { id: string; }
           function _main() {
             let a = {};
             let b = {};
             let c = a === b;
             // hs:enable HS-1019
             if (a === b) {
             }
             ht_return([ht_testResult(true, true)]);
           }
          `)
      ], /.*OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    //END Diagnostic Suppression
  });

  describe('eslint-disable-next-line @hosanna-eslint/no-basic-type-binary-comparison suppresses transpiler HS-1054', () => {
    it('emits ObjectComparisonUsingIHsIdentifiable (HS-1054) for IHsIdentifiable === without suppression', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
interface IHsIdentifiable {
  id: string;
}
function _main() {
  const a: IHsIdentifiable = { id: '1' };
  const b: IHsIdentifiable = { id: '2' };
  const same = a === b;
  ht_return([ht_testResult(same, true)]);
}
`
        ),
        ...getBridgeFiles(),
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const ihs = diagnostics.filter((d) => d.message?.includes('ObjectComparisonUsingIHsIdentifiable'));
      expect(ihs.length).toBeGreaterThan(0);
      expect(ihs.some((d) => String(d.code) === 'HS-1054')).toBe(true);
    });

    it('suppresses HS-1054 when eslint-disable-next-line precedes the IHsIdentifiable === line', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
interface IHsIdentifiable {
  id: string;
}
function _main() {
  const a: IHsIdentifiable = { id: '1' };
  const b: IHsIdentifiable = { id: '2' };
  // eslint-disable-next-line @hosanna-eslint/no-basic-type-binary-comparison
  const same = a === b;
  ht_return([ht_testResult(same, true)]);
}
`
        ),
        ...getBridgeFiles(),
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const ihs = diagnostics.filter((d) => d.message?.includes('ObjectComparisonUsingIHsIdentifiable'));
      expect(ihs).toHaveLength(0);
    });

    it('suppresses HS-1054 in catch block when eslint-disable-next-line precedes return a === b', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
interface IHsIdentifiable {
  id: string;
}
function _main() {
  const a: IHsIdentifiable = { id: '1' };
  const b: IHsIdentifiable = { id: '2' };
  let out = false;
  try {
    throw 'x';
  } catch {
    // eslint-disable-next-line @hosanna-eslint/no-basic-type-binary-comparison
    return a === b;
  }
  ht_return([ht_testResult(out, false)]);
}
`
        ),
        ...getBridgeFiles(),
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const ihs = diagnostics.filter((d) => d.message?.includes('ObjectComparisonUsingIHsIdentifiable'));
      expect(ihs).toHaveLength(0);
    });
  });

  describe('eslint-disable-next-line @hosanna-eslint/no-any-unknown-equality-unsafe suppresses HS-1118', () => {
    it('emits AnyEqualityUsesHsEqual (HS-1118) for any === any without suppression', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const a: any = { v: 1 };
  const b: any = { v: 1 };
  const deepEqual = (a as any) === (b as any);
  ht_return([ht_testResult(deepEqual, true)]);
}
`
        ),
        ...getBridgeFiles(),
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const anyEq = diagnostics.filter((d) => d.message?.includes('AnyEqualityUsesHsEqual'));
      expect(anyEq.length).toBeGreaterThan(0);
      expect(anyEq.some((d) => String(d.code) === 'HS-1118')).toBe(true);
    });

    it('suppresses HS-1118 when eslint-disable-next-line precedes the === line', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const a: any = { v: 1 };
  const b: any = { v: 1 };
  // eslint-disable-next-line @hosanna-eslint/no-any-unknown-equality-unsafe
  const deepEqual = (a as any) === (b as any);
  ht_return([ht_testResult(deepEqual, true)]);
}
`
        ),
        ...getBridgeFiles(),
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const anyEq = diagnostics.filter((d) => d.message?.includes('AnyEqualityUsesHsEqual'));
      expect(anyEq).toHaveLength(0);
    });
  });

  describe('eslint-disable-next-line @hosanna-eslint/no-basic-type-binary-comparison also suppresses HS-1118', () => {
    it('suppresses HS-1118 when eslint-disable names no-basic-type (mapping includes HS-1118)', async () => {
      const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const a: any = { v: 1 };
  const b: any = { v: 1 };
  // eslint-disable-next-line @hosanna-eslint/no-basic-type-binary-comparison
  const deepEqual = (a as any) === (b as any);
  ht_return([ht_testResult(deepEqual, true)]);
}
`
        ),
        ...getBridgeFiles(),
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const anyEq = diagnostics.filter((d) => d.message?.includes('AnyEqualityUsesHsEqual'));
      expect(anyEq).toHaveLength(0);
    });
  });

  describe('TranspileError diagnostics printing order', () => {
    it('should print transpileError diagnostics first with special header', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
          }
          function _main() {
            // This should generate a transpileError diagnostic
            console.transpileError("Test transpile error", "let x = doThing()");

            // This should generate a regular error diagnostic
            let a = {};
            let b = {};
            let c = a === b;

            ht_return([
              ht_testResult(true, true)
            ]);
          }
        `)
      ], /TranspileError.*Test transpile error/);
    });

    it('should print transpileError diagnostics with special header even when no other diagnostics exist', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            // This should generate a transpileError diagnostic
            console.transpileError("Standalone transpile error", "let x = doThing()");

            ht_return([
              ht_testResult(true, true)
            ]);
          }
        `)
      ], /TranspileError.*Standalone transpile error/);
    });

    it('suppresses HS diagnostic via eslint-disable-next-line', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           async function _main() {
             // eslint-disable-next-line no-await-expression
             await someFunction();

             ht_return([
               ht_testResult(true, true)
             ]);
           }
           // eslint-disable-next-line no-await-expression
           async function someFunction() { return 42; }
          `)
      ]);
      // If suppressed correctly, no diagnostics should be emitted
    });

    it('does not suppress HS diagnostic without eslint comment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           async function _main() {
             await someFunction();

             ht_return([
               ht_testResult(true, true)
             ]);
           }
           function someFunction() { return 42; }
          `)
      ], undefined, true, /Await expressions are not supported/);  // Assert diagnostic is present
    });

    it('suppresses HS diagnostic via eslint-disable block', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           async function _main() {
             // eslint-disable no-await-expression
             await someFunction();
             // eslint-enable no-await-expression
             await someFunction();

             ht_return([
               ht_testResult(true, true)
             ]);
           }
           function someFunction() { return 42; }
          `)
      ], undefined, true, /Await expressions are not supported/);  // Assert only one diagnostic (the unsuppressed one)
    });

    // Tests for individual diagnostic suppressions using @hosanna-eslint/ notation
    it('produces NaN usage diagnostic without suppression', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const x = NaN;
             ht_return([ht_testResult(x, x)]);
           }`)
      ], undefined, false, /NaN/); // Should produce the diagnostic
    });

    it('suppresses NaN usage diagnostic with @hosanna-eslint/no-nan-usage', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             // eslint-disable-next-line @hosanna-eslint/no-nan-usage
             const x = NaN;
             return;
           }`)
      ], undefined, false, undefined, false, {}, true); // Should not produce any diagnostics, ignore runtime errors
    });

    it('suppresses JSON import diagnostic with @hosanna-eslint/no-json-imports', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { getData } from './json-module';
           // hs:no-module
           function _main(){
             const s = getData();
             ht_return([ht_testResult(s, 5)]);
           }`),
        new HsTestFile('source/json-module.ts',
          `// eslint-disable-next-line @hosanna-eslint/no-json-imports
           import data from './data.json';
           export function getData(){
             return data;
           }`),
        new HsTestFile('source/data.json',
          `{ "hello": "world"}`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });

    it('suppresses string method diagnostic with @hosanna-eslint/no-unsupported-string-methods', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             ht_return([
               // eslint-disable-next-line @hosanna-eslint/no-unsupported-string-methods
               //@ts-ignore
               ht_testResult(String.unknownFunc(), 'h')
             ]);
           }`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });

    it('suppresses number method diagnostic with @hosanna-eslint/no-number-isnan', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             ht_return([
               // eslint-disable-next-line @hosanna-eslint/no-number-isnan
               ht_testResult(Number.isNaN(5), false)
             ]);
           }`)
      ]);
    });

    it('suppresses Date type diagnostic with @hosanna-eslint/no-date-usage', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             // eslint-disable-next-line @hosanna-eslint/no-date-usage
             const d = new Date();
           }`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });

    it('suppresses NaN usage diagnostic with @hosanna-eslint/no-nan-usage', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             // eslint-disable-next-line @hosanna-eslint/no-nan-usage
             const x = NaN;
             ht_return([ht_testResult(x, x)]);
           }`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });

    it('suppresses reserved word diagnostic with @hosanna-eslint/no-reserved-words', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           // eslint-disable-next-line @hosanna-eslint/no-reserved-words
           function tab() {
             return 5;
           }
           function _main() {
             ht_return([ht_testResult(5, 5)]);
           }`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });

    it('suppresses array method diagnostic with @hosanna-eslint/no-unsupported-array-methods', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             const arr: any[] = [];
             // eslint-disable-next-line @hosanna-eslint/no-unsupported-array-methods
             arr.map(x => x);
             ht_return([ht_testResult(true, true)]);
           }`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });

    it('suppresses epsilon usage diagnostic with @hosanna-eslint/no-epsilon-usage', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
           function _main() {
             // eslint-disable-next-line @hosanna-eslint/no-epsilon-usage
             const x = Number.EPSILON;
             ht_return([ht_testResult(x, x)]);
           }`)
      ], undefined, false, undefined, false, {}, true); // Don't verify BRS execution, just check compilation, ignore runtime errors
    });
  });
});
